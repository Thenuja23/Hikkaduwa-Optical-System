import express from 'express'
import cors from 'cors'
import bcrypt from 'bcryptjs'
import jwt from 'jsonwebtoken'
import { randomUUID } from 'node:crypto'

const app = express()
app.disable('x-powered-by')
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('X-Frame-Options', 'DENY')
  res.setHeader('Referrer-Policy', 'same-origin')
  next()
})

const corsOrigins = process.env.CORS_ORIGIN
  ? process.env.CORS_ORIGIN.split(',').map((origin) => origin.trim()).filter(Boolean)
  : null
app.use(cors({ origin: corsOrigins ?? false }))
app.use(express.json({ limit: '5mb' }))

type AuthRequest = express.Request & { user: jwt.JwtPayload }

class ApiError extends Error {
  constructor(message: string, readonly status: number) {
    super(message)
  }
}

function getSupabaseConfig() {
  const url = process.env.SUPABASE_URL?.replace(/\/+$/, '') || ''
  const key = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || ''
  if (!url || !key || key.startsWith('sb_publishable_')) {
    throw new ApiError('Supabase server credentials are not configured', 503)
  }
  return { url, key }
}

function getJwtSecret() {
  const secret = process.env.JWT_SECRET
  if (!secret) throw new ApiError('JWT_SECRET is not configured', 503)
  return secret
}

function supabaseHeaders(extra: Record<string, string> = {}) {
  const { key } = getSupabaseConfig()
  return {
    apikey: key,
    ...(key.startsWith('eyJ') ? { Authorization: `Bearer ${key}` } : {}),
    ...extra,
  }
}

async function sbRequest<T = any>(path: string, options: RequestInit = {}): Promise<T> {
  const { url } = getSupabaseConfig()
  const res = await fetch(`${url}/rest/v1/${path}`, {
    ...options,
    headers: supabaseHeaders({
      'Content-Type': 'application/json',
      ...(options.headers as Record<string, string> | undefined),
    }),
  })
  const text = await res.text()
  let data: any = null
  if (text) {
    try {
      data = JSON.parse(text)
    } catch {
      data = text
    }
  }
  if (!res.ok) {
    const code = data?.code
    if (code === '23505') throw new ApiError('A record with this unique value already exists.', 409)
    if (code === '23503') throw new ApiError('Selected customer, supplier, or linked record is invalid or in use.', 409)
    throw new ApiError(data?.message || `Database error (${res.status})`, res.status >= 500 ? 502 : res.status)
  }
  return data as T
}

function auth(req: express.Request, res: express.Response, next: express.NextFunction) {
  const token = req.headers.authorization?.replace(/^Bearer /, '')
  if (!token) return res.status(401).json({ error: 'Authentication required' })
  try {
    ;(req as AuthRequest).user = jwt.verify(token, getJwtSecret()) as jwt.JwtPayload
    next()
  } catch (error) {
    if (error instanceof ApiError) return res.status(error.status).json({ error: error.message })
    res.status(401).json({ error: 'Invalid or expired session' })
  }
}

function requireAdmin(req: express.Request, res: express.Response, next: express.NextFunction) {
  if ((req as AuthRequest).user?.role !== 'admin') {
    return res.status(403).json({ error: 'Administrator access required' })
  }
  next()
}

function num(value: unknown): number {
  const n = Number(value)
  return Number.isFinite(n) ? n : 0
}

function normalizeRow(row: any) {
  if (!row || typeof row !== 'object') return row
  const numericFields = ['id', 'customer_id', 'supplier_id', 'created_by', 'received_by', 'invoice_id', 'product_id', 'selling_price', 'cost_price', 'stock', 'reorder_level', 'total', 'paid', 'subtotal', 'discount', 'tax', 'quantity', 'unit_price', 'amount', 'active', 'read']
  const out = { ...row }
  for (const field of numericFields) {
    if (out[field] !== undefined && out[field] !== null && out[field] !== '') {
      out[field] = Number(out[field])
    }
  }
  return out
}

const loginAttempts = new Map<string, { count: number; resetAt: number }>()
const LOGIN_WINDOW_MS = 15 * 60_000
const MAX_LOGIN_ATTEMPTS = 10

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, backend: 'supabase' })
})

app.post('/api/auth/login', async (req, res, next) => {
  try {
    const ip = req.ip || 'unknown'
    const now = Date.now()
    const attempt = loginAttempts.get(ip)
    if (attempt && attempt.resetAt > now && attempt.count >= MAX_LOGIN_ATTEMPTS) {
      return res.status(429).json({ error: 'Too many login attempts. Please try again in 15 minutes.' })
    }

    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : ''
    const password = typeof req.body?.password === 'string' ? req.body.password : ''
    const rows = await sbRequest<any[]>(`users?email=eq.${encodeURIComponent(email)}&active=eq.1&limit=1`)
    const user = rows[0]
    if (!user || !bcrypt.compareSync(password, user.password_hash)) {
      const nextCount = attempt && attempt.resetAt > now ? attempt.count + 1 : 1
      loginAttempts.set(ip, { count: nextCount, resetAt: attempt && attempt.resetAt > now ? attempt.resetAt : now + LOGIN_WINDOW_MS })
      return res.status(401).json({ error: 'Invalid email or password' })
    }
    loginAttempts.delete(ip)
    const token = jwt.sign({ id: Number(user.id), name: user.name, email: user.email, role: user.role }, getJwtSecret(), { expiresIn: '12h' })
    res.json({ token, user: { id: Number(user.id), name: user.name, email: user.email, role: user.role } })
  } catch (error) {
    next(error)
  }
})

app.use('/api', auth)

app.post('/api/auth/change-password', async (req, res, next) => {
  try {
    const userId = Number((req as AuthRequest).user.id)
    const currentPassword = typeof req.body?.current_password === 'string' ? req.body.current_password : ''
    const newPassword = typeof req.body?.new_password === 'string' ? req.body.new_password : ''
    if (newPassword.length < 8) return res.status(400).json({ error: 'New password must be at least 8 characters' })

    const rows = await sbRequest<any[]>(`users?id=eq.${userId}&active=eq.1&select=id,password_hash&limit=1`)
    const user = rows[0]
    if (!user || !bcrypt.compareSync(currentPassword, user.password_hash)) {
      return res.status(401).json({ error: 'Current password is incorrect' })
    }
    await sbRequest(`users?id=eq.${userId}`, {
      method: 'PATCH',
      body: JSON.stringify({ password_hash: bcrypt.hashSync(newPassword, 10) }),
    })
    res.json({ message: 'Password updated' })
  } catch (error) {
    next(error)
  }
})

function sanitizePayload(table: string, body: Record<string, any>, allowed: string[]) {
  const payload: Record<string, any> = {}
  for (const key of allowed) {
    if (body[key] === undefined) continue
    if (['customer_id', 'supplier_id', 'created_by'].includes(key) && (body[key] === '' || body[key] === null)) {
      payload[key] = null
    } else if (table === 'products' && key === 'sku' && body[key] === '') {
      payload[key] = null
    } else if (['selling_price', 'cost_price', 'stock', 'reorder_level', 'total', 'paid'].includes(key)) {
      payload[key] = body[key] === '' ? 0 : Number(body[key])
    } else if (['customer_id', 'supplier_id', 'created_by', 'read'].includes(key)) {
      payload[key] = Number(body[key])
    } else {
      payload[key] = body[key]
    }
  }
  return payload
}

function tableRouter(table: string, allowed: string[], searchFields: string[] = [], adminWriteOnly = false) {
  const writeMiddleware = adminWriteOnly ? [requireAdmin] : []

  app.get(`/api/${table}`, async (req, res, next) => {
    try {
      const search = String(req.query.search || '').trim().toLowerCase()
      if (table === 'prescriptions') {
        const from = String(req.query.from || '').trim()
        const to = String(req.query.to || '').trim()
        const [rxRows, customers, users] = await Promise.all([
          sbRequest<any[]>('prescriptions?order=id.desc'),
          sbRequest<any[]>('customers?select=id,name,phone'),
          sbRequest<any[]>('users?select=id,name'),
        ])
        const custMap = new Map(customers.map((c) => [Number(c.id), c]))
        const userMap = new Map(users.map((u) => [Number(u.id), u.name]))
        let rows = rxRows.map((row) => {
          const cust = custMap.get(Number(row.customer_id))
          return normalizeRow({
            ...row,
            customer_name: cust?.name || null,
            customer_phone: cust?.phone || null,
            created_by_name: userMap.get(Number(row.created_by)) || null,
          })
        })
        if (search) {
          rows = rows.filter((r) => [r.customer_name, r.customer_phone, r.notes, r.pd, `RX-${r.id}`].some((v) => String(v || '').toLowerCase().includes(search)))
        }
        if (from) rows = rows.filter((r) => String(r.created_at).slice(0, 10) >= from)
        if (to) rows = rows.filter((r) => String(r.created_at).slice(0, 10) <= to)
        return res.json(rows)
      }

      const raw = await sbRequest<any[]>(`${table}?order=id.desc`)
      let rows = raw.map(normalizeRow)
      if (search && searchFields.length) {
        rows = rows.filter((r) => searchFields.some((f) => String(r[f] || '').toLowerCase().includes(search)))
      }
      res.json(rows)
    } catch (error) {
      next(error)
    }
  })

  app.post(`/api/${table}`, ...writeMiddleware, async (req, res, next) => {
    try {
      const payload = sanitizePayload(table, req.body || {}, allowed)
      if (!Object.keys(payload).length) return res.status(400).json({ error: 'No valid fields supplied' })

      if (table === 'prescriptions') {
        const customerId = Number(payload.customer_id)
        if (!Number.isSafeInteger(customerId) || customerId <= 0) {
          return res.status(400).json({ error: 'Select a patient before saving a prescription.' })
        }
        payload.created_by = Number((req as AuthRequest).user?.id) || null
      }
      if (table === 'products') {
        if (!String(payload.image_url || '').trim()) {
          return res.status(400).json({ error: 'A product image is required' })
        }
        if (!String(payload.sku || '').trim()) {
          payload.sku = `SKU-${randomUUID().slice(0, 8).toUpperCase()}`
        }
      }

      const created = await sbRequest<any[]>(table, {
        method: 'POST',
        headers: { Prefer: 'return=representation' },
        body: JSON.stringify(payload),
      })
      res.status(201).json(normalizeRow(created[0]))
    } catch (error) {
      next(error)
    }
  })

  app.put(`/api/${table}/:id`, ...writeMiddleware, async (req, res, next) => {
    try {
      const id = Number(req.params.id)
      const payload = sanitizePayload(table, req.body || {}, allowed)
      if (!Object.keys(payload).length) return res.status(400).json({ error: 'No valid fields supplied' })

      if (table === 'products' && payload.image_url !== undefined && !String(payload.image_url || '').trim()) {
        return res.status(400).json({ error: 'A product image is required' })
      }
      if (table === 'prescriptions' && payload.customer_id !== undefined && !Number.isSafeInteger(Number(payload.customer_id))) {
        return res.status(400).json({ error: 'Select a patient before saving a prescription.' })
      }

      const updated = await sbRequest<any[]>(`${table}?id=eq.${id}`, {
        method: 'PATCH',
        headers: { Prefer: 'return=representation' },
        body: JSON.stringify(payload),
      })
      if (!updated.length) return res.status(404).json({ error: 'Record not found' })
      res.json(normalizeRow(updated[0]))
    } catch (error) {
      next(error)
    }
  })

  app.delete(`/api/${table}/:id`, requireAdmin, async (req, res, next) => {
    try {
      const id = Number(req.params.id)
      const deleted = await sbRequest<any[]>(`${table}?id=eq.${id}`, {
        method: 'DELETE',
        headers: { Prefer: 'return=representation' },
      })
      if (!deleted.length) return res.status(404).json({ error: 'Record not found' })
      res.status(204).send()
    } catch (error) {
      next(error)
    }
  })
}

tableRouter('customers', ['name', 'phone', 'email', 'address', 'date_of_birth', 'notes'], ['name', 'phone', 'email'])
tableRouter('products', ['name', 'sku', 'category', 'brand', 'selling_price', 'cost_price', 'stock', 'reorder_level', 'status', 'image_url'], ['name', 'sku', 'brand', 'category'], true)
tableRouter('prescriptions', ['customer_id', 'right_sphere', 'right_cylinder', 'right_axis', 'right_add', 'left_sphere', 'left_cylinder', 'left_axis', 'left_add', 'pd', 'notes'])
tableRouter('orders', ['customer_id', 'status', 'item_description', 'total', 'paid', 'due_date', 'notes'])
tableRouter('appointments', ['customer_id', 'type', 'appointment_date', 'appointment_time', 'status', 'notes'])
tableRouter('suppliers', ['name', 'contact_name', 'phone', 'email', 'address', 'notes'], ['name', 'contact_name', 'phone'], true)
tableRouter('purchases', ['supplier_id', 'reference', 'status', 'total', 'purchase_date', 'notes'], [], true)
tableRouter('notifications', ['title', 'message', 'category', 'read'])

app.get('/api/prescriptions/:id', async (req, res, next) => {
  try {
    const id = Number(req.params.id)
    const rows = await sbRequest<any[]>(`prescriptions?id=eq.${id}&limit=1`)
    const rx = rows[0]
    if (!rx) return res.status(404).json({ error: 'Prescription not found' })
    const [customers, users] = await Promise.all([
      rx.customer_id ? sbRequest<any[]>(`customers?id=eq.${rx.customer_id}&select=name,phone&limit=1`) : Promise.resolve([]),
      rx.created_by ? sbRequest<any[]>(`users?id=eq.${rx.created_by}&select=name&limit=1`) : Promise.resolve([]),
    ])
    res.json(normalizeRow({
      ...rx,
      customer_name: customers[0]?.name || null,
      customer_phone: customers[0]?.phone || null,
      created_by_name: users[0]?.name || null,
    }))
  } catch (error) {
    next(error)
  }
})

app.get('/api/dashboard', async (_req, res, next) => {
  try {
    const today = new Date().toISOString().slice(0, 10)
    const [customers, products, orders, appointments, invoices] = await Promise.all([
      sbRequest<any[]>('customers?select=id'),
      sbRequest<any[]>('products?order=stock.asc'),
      sbRequest<any[]>('orders?select=status,total,paid'),
      sbRequest<any[]>(`appointments?appointment_date=eq.${today}&select=id`),
      sbRequest<any[]>('invoices?select=total,paid,status,created_at'),
    ])
    const openOrders = orders.filter((o) => !['Completed', 'Cancelled'].includes(o.status))
    const activeInvoices = invoices.filter((i) => i.status !== 'Void')
    const salesToday = activeInvoices
      .filter((i) => String(i.created_at).slice(0, 10) === today)
      .reduce((sum, i) => sum + num(i.total), 0)
    const outstanding =
      openOrders.reduce((sum, o) => sum + Math.max(0, num(o.total) - num(o.paid)), 0) +
      activeInvoices.reduce((sum, i) => sum + Math.max(0, num(i.total) - num(i.paid)), 0)
    const lowStock = products
      .filter((p) => p.status === 'active' && num(p.stock) <= num(p.reorder_level))
      .slice(0, 8)
      .map(normalizeRow)

    res.json({
      customers: customers.length,
      products: products.length,
      orders: openOrders.length,
      appointments: appointments.length,
      lowStock,
      salesToday,
      outstanding,
    })
  } catch (error) {
    next(error)
  }
})

app.get('/api/reports', requireAdmin, async (req, res, next) => {
  try {
    const from = String(req.query.from || '')
    const to = String(req.query.to || '')
    const validDate = (value: string) => {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
      const parsed = new Date(`${value}T00:00:00.000Z`)
      return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value
    }
    if (!validDate(from) || !validDate(to) || from > to) {
      return res.status(400).json({ error: 'Choose a valid date range' })
    }
    const periodDays = Math.floor((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000) + 1
    if (periodDays > 366) return res.status(400).json({ error: 'Report date ranges cannot exceed 366 days' })
    const previousTo = new Date(Date.parse(`${from}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10)
    const previousFrom = new Date(Date.parse(`${previousTo}T00:00:00Z`) - (periodDays - 1) * 86_400_000).toISOString().slice(0, 10)

    const [invoices, invoiceItems, orders, appointments, products, customers] = await Promise.all([
      sbRequest<any[]>('invoices'),
      sbRequest<any[]>('invoice_items'),
      sbRequest<any[]>('orders?select=status,total,paid'),
      sbRequest<any[]>('appointments?select=appointment_date,status'),
      sbRequest<any[]>('products?select=stock,reorder_level,cost_price,status'),
      sbRequest<any[]>('customers?select=id,name'),
    ])
    const custMap = new Map(customers.map((c) => [Number(c.id), c.name]))
    const dateOf = (v: string) => String(v || '').slice(0, 10)
    const inRangeInvoices = invoices.filter((i) => dateOf(i.created_at) >= from && dateOf(i.created_at) <= to)
    const activeInRange = inRangeInvoices.filter((i) => i.status !== 'Void')
    const activePrev = invoices.filter((i) => i.status !== 'Void' && dateOf(i.created_at) >= previousFrom && dateOf(i.created_at) <= previousTo)

    const revenue = activeInRange.reduce((s, i) => s + num(i.total), 0)
    const collected = activeInRange.reduce((s, i) => s + num(i.paid), 0)
    const sales = {
      invoice_count: activeInRange.length,
      revenue,
      collected,
      average_sale: activeInRange.length ? revenue / activeInRange.length : 0,
    }
    const previous_revenue = activePrev.reduce((s, i) => s + num(i.total), 0)

    const dailyMap = new Map<string, { date: string; invoice_count: number; revenue: number; collected: number }>()
    for (const inv of activeInRange) {
      const d = dateOf(inv.created_at)
      const entry = dailyMap.get(d) || { date: d, invoice_count: 0, revenue: 0, collected: 0 }
      entry.invoice_count += 1
      entry.revenue += num(inv.total)
      entry.collected += num(inv.paid)
      dailyMap.set(d, entry)
    }
    const sales_by_day = Array.from({ length: periodDays }, (_, idx) => {
      const d = new Date(Date.parse(`${from}T00:00:00Z`) + idx * 86_400_000).toISOString().slice(0, 10)
      return dailyMap.get(d) || { date: d, invoice_count: 0, revenue: 0, collected: 0 }
    })

    const openOrders = orders.filter((o) => !['Completed', 'Cancelled'].includes(o.status))
    const outstanding =
      openOrders.reduce((s, o) => s + Math.max(0, num(o.total) - num(o.paid)), 0) +
      invoices.filter((i) => i.status !== 'Void').reduce((s, i) => s + Math.max(0, num(i.total) - num(i.paid)), 0)

    const activeProducts = products.filter((p) => p.status === 'active')
    const operations = {
      open_orders: openOrders.length,
      appointments: appointments.filter((a) => a.appointment_date >= from && a.appointment_date <= to && a.status !== 'Cancelled').length,
      low_stock_products: activeProducts.filter((p) => num(p.stock) <= num(p.reorder_level)).length,
      inventory_cost_value: activeProducts.reduce((s, p) => s + num(p.stock) * num(p.cost_price), 0),
    }

    const activeIds = new Set(activeInRange.map((i) => Number(i.id)))
    const prodAgg = new Map<string, { description: string; units_sold: number; revenue: number }>()
    for (const item of invoiceItems) {
      if (!activeIds.has(Number(item.invoice_id))) continue
      const key = String(item.description)
      const entry = prodAgg.get(key) || { description: key, units_sold: 0, revenue: 0 }
      entry.units_sold += num(item.quantity)
      entry.revenue += num(item.quantity) * num(item.unit_price)
      prodAgg.set(key, entry)
    }
    const top_products = [...prodAgg.values()].sort((a, b) => b.units_sold - a.units_sold || b.revenue - a.revenue).slice(0, 10)

    const statusAgg = new Map<string, { status: string; invoice_count: number; total: number }>()
    for (const inv of inRangeInvoices) {
      const key = String(inv.status)
      const entry = statusAgg.get(key) || { status: key, invoice_count: 0, total: 0 }
      entry.invoice_count += 1
      entry.total += num(inv.total)
      statusAgg.set(key, entry)
    }
    const payment_statuses = [...statusAgg.values()].sort((a, b) => b.total - a.total)

    const custAgg = new Map<number, { name: string; invoice_count: number; revenue: number }>()
    for (const inv of activeInRange) {
      if (!inv.customer_id) continue
      const cid = Number(inv.customer_id)
      const name = custMap.get(cid)
      if (!name) continue
      const entry = custAgg.get(cid) || { name, invoice_count: 0, revenue: 0 }
      entry.invoice_count += 1
      entry.revenue += num(inv.total)
      custAgg.set(cid, entry)
    }
    const top_customers = [...custAgg.values()].sort((a, b) => b.revenue - a.revenue).slice(0, 5)

    res.json({ from, to, sales, previous_revenue, outstanding, operations, sales_by_day, top_products, payment_statuses, top_customers })
  } catch (error) {
    next(error)
  }
})

app.post('/api/dashboard/reset-financials', requireAdmin, async (_req, res, next) => {
  try {
    await sbRequest('invoices?id=gt.0', { method: 'DELETE' })
    await sbRequest('orders?id=gt.0', { method: 'DELETE' })
    res.json({ message: 'Sales and outstanding balance records were reset' })
  } catch (error) {
    next(error)
  }
})

const productImageTypes = new Map([
  ['image/jpeg', 'jpg'],
  ['image/png', 'png'],
  ['image/webp', 'webp'],
])

app.post('/api/product-images', requireAdmin, express.raw({ type: [...productImageTypes.keys()], limit: '5mb' }), async (req, res, next) => {
  try {
    const contentType = String(req.headers['content-type'] || '').split(';')[0]
    if (!productImageTypes.has(contentType) || !Buffer.isBuffer(req.body) || req.body.length === 0) {
      return res.status(400).json({ error: 'Choose a JPEG, PNG, or WebP image' })
    }
    const { url } = getSupabaseConfig()
    const bucket = process.env.SUPABASE_STORAGE_BUCKET || 'product-images'
    const objectName = `${randomUUID()}.${productImageTypes.get(contentType)}`
    const objectPath = `${encodeURIComponent(bucket)}/${objectName}`
    const storageRes = await fetch(`${url}/storage/v1/object/${objectPath}`, {
      method: 'POST',
      headers: supabaseHeaders({ 'Content-Type': contentType }),
      body: new Uint8Array(req.body),
    })
    if (!storageRes.ok) {
      return res.status(502).json({ error: 'Supabase Storage could not save the product image' })
    }
    res.status(201).json({ image_url: `${url}/storage/v1/object/public/${objectPath}` })
  } catch (error) {
    next(error)
  }
})

async function getInvoiceFull(invoiceId: number) {
  const rows = await sbRequest<any[]>(`invoices?id=eq.${invoiceId}&limit=1`)
  const invoice = rows[0]
  if (!invoice) return undefined
  const [items, payments, customers, users] = await Promise.all([
    sbRequest<any[]>(`invoice_items?invoice_id=eq.${invoiceId}&order=id.asc`),
    sbRequest<any[]>(`invoice_payments?invoice_id=eq.${invoiceId}&order=id.asc`),
    invoice.customer_id ? sbRequest<any[]>(`customers?id=eq.${invoice.customer_id}&select=name&limit=1`) : Promise.resolve([]),
    sbRequest<any[]>('users?select=id,name'),
  ])
  const userMap = new Map(users.map((u) => [Number(u.id), u.name]))
  return {
    ...normalizeRow(invoice),
    customer_name: customers[0]?.name || null,
    cashier_name: userMap.get(Number(invoice.created_by)) || null,
    items: items.map((item) => ({
      description: item.description,
      quantity: num(item.quantity),
      unit_price: num(item.unit_price),
      line_total: num(item.quantity) * num(item.unit_price),
    })),
    payments: payments.map((p) => ({
      id: num(p.id),
      amount: num(p.amount),
      payment_method: p.payment_method,
      created_at: p.created_at,
      received_by_name: userMap.get(Number(p.received_by)) || null,
    })),
  }
}

app.post('/api/invoices', async (req, res, next) => {
  try {
    const body = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {}
    const { customer_id, items = [], discount = 0, tax = 0, paid = 0, payment_method = 'Cash', notes = '' } = body
    if (!Array.isArray(items) || items.length === 0 || items.length > 100) {
      return res.status(400).json({ error: 'A sale must contain between 1 and 100 items' })
    }
    const createdBy = Number((req as AuthRequest).user?.id) || null
    const cleanNotes = typeof notes === 'string' && notes.trim() ? notes.trim() : null
    const customerId = customer_id === undefined || customer_id === null || customer_id === '' ? null : Number(customer_id)
    const discountAmount = Math.max(0, num(discount))
    const taxAmount = Math.max(0, num(tax))
    const paidAmount = Math.max(0, num(paid))

    const productIds = [...new Set(items.map((i: any) => Number(i?.product_id)).filter((id) => Number.isSafeInteger(id) && id > 0))]
    const prodRows = productIds.length
      ? await sbRequest<any[]>(`products?id=in.(${productIds.join(',')})`)
      : []
    const prodMap = new Map(prodRows.map((p) => [Number(p.id), normalizeRow(p)]))

    let subtotal = 0
    const quantities = new Map<number, number>()
    const resolvedItems: { product_id: number | null; description: string; quantity: number; unit_price: number }[] = []

    for (const item of items) {
      const quantity = Number(item?.quantity)
      if (!Number.isSafeInteger(quantity) || quantity <= 0) {
        return res.status(400).json({ error: 'Item quantity must be a positive whole number' })
      }
      const productId = item?.product_id ? Number(item.product_id) : null
      if (!productId) {
        const desc = String(item?.description || '').trim()
        if (!desc) return res.status(400).json({ error: 'Custom items need a description' })
        const unitPrice = Math.max(0, num(item?.unit_price))
        subtotal += quantity * unitPrice
        resolvedItems.push({ product_id: null, description: desc, quantity, unit_price: unitPrice })
        continue
      }
      const product = prodMap.get(productId)
      if (!product) return res.status(400).json({ error: `Product ${productId} not found` })
      if (product.status !== 'active') return res.status(409).json({ error: `${product.name} is not active` })
      const nextQty = (quantities.get(productId) || 0) + quantity
      quantities.set(productId, nextQty)
      if (nextQty > product.stock) return res.status(409).json({ error: `Insufficient stock for ${product.name}` })
      const unitPrice = Math.max(0, num(product.selling_price))
      subtotal += quantity * unitPrice
      resolvedItems.push({ product_id: productId, description: product.name, quantity, unit_price: unitPrice })
    }

    const total = subtotal - discountAmount + taxAmount
    if (discountAmount > subtotal + taxAmount) return res.status(400).json({ error: 'Discount cannot exceed the sale amount' })
    if (paidAmount > total) return res.status(400).json({ error: 'Amount paid cannot exceed the invoice total' })

    const existing = await sbRequest<any[]>('invoices?select=id&order=id.desc&limit=1')
    const nextSeq = existing[0] ? Number(existing[0].id) + 1 : 1
    const invoiceNumber = String(nextSeq).padStart(6, '0')
    const method = String(payment_method || 'Cash')
    const status = paidAmount >= total ? 'Paid' : paidAmount > 0 ? 'Partial' : 'Unpaid'

    for (const [productId, quantity] of quantities) {
      const current = prodMap.get(productId)!
      await sbRequest(`products?id=eq.${productId}`, {
        method: 'PATCH',
        body: JSON.stringify({ stock: current.stock - quantity }),
      })
    }

    const createdInvoices = await sbRequest<any[]>('invoices', {
      method: 'POST',
      headers: { Prefer: 'return=representation' },
      body: JSON.stringify({
        invoice_number: invoiceNumber,
        customer_id: customerId,
        created_by: createdBy,
        subtotal,
        discount: discountAmount,
        tax: taxAmount,
        total,
        paid: paidAmount,
        payment_method: method,
        status,
        notes: cleanNotes,
      }),
    })
    const invoiceId = Number(createdInvoices[0].id)

    await sbRequest('invoice_items', {
      method: 'POST',
      body: JSON.stringify(resolvedItems.map((item) => ({ ...item, invoice_id: invoiceId }))),
    })
    if (paidAmount > 0) {
      await sbRequest('invoice_payments', {
        method: 'POST',
        body: JSON.stringify({ invoice_id: invoiceId, amount: paidAmount, payment_method: method, received_by: createdBy }),
      })
    }

    res.status(201).json(await getInvoiceFull(invoiceId))
  } catch (error) {
    next(error)
  }
})

app.get('/api/invoices', async (req, res, next) => {
  try {
    const search = String(req.query.search || '').trim().toLowerCase()
    const status = String(req.query.status || '').trim()
    const from = String(req.query.from || '').trim()
    const to = String(req.query.to || '').trim()
    const [invoices, customers, users] = await Promise.all([
      sbRequest<any[]>('invoices?order=id.desc'),
      sbRequest<any[]>('customers?select=id,name'),
      sbRequest<any[]>('users?select=id,name'),
    ])
    const custMap = new Map(customers.map((c) => [Number(c.id), c.name]))
    const userMap = new Map(users.map((u) => [Number(u.id), u.name]))
    let rows = invoices.map((inv) => normalizeRow({
      ...inv,
      customer_name: custMap.get(Number(inv.customer_id)) || null,
      cashier_name: userMap.get(Number(inv.created_by)) || null,
    }))
    if (search) {
      rows = rows.filter((r) => [r.invoice_number, r.customer_name, r.payment_method, r.notes].some((v) => String(v || '').toLowerCase().includes(search)))
    }
    if (status && status !== 'All') rows = rows.filter((r) => r.status === status)
    if (from) rows = rows.filter((r) => String(r.created_at).slice(0, 10) >= from)
    if (to) rows = rows.filter((r) => String(r.created_at).slice(0, 10) <= to)
    res.json(rows)
  } catch (error) {
    next(error)
  }
})

app.get('/api/invoices/:id', async (req, res, next) => {
  try {
    const invoice = await getInvoiceFull(Number(req.params.id))
    if (!invoice) return res.status(404).json({ error: 'Invoice not found' })
    res.json(invoice)
  } catch (error) {
    next(error)
  }
})

app.post('/api/invoices/:id/payments', async (req, res, next) => {
  try {
    const invoiceId = Number(req.params.id)
    const amount = Number(req.body?.amount)
    if (!Number.isFinite(amount) || amount <= 0) return res.status(400).json({ error: 'Payment amount must be greater than zero' })
    const rows = await sbRequest<any[]>(`invoices?id=eq.${invoiceId}&limit=1`)
    const inv = rows[0]
    if (!inv) return res.status(404).json({ error: 'Invoice not found' })
    if (inv.status === 'Void') return res.status(409).json({ error: 'Cannot record a payment on a voided invoice' })

    const total = num(inv.total)
    const paid = num(inv.paid)
    const remaining = Number((total - paid).toFixed(2))
    if (remaining <= 0) return res.status(409).json({ error: 'Invoice is already fully paid' })
    if (amount > remaining) return res.status(400).json({ error: `Payment cannot exceed the remaining balance (${remaining.toFixed(2)})` })

    const newPaid = Number((paid + amount).toFixed(2))
    const newStatus = newPaid >= total ? 'Paid' : 'Partial'
    const method = typeof req.body?.payment_method === 'string' && req.body.payment_method.trim()
      ? req.body.payment_method.trim()
      : (inv.payment_method || 'Cash')
    const receivedBy = Number((req as AuthRequest).user?.id) || null

    await sbRequest(`invoices?id=eq.${invoiceId}`, {
      method: 'PATCH',
      body: JSON.stringify({ paid: newPaid, status: newStatus, payment_method: method }),
    })
    await sbRequest('invoice_payments', {
      method: 'POST',
      body: JSON.stringify({ invoice_id: invoiceId, amount, payment_method: method, received_by: receivedBy }),
    })
    res.json(await getInvoiceFull(invoiceId))
  } catch (error) {
    next(error)
  }
})

async function restoreInvoiceStock(invoiceId: number) {
  const items = await sbRequest<any[]>(`invoice_items?invoice_id=eq.${invoiceId}&product_id=not.is.null&select=product_id,quantity`)
  for (const item of items) {
    const prod = await sbRequest<any[]>(`products?id=eq.${item.product_id}&select=stock&limit=1`)
    if (prod[0]) {
      await sbRequest(`products?id=eq.${item.product_id}`, {
        method: 'PATCH',
        body: JSON.stringify({ stock: num(prod[0].stock) + num(item.quantity) }),
      })
    }
  }
}

app.post('/api/invoices/:id/void', requireAdmin, async (req, res, next) => {
  try {
    const invoiceId = Number(req.params.id)
    const rows = await sbRequest<any[]>(`invoices?id=eq.${invoiceId}&limit=1`)
    if (!rows[0]) return res.status(404).json({ error: 'Invoice not found' })
    if (rows[0].status === 'Void') return res.status(409).json({ error: 'Invoice is already voided' })
    await restoreInvoiceStock(invoiceId)
    await sbRequest(`invoices?id=eq.${invoiceId}`, { method: 'PATCH', body: JSON.stringify({ status: 'Void' }) })
    res.json(await getInvoiceFull(invoiceId))
  } catch (error) {
    next(error)
  }
})

app.delete('/api/invoices/:id', requireAdmin, async (req, res, next) => {
  try {
    const invoiceId = Number(req.params.id)
    const rows = await sbRequest<any[]>(`invoices?id=eq.${invoiceId}&select=id,status&limit=1`)
    if (!rows[0]) return res.status(404).json({ error: 'Invoice not found' })
    if (rows[0].status !== 'Void') await restoreInvoiceStock(invoiceId)
    await sbRequest(`invoices?id=eq.${invoiceId}`, { method: 'DELETE' })
    res.status(204).send()
  } catch (error) {
    next(error)
  }
})

app.get('/api/settings', async (_req, res, next) => {
  try {
    const rows = await sbRequest<any[]>('settings?select=key,value')
    res.json(Object.fromEntries(rows.map((r) => [r.key, r.value])))
  } catch (error) {
    next(error)
  }
})

app.put('/api/settings', requireAdmin, async (req, res, next) => {
  try {
    const entries = Object.entries(req.body || {}).map(([key, value]) => ({ key, value: String(value) }))
    if (entries.length) {
      await sbRequest('settings?on_conflict=key', {
        method: 'POST',
        headers: { Prefer: 'resolution=merge-duplicates' },
        body: JSON.stringify(entries),
      })
    }
    res.json(req.body)
  } catch (error) {
    next(error)
  }
})

app.get('/api/users', requireAdmin, async (_req, res, next) => {
  try {
    const rows = await sbRequest<any[]>('users?select=id,name,email,role,active,created_at&order=id.asc')
    res.json(rows.map(normalizeRow))
  } catch (error) {
    next(error)
  }
})

app.post('/api/users', requireAdmin, async (req, res, next) => {
  try {
    const name = typeof req.body?.name === 'string' ? req.body.name.trim() : ''
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : ''
    const password = typeof req.body?.password === 'string' ? req.body.password : ''
    const role = req.body?.role === 'admin' ? 'admin' : 'staff'
    if (!name || !email) return res.status(400).json({ error: 'Name and email are required' })
    if (password.length < 8) return res.status(400).json({ error: 'Password must be at least 8 characters' })

    const created = await sbRequest<any[]>('users', {
      method: 'POST',
      headers: { Prefer: 'return=representation' },
      body: JSON.stringify({ name, email, password_hash: bcrypt.hashSync(password, 10), role, active: 1 }),
    })
    const { password_hash: _ignored, ...safeUser } = created[0]
    res.status(201).json(normalizeRow(safeUser))
  } catch (error) {
    next(error)
  }
})

app.put('/api/users/:id', requireAdmin, async (req, res, next) => {
  try {
    const targetId = Number(req.params.id)
    const actorId = Number((req as AuthRequest).user.id)
    const existing = await sbRequest<any[]>(`users?id=eq.${targetId}&limit=1`)
    const current = existing[0]
    if (!current) return res.status(404).json({ error: 'Employee not found' })

    const name = typeof req.body?.name === 'string' && req.body.name.trim() ? req.body.name.trim() : current.name
    const role = req.body?.role === 'admin' || req.body?.role === 'staff' ? req.body.role : current.role
    const active = req.body?.active === undefined ? num(current.active) : (Number(req.body.active) ? 1 : 0)
    const password = typeof req.body?.password === 'string' ? req.body.password : ''
    if (targetId === actorId && (active === 0 || role !== 'admin')) {
      return res.status(400).json({ error: 'You cannot deactivate or demote your own administrator account' })
    }
    if (password && password.length < 8) return res.status(400).json({ error: 'Password must be at least 8 characters' })

    const patch: Record<string, any> = { name, role, active }
    if (password) patch.password_hash = bcrypt.hashSync(password, 10)
    const updated = await sbRequest<any[]>(`users?id=eq.${targetId}`, {
      method: 'PATCH',
      headers: { Prefer: 'return=representation' },
      body: JSON.stringify(patch),
    })
    const { password_hash: _ignored, ...safeUser } = updated[0]
    res.json(normalizeRow(safeUser))
  } catch (error) {
    next(error)
  }
})

app.get('/api/backup', requireAdmin, async (_req, res, next) => {
  try {
    const tables = ['customers', 'products', 'prescriptions', 'orders', 'appointments', 'suppliers', 'purchases', 'invoices', 'invoice_items', 'invoice_payments', 'notifications', 'settings']
    const entries = await Promise.all(tables.map(async (t) => [t, await sbRequest<any[]>(t)] as const))
    const snapshot = Object.fromEntries(entries)
    res.setHeader('Content-Disposition', `attachment; filename="hikkaduwa-optical-${new Date().toISOString().slice(0, 10)}.json"`)
    res.json({ exported_at: new Date().toISOString(), data: snapshot })
  } catch (error) {
    next(error)
  }
})

app.use('/api', (_req, res) => {
  res.status(404).json({ error: 'API endpoint not found' })
})

app.use((err: any, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  console.error('Vercel API error', err)
  if (err instanceof ApiError) return res.status(err.status).json({ error: err.message })
  res.status(err?.status || 500).json({ error: 'Internal server error' })
})

export default app
