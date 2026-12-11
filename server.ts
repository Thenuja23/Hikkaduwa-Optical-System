import express from 'express'
import cors from 'cors'
import Database from 'better-sqlite3'
import bcrypt from 'bcryptjs'
import jwt from 'jsonwebtoken'
import path from 'node:path'
import fs from 'node:fs'
import os from 'node:os'
import https from 'node:https'
import tls from 'node:tls'
import { randomUUID } from 'node:crypto'
import { pathToFileURL } from 'node:url'

const envFile = path.join(process.cwd(), '.env')
if (fs.existsSync(envFile)) process.loadEnvFile(envFile)

const app = express()
const port = Number(process.env.PORT || 4000)
const jwtSecret = process.env.JWT_SECRET || 'development-only-change-before-production'
if (process.env.NODE_ENV === 'production' && !process.env.JWT_SECRET) {
  throw new Error('JWT_SECRET must be set in production')
}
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
app.use(cors({
  origin: corsOrigins ?? (process.env.NODE_ENV === 'production' ? false : true),
}))
app.use(express.json({ limit: '5mb' }))

const dataDir = path.join(process.cwd(), 'data')
const dbPath = process.env.DB_PATH || path.join(dataDir, 'hikkaduwa-optical.sqlite')
if (dbPath !== ':memory:') {
  fs.mkdirSync(path.dirname(dbPath), { recursive: true })
}
const db = new Database(dbPath)
db.pragma('journal_mode = WAL')
db.pragma('foreign_keys = ON')

db.exec(`
  CREATE TABLE IF NOT EXISTS users (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, email TEXT UNIQUE NOT NULL, password_hash TEXT NOT NULL, role TEXT NOT NULL DEFAULT 'staff', active INTEGER NOT NULL DEFAULT 1, created_at TEXT DEFAULT CURRENT_TIMESTAMP);
  CREATE TABLE IF NOT EXISTS customers (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, phone TEXT, email TEXT, address TEXT, date_of_birth TEXT, notes TEXT, created_at TEXT DEFAULT CURRENT_TIMESTAMP);
  CREATE TABLE IF NOT EXISTS products (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, sku TEXT UNIQUE, category TEXT, brand TEXT, selling_price REAL NOT NULL DEFAULT 0, cost_price REAL NOT NULL DEFAULT 0, stock INTEGER NOT NULL DEFAULT 0, reorder_level INTEGER NOT NULL DEFAULT 5, status TEXT DEFAULT 'active', image_url TEXT, created_at TEXT DEFAULT CURRENT_TIMESTAMP);
  CREATE TABLE IF NOT EXISTS prescriptions (id INTEGER PRIMARY KEY AUTOINCREMENT, customer_id INTEGER, created_by INTEGER, right_sphere TEXT, right_cylinder TEXT, right_axis TEXT, right_add TEXT, left_sphere TEXT, left_cylinder TEXT, left_axis TEXT, left_add TEXT, pd TEXT, notes TEXT, created_at TEXT DEFAULT CURRENT_TIMESTAMP, FOREIGN KEY(customer_id) REFERENCES customers(id), FOREIGN KEY(created_by) REFERENCES users(id));
  CREATE TABLE IF NOT EXISTS orders (id INTEGER PRIMARY KEY AUTOINCREMENT, customer_id INTEGER, status TEXT DEFAULT 'Pending', item_description TEXT, total REAL NOT NULL DEFAULT 0, paid REAL NOT NULL DEFAULT 0, due_date TEXT, notes TEXT, created_at TEXT DEFAULT CURRENT_TIMESTAMP, FOREIGN KEY(customer_id) REFERENCES customers(id));
  CREATE TABLE IF NOT EXISTS appointments (id INTEGER PRIMARY KEY AUTOINCREMENT, customer_id INTEGER, type TEXT, appointment_date TEXT, appointment_time TEXT, status TEXT DEFAULT 'Scheduled', notes TEXT, created_at TEXT DEFAULT CURRENT_TIMESTAMP, FOREIGN KEY(customer_id) REFERENCES customers(id));
  CREATE TABLE IF NOT EXISTS suppliers (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, contact_name TEXT, phone TEXT, email TEXT, address TEXT, notes TEXT, created_at TEXT DEFAULT CURRENT_TIMESTAMP);
  CREATE TABLE IF NOT EXISTS purchases (id INTEGER PRIMARY KEY AUTOINCREMENT, supplier_id INTEGER, reference TEXT, status TEXT DEFAULT 'Ordered', total REAL NOT NULL DEFAULT 0, purchase_date TEXT, notes TEXT, created_at TEXT DEFAULT CURRENT_TIMESTAMP, FOREIGN KEY(supplier_id) REFERENCES suppliers(id));
  CREATE TABLE IF NOT EXISTS invoices (id INTEGER PRIMARY KEY AUTOINCREMENT, invoice_number TEXT UNIQUE NOT NULL, customer_id INTEGER, created_by INTEGER, subtotal REAL NOT NULL DEFAULT 0, discount REAL NOT NULL DEFAULT 0, tax REAL NOT NULL DEFAULT 0, total REAL NOT NULL DEFAULT 0, paid REAL NOT NULL DEFAULT 0, payment_method TEXT, status TEXT DEFAULT 'Paid', notes TEXT, created_at TEXT DEFAULT CURRENT_TIMESTAMP, FOREIGN KEY(customer_id) REFERENCES customers(id), FOREIGN KEY(created_by) REFERENCES users(id));
  CREATE TABLE IF NOT EXISTS invoice_items (id INTEGER PRIMARY KEY AUTOINCREMENT, invoice_id INTEGER NOT NULL, product_id INTEGER, description TEXT NOT NULL, quantity INTEGER NOT NULL DEFAULT 1, unit_price REAL NOT NULL DEFAULT 0, FOREIGN KEY(invoice_id) REFERENCES invoices(id) ON DELETE CASCADE, FOREIGN KEY(product_id) REFERENCES products(id));
  CREATE TABLE IF NOT EXISTS invoice_payments (id INTEGER PRIMARY KEY AUTOINCREMENT, invoice_id INTEGER NOT NULL, amount REAL NOT NULL, payment_method TEXT NOT NULL DEFAULT 'Cash', received_by INTEGER, created_at TEXT DEFAULT CURRENT_TIMESTAMP, FOREIGN KEY(invoice_id) REFERENCES invoices(id) ON DELETE CASCADE, FOREIGN KEY(received_by) REFERENCES users(id));
  CREATE TABLE IF NOT EXISTS notifications (id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL, message TEXT, category TEXT DEFAULT 'General', read INTEGER NOT NULL DEFAULT 0, created_at TEXT DEFAULT CURRENT_TIMESTAMP);
  CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
`)

const productColumns = db.pragma('table_info(products)') as { name: string }[]
if (!productColumns.some((column) => column.name === 'image_url')) {
  db.exec('ALTER TABLE products ADD COLUMN image_url TEXT')
}
const invoiceColumns = db.pragma('table_info(invoices)') as { name: string }[]
if (!invoiceColumns.some((column) => column.name === 'created_by')) {
  db.exec('ALTER TABLE invoices ADD COLUMN created_by INTEGER REFERENCES users(id)')
}
if (!invoiceColumns.some((column) => column.name === 'notes')) {
  db.exec('ALTER TABLE invoices ADD COLUMN notes TEXT')
}
const prescriptionColumns = db.pragma('table_info(prescriptions)') as { name: string }[]
if (!prescriptionColumns.some((column) => column.name === 'created_by')) {
  db.exec('ALTER TABLE prescriptions ADD COLUMN created_by INTEGER REFERENCES users(id)')
}

const adminEmail = process.env.INITIAL_ADMIN_EMAIL || 'admin@hikkaduwaoptical.lk'
const admin = db.prepare('SELECT id FROM users WHERE email = ?').get(adminEmail)
if (!admin) {
  const initialAdminPassword = process.env.INITIAL_ADMIN_PASSWORD
    || (process.env.NODE_ENV === 'production' ? undefined : 'Admin@123')
  if (!initialAdminPassword) {
    throw new Error('Set INITIAL_ADMIN_PASSWORD before starting with a new production database')
  }
  db.prepare('INSERT INTO users (name,email,password_hash,role) VALUES (?,?,?,?)').run(
    'Administrator',
    adminEmail,
    bcrypt.hashSync(initialAdminPassword, 10),
    'admin',
  )
  db.prepare('INSERT OR IGNORE INTO settings (key,value) VALUES (?,?)').run('businessName', 'Hikkaduwa Optical')
  db.prepare('INSERT OR IGNORE INTO settings (key,value) VALUES (?,?)').run('currency', 'LKR')
}

type AuthRequest = express.Request & { user: jwt.JwtPayload }

function auth(req: express.Request, res: express.Response, next: express.NextFunction) {
  const token = req.headers.authorization?.replace(/^Bearer /, '')
  if (!token) return res.status(401).json({ error: 'Authentication required' })
  try {
    ;(req as AuthRequest).user = jwt.verify(token, jwtSecret) as jwt.JwtPayload
    next()
  } catch {
    res.status(401).json({ error: 'Invalid or expired session' })
  }
}

function requireAdmin(req: express.Request, res: express.Response, next: express.NextFunction) {
  if ((req as AuthRequest).user?.role !== 'admin') {
    return res.status(403).json({ error: 'Administrator access required' })
  }
  next()
}

const loginAttempts = new Map<string, { count: number; resetAt: number }>()
const LOGIN_WINDOW_MS = 15 * 60_000
const MAX_LOGIN_ATTEMPTS = 10

app.get('/api/health', (_req, res) => {
  res.json({ ok: true })
})

app.post('/api/auth/login', (req, res) => {
  const ip = req.ip || 'unknown'
  const now = Date.now()
  const attempt = loginAttempts.get(ip)
  if (attempt && attempt.resetAt > now && attempt.count >= MAX_LOGIN_ATTEMPTS) {
    return res.status(429).json({ error: 'Too many login attempts. Please try again in 15 minutes.' })
  }

  const email = typeof req.body?.email === 'string' ? req.body.email.trim() : ''
  const password = typeof req.body?.password === 'string' ? req.body.password : ''
  const user = db.prepare('SELECT * FROM users WHERE email = ? AND active = 1').get(email) as any
  if (!user || !bcrypt.compareSync(password, user.password_hash)) {
    const nextCount = attempt && attempt.resetAt > now ? attempt.count + 1 : 1
    loginAttempts.set(ip, { count: nextCount, resetAt: attempt && attempt.resetAt > now ? attempt.resetAt : now + LOGIN_WINDOW_MS })
    return res.status(401).json({ error: 'Invalid email or password' })
  }
  loginAttempts.delete(ip)
  const token = jwt.sign({ id: user.id, name: user.name, email: user.email, role: user.role }, jwtSecret, { expiresIn: '12h' })
  res.json({ token, user: { id: user.id, name: user.name, email: user.email, role: user.role } })
})

app.use('/api', auth)

app.post('/api/auth/change-password', (req, res) => {
  const userId = (req as AuthRequest).user.id
  const currentPassword = typeof req.body?.current_password === 'string' ? req.body.current_password : ''
  const newPassword = typeof req.body?.new_password === 'string' ? req.body.new_password : ''
  if (newPassword.length < 8) {
    return res.status(400).json({ error: 'New password must be at least 8 characters' })
  }
  const user = db.prepare('SELECT id, password_hash FROM users WHERE id = ? AND active = 1').get(userId) as
    | { id: number; password_hash: string }
    | undefined
  if (!user || !bcrypt.compareSync(currentPassword, user.password_hash)) {
    return res.status(401).json({ error: 'Current password is incorrect' })
  }
  db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(bcrypt.hashSync(newPassword, 10), userId)
  res.json({ message: 'Password updated' })
})

function tableRouter(table: string, allowed: string[], searchFields: string[] = [], adminWriteOnly = false) {
  const writeMiddleware = adminWriteOnly ? [requireAdmin] : []
  app.get(`/api/${table}`, (req, res) => {
    const search = String(req.query.search || '').trim()
    if (search && searchFields.length) {
      const clause = searchFields.map((field) => `${field} LIKE ?`).join(' OR ')
      const rows = db.prepare(`SELECT * FROM ${table} WHERE ${clause} ORDER BY id DESC LIMIT 500`).all(...searchFields.map(() => `%${search}%`))
      return res.json(rows)
    }
    if (table === 'prescriptions') {
      const from = String(req.query.from || '').trim()
      const to = String(req.query.to || '').trim()
      const conditions: string[] = []
      const params: unknown[] = []
      if (search) {
        conditions.push("(COALESCE(c.name, '') LIKE ? OR COALESCE(c.phone, '') LIKE ? OR COALESCE(p.notes, '') LIKE ? OR COALESCE(p.pd, '') LIKE ? OR ('RX-' || p.id) LIKE ?)")
        const like = `%${search}%`
        params.push(like, like, like, like, like)
      }
      if (from) {
        conditions.push('date(p.created_at) >= ?')
        params.push(from)
      }
      if (to) {
        conditions.push('date(p.created_at) <= ?')
        params.push(to)
      }
      const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : ''
      return res.json(db.prepare(`
        SELECT p.*, c.name AS customer_name, c.phone AS customer_phone, u.name AS created_by_name
        FROM prescriptions p
        LEFT JOIN customers c ON c.id = p.customer_id
        LEFT JOIN users u ON u.id = p.created_by
        ${where}
        ORDER BY p.id DESC
      `).all(...params))
    }
    res.json(db.prepare(`SELECT * FROM ${table} ORDER BY id DESC LIMIT 500`).all())
  })
  app.post(`/api/${table}`, ...writeMiddleware, (req, res) => {
    const keys = allowed.filter((key) => req.body[key] !== undefined)
    if (!keys.length) return res.status(400).json({ error: 'No valid fields supplied' })
    if (table === 'prescriptions') {
      const customerId = Number(req.body.customer_id)
      if (!Number.isSafeInteger(customerId) || customerId <= 0) {
        return res.status(400).json({ error: 'Select a patient before saving a prescription.' })
      }
      if (!db.prepare('SELECT id FROM customers WHERE id = ?').get(customerId)) {
        return res.status(400).json({ error: 'Selected patient does not exist.' })
      }
      const createdBy = Number((req as AuthRequest).user?.id) || null
      if (createdBy !== null && !keys.includes('created_by')) {
        keys.push('created_by')
        req.body.created_by = createdBy
      }
    }
    if (table === 'products' && !String(req.body.image_url || '').trim()) {
      return res.status(400).json({ error: 'A product image is required' })
    }
    let generatedSku: string | undefined
    if (table === 'products' && !String(req.body.sku || '').trim()) {
      do {
        generatedSku = `SKU-${randomUUID().slice(0, 8).toUpperCase()}`
      } while (db.prepare('SELECT id FROM products WHERE sku = ?').get(generatedSku))
      if (!keys.includes('sku')) keys.push('sku')
    }
    const cols = keys.join(', ')
    const placeholders = keys.map(() => '?').join(', ')
    const values = keys.map((key) => key === 'sku' && generatedSku
      ? generatedSku
      : ['customer_id', 'supplier_id'].includes(key) && req.body[key] === ''
        ? null
        : req.body[key])
    try {
      const result = db.prepare(`INSERT INTO ${table} (${cols}) VALUES (${placeholders})`).run(...values)
      res.status(201).json(db.prepare(`SELECT * FROM ${table} WHERE id = ?`).get(result.lastInsertRowid))
    } catch (error: any) {
      if (error?.code === 'SQLITE_CONSTRAINT_FOREIGNKEY') {
        return res.status(400).json({ error: 'Selected customer or supplier does not exist.' })
      }
      if (error?.code === 'SQLITE_CONSTRAINT_UNIQUE') {
        return res.status(409).json({ error: 'A record with this unique value already exists.' })
      }
      throw error
    }
  })
  app.put(`/api/${table}/:id`, ...writeMiddleware, (req, res) => {
    const keys = allowed.filter((key) => req.body[key] !== undefined)
    if (!keys.length) return res.status(400).json({ error: 'No valid fields supplied' })
    if (table === 'prescriptions') {
      const current = db.prepare('SELECT customer_id FROM prescriptions WHERE id = ?').get(req.params.id) as
        | { customer_id: number | null }
        | undefined
      if (!current) return res.status(404).json({ error: 'Record not found' })
      const customerId = Number(req.body.customer_id ?? current.customer_id)
      if (!Number.isSafeInteger(customerId) || customerId <= 0) {
        return res.status(400).json({ error: 'Select a patient before saving a prescription.' })
      }
      if (!db.prepare('SELECT id FROM customers WHERE id = ?').get(customerId)) {
        return res.status(400).json({ error: 'Selected patient does not exist.' })
      }
    }
    if (table === 'products') {
      const current = db.prepare('SELECT image_url FROM products WHERE id = ?').get(req.params.id) as { image_url: string | null } | undefined
      if (!current) return res.status(404).json({ error: 'Record not found' })
      const imageUrl = req.body.image_url === undefined ? current.image_url : req.body.image_url
      if (typeof imageUrl !== 'string' || !imageUrl.trim()) {
        return res.status(400).json({ error: 'A product image is required' })
      }
    }
    const values = keys.map((key) => (['customer_id', 'supplier_id'].includes(key) || (table === 'products' && key === 'sku')) && req.body[key] === '' ? null : req.body[key])
    try {
      db.prepare(`UPDATE ${table} SET ${keys.map((key) => `${key} = ?`).join(', ')} WHERE id = ?`).run(...values, req.params.id)
      const row = db.prepare(`SELECT * FROM ${table} WHERE id = ?`).get(req.params.id)
      if (!row) return res.status(404).json({ error: 'Record not found' })
      res.json(row)
    } catch (error: any) {
      if (error?.code === 'SQLITE_CONSTRAINT_FOREIGNKEY') {
        return res.status(400).json({ error: 'Selected customer or supplier does not exist.' })
      }
      if (error?.code === 'SQLITE_CONSTRAINT_UNIQUE') {
        return res.status(409).json({ error: 'A record with this unique value already exists.' })
      }
      throw error
    }
  })
  app.delete(`/api/${table}/:id`, requireAdmin, (req, res) => {
    try {
      const result = db.prepare(`DELETE FROM ${table} WHERE id = ?`).run(req.params.id)
      if (!result.changes) return res.status(404).json({ error: 'Record not found' })
      res.status(204).send()
    } catch (error: any) {
      if (error?.code === 'SQLITE_CONSTRAINT_FOREIGNKEY') {
        return res.status(409).json({ error: 'Cannot delete this record because it is linked to existing sales, orders, or prescriptions.' })
      }
      throw error
    }
  })
}

tableRouter('customers', ['name','phone','email','address','date_of_birth','notes'], ['name','phone','email'])
tableRouter('products', ['name','sku','category','brand','selling_price','cost_price','stock','reorder_level','status','image_url'], ['name','sku','brand','category'], true)
tableRouter('prescriptions', ['customer_id','right_sphere','right_cylinder','right_axis','right_add','left_sphere','left_cylinder','left_axis','left_add','pd','notes'])
tableRouter('orders', ['customer_id','status','item_description','total','paid','due_date','notes'])
tableRouter('appointments', ['customer_id','type','appointment_date','appointment_time','status','notes'])
tableRouter('suppliers', ['name','contact_name','phone','email','address','notes'], ['name','contact_name','phone'], true)
tableRouter('purchases', ['supplier_id','reference','status','total','purchase_date','notes'], [], true)
tableRouter('notifications', ['title','message','category','read'])

app.get('/api/prescriptions/:id', (req, res) => {
  const prescription = db.prepare(`
    SELECT p.*, c.name AS customer_name, c.phone AS customer_phone, u.name AS created_by_name
    FROM prescriptions p
    LEFT JOIN customers c ON c.id = p.customer_id
    LEFT JOIN users u ON u.id = p.created_by
    WHERE p.id = ?
  `).get(req.params.id)
  if (!prescription) return res.status(404).json({ error: 'Prescription not found' })
  res.json(prescription)
})

app.get('/api/dashboard', (_req, res) => {
  const scalar = (sql: string) => (db.prepare(sql).get() as any).value
  const today = new Date().toISOString().slice(0, 10)
  res.json({
    customers: scalar('SELECT COUNT(*) value FROM customers'),
    products: scalar('SELECT COUNT(*) value FROM products'),
    orders: scalar("SELECT COUNT(*) value FROM orders WHERE status NOT IN ('Completed', 'Cancelled')"),
    appointments: db.prepare('SELECT COUNT(*) value FROM appointments WHERE appointment_date = ?').get(today).value,
    lowStock: db.prepare("SELECT * FROM products WHERE status = 'active' AND stock <= reorder_level ORDER BY stock ASC LIMIT 8").all(),
    salesToday: db.prepare("SELECT COALESCE(SUM(total),0) value FROM invoices WHERE status != 'Void' AND substr(created_at,1,10) = ?").get(today).value,
    outstanding: scalar(`
      SELECT
        COALESCE((SELECT SUM(CASE WHEN total > paid THEN total - paid ELSE 0 END)
          FROM orders WHERE status NOT IN ('Completed', 'Cancelled')), 0)
        + COALESCE((SELECT SUM(CASE WHEN total > paid THEN total - paid ELSE 0 END)
          FROM invoices WHERE status != 'Void'), 0) value
    `),
  })
})

app.get('/api/reports', requireAdmin, (req, res) => {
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
  const sales = db.prepare(`
    SELECT COUNT(*) AS invoice_count,
      COALESCE(SUM(total), 0) AS revenue,
      COALESCE(SUM(paid), 0) AS collected,
      COALESCE(AVG(total), 0) AS average_sale
    FROM invoices
    WHERE status != 'Void' AND date(created_at) BETWEEN ? AND ?
  `).get(from, to) as { invoice_count: number; revenue: number; collected: number; average_sale: number }
  const previous = db.prepare(`
    SELECT COALESCE(SUM(total), 0) AS revenue
    FROM invoices
    WHERE status != 'Void' AND date(created_at) BETWEEN ? AND ?
  `).get(previousFrom, previousTo) as { revenue: number }
  const dailyRows = db.prepare(`
    SELECT date(created_at) AS date,
      COUNT(*) AS invoice_count,
      COALESCE(SUM(total), 0) AS revenue,
      COALESCE(SUM(paid), 0) AS collected
    FROM invoices
    WHERE status != 'Void' AND date(created_at) BETWEEN ? AND ?
    GROUP BY date(created_at)
    ORDER BY date(created_at)
  `).all(from, to) as { date: string; invoice_count: number; revenue: number; collected: number }[]
  const dailyByDate = new Map(dailyRows.map((row) => [row.date, row]))
  const salesByDay = Array.from({ length: periodDays }, (_, index) => {
    const date = new Date(Date.parse(`${from}T00:00:00Z`) + index * 86_400_000).toISOString().slice(0, 10)
    return dailyByDate.get(date) || { date, invoice_count: 0, revenue: 0, collected: 0 }
  })
  const outstanding = db.prepare(`
    SELECT
      COALESCE((SELECT SUM(CASE WHEN total > paid THEN total - paid ELSE 0 END)
        FROM orders WHERE status NOT IN ('Completed', 'Cancelled')), 0)
      + COALESCE((SELECT SUM(CASE WHEN total > paid THEN total - paid ELSE 0 END)
        FROM invoices WHERE status != 'Void'), 0) AS total
  `).get() as { total: number }
  const operations = db.prepare(`
    SELECT
      (SELECT COUNT(*) FROM orders WHERE status NOT IN ('Completed', 'Cancelled')) AS open_orders,
      (SELECT COUNT(*) FROM appointments WHERE appointment_date BETWEEN ? AND ? AND status NOT IN ('Cancelled')) AS appointments,
      (SELECT COUNT(*) FROM products WHERE stock <= reorder_level AND status = 'active') AS low_stock_products,
      (SELECT COALESCE(SUM(stock * cost_price), 0) FROM products WHERE status = 'active') AS inventory_cost_value
  `).get(from, to) as { open_orders: number; appointments: number; low_stock_products: number; inventory_cost_value: number }

  const topProducts = db.prepare(`
    SELECT ii.description, COALESCE(SUM(ii.quantity), 0) AS units_sold,
      COALESCE(SUM(ii.quantity * ii.unit_price), 0) AS revenue
    FROM invoice_items ii
    JOIN invoices i ON i.id = ii.invoice_id
    WHERE i.status != 'Void' AND date(i.created_at) BETWEEN ? AND ?
    GROUP BY ii.description
    ORDER BY units_sold DESC, revenue DESC
    LIMIT 10
  `).all(from, to)
  const paymentStatuses = db.prepare(`
    SELECT status, COUNT(*) AS invoice_count, COALESCE(SUM(total), 0) AS total
    FROM invoices
    WHERE date(created_at) BETWEEN ? AND ?
    GROUP BY status
    ORDER BY total DESC
  `).all(from, to)
  const topCustomers = db.prepare(`
    SELECT c.name, COUNT(i.id) AS invoice_count, COALESCE(SUM(i.total), 0) AS revenue
    FROM invoices i
    JOIN customers c ON c.id = i.customer_id
    WHERE i.status != 'Void' AND date(i.created_at) BETWEEN ? AND ?
    GROUP BY c.id
    ORDER BY revenue DESC
    LIMIT 5
  `).all(from, to)

  res.json({
    from,
    to,
    sales,
    previous_revenue: previous.revenue,
    outstanding: outstanding.total,
    operations,
    sales_by_day: salesByDay,
    top_products: topProducts,
    payment_statuses: paymentStatuses,
    top_customers: topCustomers,
  })
})

app.post('/api/dashboard/reset-financials', requireAdmin, (_req, res) => {

  const reset = db.transaction(() => {
    db.prepare('DELETE FROM invoices').run()
    db.prepare('DELETE FROM orders').run()
  })
  reset()
  res.json({ message: 'Sales and outstanding balance records were reset' })
})

const productImageTypes = new Map([
  ['image/jpeg', 'jpg'],
  ['image/png', 'png'],
  ['image/webp', 'webp'],
])

function postBinaryHttps(url: string, headers: Record<string, string>, body: Buffer): Promise<{ status: number; text: string }> {
  const extraCaPath = process.env.NODE_EXTRA_CA_CERTS || process.env.SSL_CERT_FILE
  const ca = extraCaPath && fs.existsSync(extraCaPath)
    ? [...tls.rootCertificates, fs.readFileSync(extraCaPath, 'utf8')]
    : undefined

  return new Promise((resolve, reject) => {
    const req = https.request(url, {
      method: 'POST',
      headers: { ...headers, 'Content-Length': String(body.length) },
      ...(ca ? { ca } : {}),
    }, (res) => {
      const chunks: Buffer[] = []
      res.on('data', (chunk) => chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)))
      res.on('end', () => {
        resolve({ status: res.statusCode || 500, text: Buffer.concat(chunks).toString('utf8') })
      })
    })
    req.on('error', reject)
    req.write(body)
    req.end()
  })
}

app.post('/api/product-images', requireAdmin, express.raw({ type: [...productImageTypes.keys()], limit: '5mb' }), async (req, res) => {
  const contentType = String(req.headers['content-type'] || '').split(';')[0]
  if (!productImageTypes.has(contentType) || !Buffer.isBuffer(req.body) || req.body.length === 0) {
    return res.status(400).json({ error: 'Choose a JPEG, PNG, or WebP image' })
  }

  const supabaseUrl = process.env.SUPABASE_URL?.replace(/\/+$/, '')
  const storageKey = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!supabaseUrl || !storageKey || storageKey.startsWith('sb_publishable_')) {
    return res.status(503).json({ error: 'Set a Supabase server secret key to enable product image storage' })
  }

  const bucket = process.env.SUPABASE_STORAGE_BUCKET || 'product-images'
  const objectName = `${randomUUID()}.${productImageTypes.get(contentType)}`
  const objectPath = `${encodeURIComponent(bucket)}/${objectName}`
  let storageResponse: { status: number; text: string }
  try {
    storageResponse = await postBinaryHttps(`${supabaseUrl}/storage/v1/object/${objectPath}`, {
      apikey: storageKey,
      ...(storageKey.startsWith('eyJ') ? { Authorization: `Bearer ${storageKey}` } : {}),
      'Content-Type': contentType,
    }, req.body)
  } catch (error) {
    console.error('Unable to reach Supabase Storage', error)
    return res.status(502).json({ error: 'Unable to reach Supabase Storage' })
  }

  if (storageResponse.status < 200 || storageResponse.status >= 300) {
    console.error('Supabase Storage rejected product image upload', storageResponse.status, storageResponse.text)
    return res.status(502).json({ error: 'Supabase Storage could not save the product image' })
  }

  res.status(201).json({
    image_url: `${supabaseUrl}/storage/v1/object/public/${objectPath}`,
  })
})

class ApiError extends Error {
  constructor(message: string, readonly status: number) {
    super(message)
  }
}

function getInvoice(invoiceId: number) {
  const invoice = db.prepare(`
    SELECT i.*, c.name AS customer_name, u.name AS cashier_name
    FROM invoices i
    LEFT JOIN customers c ON c.id = i.customer_id
    LEFT JOIN users u ON u.id = i.created_by
    WHERE i.id = ?
  `).get(invoiceId) as any
  if (!invoice) return undefined
  invoice.items = db.prepare(`
    SELECT description, quantity, unit_price, quantity * unit_price AS line_total
    FROM invoice_items
    WHERE invoice_id = ?
    ORDER BY id
  `).all(invoiceId)
  invoice.payments = db.prepare(`
    SELECT p.id, p.amount, p.payment_method, p.created_at, u.name AS received_by_name
    FROM invoice_payments p
    LEFT JOIN users u ON u.id = p.received_by
    WHERE p.invoice_id = ?
    ORDER BY p.id
  `).all(invoiceId)
  return invoice
}

app.post('/api/invoices', (req, res) => {
  const body = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {}
  const { customer_id, items = [], discount = 0, tax = 0, paid = 0, payment_method = 'Cash', notes = '' } = body
  const createdBy = Number((req as AuthRequest).user?.id) || null
  const cleanNotes = typeof notes === 'string' && notes.trim() ? notes.trim() : null
  if (!Array.isArray(items) || items.length === 0 || items.length > 100) {
    return res.status(400).json({ error: 'A sale must contain between 1 and 100 items' })
  }

  const parseAmount = (value: unknown, label: string) => {
    const amount = Number(value)
    if (!Number.isFinite(amount) || amount < 0) throw new ApiError(`${label} must be a non-negative number`, 400)
    return amount
  }

  try {
    const customerId = customer_id === undefined || customer_id === null || customer_id === '' ? null : Number(customer_id)
    if (customerId !== null && (!Number.isSafeInteger(customerId) || customerId <= 0)) {
      throw new ApiError('Customer is invalid', 400)
    }
    if (customerId !== null && !db.prepare('SELECT id FROM customers WHERE id = ?').get(customerId)) {
      throw new ApiError('Customer not found', 400)
    }

    const discountAmount = parseAmount(discount, 'Discount')
    const taxAmount = parseAmount(tax, 'Tax')
    const paidAmount = parseAmount(paid, 'Amount paid')
    const parsedItems = items.map((item: any) => {
      if (!item || typeof item !== 'object') throw new ApiError('Sale item is invalid', 400)
      const quantity = Number(item.quantity)
      if (!Number.isSafeInteger(quantity) || quantity <= 0) {
        throw new ApiError('Item quantity must be a positive whole number', 400)
      }
      const productId = item.product_id === null || item.product_id === '' || item.product_id === undefined
        ? null
        : Number(item.product_id)
      if (productId !== null && (!Number.isSafeInteger(productId) || productId <= 0)) {
        throw new ApiError('Product is invalid', 400)
      }
      const description = String(item.description || '').trim()
      if (productId === null && !description) throw new ApiError('Custom items need a description', 400)
      const unitPrice = productId === null ? parseAmount(item.unit_price, 'Item price') : 0
      return { productId, description, quantity, unitPrice }
    })

    const transaction = db.transaction(() => {
      let subtotal = 0
      const quantities = new Map<number, number>()
      const resolvedItems = parsedItems.map((item) => {
        if (item.productId === null) {
          subtotal += item.quantity * item.unitPrice
          return item
        }

        const product = db.prepare('SELECT id, name, selling_price, stock, status FROM products WHERE id = ?').get(item.productId) as
          | { id: number; name: string; selling_price: number; stock: number; status: string }
          | undefined
        if (!product) throw new ApiError(`Product ${item.productId} not found`, 400)
        if (product.status !== 'active') throw new ApiError(`${product.name} is not active`, 409)

        const totalQuantity = (quantities.get(product.id) || 0) + item.quantity
        quantities.set(product.id, totalQuantity)
        if (totalQuantity > product.stock) throw new ApiError(`Insufficient stock for ${product.name}`, 409)

        const unitPrice = parseAmount(product.selling_price, `${product.name} price`)
        subtotal += item.quantity * unitPrice
        return { ...item, description: product.name, unitPrice }
      })

      const total = subtotal - discountAmount + taxAmount
      if (!Number.isFinite(subtotal) || !Number.isFinite(total)) {
        throw new ApiError('Sale amounts exceed the supported range', 400)
      }
      if (discountAmount > subtotal + taxAmount) throw new ApiError('Discount cannot exceed the sale amount', 400)
      if (paidAmount > total) throw new ApiError('Amount paid cannot exceed the invoice total', 400)

      for (const [productId, quantity] of quantities) {
        const result = db.prepare('UPDATE products SET stock = stock - ? WHERE id = ? AND stock >= ? AND status = ?')
          .run(quantity, productId, quantity, 'active')
        if (!result.changes) throw new ApiError('Stock changed during checkout; refresh and try again', 409)
      }

      const { next: nextInvoiceNumber } = db.prepare(`
        SELECT MAX(current_number) + 1 AS next
        FROM (
          SELECT COALESCE((SELECT seq FROM sqlite_sequence WHERE name = 'invoices'), 0) AS current_number
          UNION ALL
          SELECT COALESCE(MAX(CAST(invoice_number AS INTEGER)), 0)
          FROM invoices
          WHERE length(invoice_number) = 6 AND invoice_number NOT GLOB '*[^0-9]*'
        )
      `).get() as { next: number }
      if (nextInvoiceNumber > 999999) throw new ApiError('Six-digit invoice number capacity has been reached', 409)
      const invoiceNumber = String(nextInvoiceNumber).padStart(6, '0')
      const method = String(payment_method || 'Cash')
      const status = paidAmount >= total ? 'Paid' : paidAmount > 0 ? 'Partial' : 'Unpaid'
      const result = db.prepare('INSERT INTO invoices (invoice_number,customer_id,created_by,subtotal,discount,tax,total,paid,payment_method,status,notes) VALUES (?,?,?,?,?,?,?,?,?,?,?)')
        .run(invoiceNumber, customerId, createdBy, subtotal, discountAmount, taxAmount, total, paidAmount, method, status, cleanNotes)
      const invoiceId = Number(result.lastInsertRowid)
      for (const item of resolvedItems) {
        db.prepare('INSERT INTO invoice_items (invoice_id,product_id,description,quantity,unit_price) VALUES (?,?,?,?,?)')
          .run(invoiceId, item.productId, item.description, item.quantity, item.unitPrice)
      }
      if (paidAmount > 0) {
        db.prepare('INSERT INTO invoice_payments (invoice_id,amount,payment_method,received_by) VALUES (?,?,?,?)')
          .run(invoiceId, paidAmount, method, createdBy)
      }
      return invoiceId
    })
    res.status(201).json(getInvoice(transaction()))
  } catch (error) {
    if (error instanceof ApiError) return res.status(error.status).json({ error: error.message })
    throw error
  }
})
app.get('/api/invoices', (req, res) => {
  const search = String(req.query.search || '').trim()
  const status = String(req.query.status || '').trim()
  const from = String(req.query.from || '').trim()
  const to = String(req.query.to || '').trim()
  const conditions: string[] = []
  const params: unknown[] = []
  if (search) {
    conditions.push('(i.invoice_number LIKE ? OR COALESCE(c.name, \'\') LIKE ? OR COALESCE(i.payment_method, \'\') LIKE ? OR COALESCE(i.notes, \'\') LIKE ?)')
    const like = `%${search}%`
    params.push(like, like, like, like)
  }
  if (status && status !== 'All') {
    conditions.push('i.status = ?')
    params.push(status)
  }
  if (from) {
    conditions.push('date(i.created_at) >= ?')
    params.push(from)
  }
  if (to) {
    conditions.push('date(i.created_at) <= ?')
    params.push(to)
  }
  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : ''
  res.json(db.prepare(`
    SELECT i.*, c.name AS customer_name, u.name AS cashier_name
    FROM invoices i
    LEFT JOIN customers c ON c.id = i.customer_id
    LEFT JOIN users u ON u.id = i.created_by
    ${where}
    ORDER BY i.id DESC
  `).all(...params))
})
app.get('/api/invoices/:id', (req, res) => {
  const invoice = getInvoice(Number(req.params.id))
  if (!invoice) return res.status(404).json({ error: 'Invoice not found' })
  res.json(invoice)
})

app.patch('/api/invoices/:id/number', requireAdmin, (req, res) => {
  const invoiceId = Number(req.params.id)
  if (!Number.isSafeInteger(invoiceId) || invoiceId <= 0) {
    return res.status(400).json({ error: 'Invoice ID is invalid' })
  }
  const invoiceNumber = typeof req.body?.invoice_number === 'string' ? req.body.invoice_number.trim() : ''
  if (!/^\d{6}$/.test(invoiceNumber)) {
    return res.status(400).json({ error: 'Invoice number must contain exactly six digits' })
  }
  if (!db.prepare('SELECT id FROM invoices WHERE id = ?').get(invoiceId)) {
    return res.status(404).json({ error: 'Invoice not found' })
  }
  try {
    db.prepare('UPDATE invoices SET invoice_number = ? WHERE id = ?').run(invoiceNumber, invoiceId)
  } catch (error: any) {
    if (error?.code === 'SQLITE_CONSTRAINT_UNIQUE') {
      return res.status(409).json({ error: 'That invoice number is already in use' })
    }
    throw error
  }
  res.json({ id: invoiceId, invoice_number: invoiceNumber })
})

app.post('/api/invoices/:id/payments', (req, res) => {
  const invoiceId = Number(req.params.id)
  const amount = Number(req.body?.amount)
  if (!Number.isFinite(amount) || amount <= 0) {
    return res.status(400).json({ error: 'Payment amount must be greater than zero' })
  }
  const paymentMethod = typeof req.body?.payment_method === 'string' && req.body.payment_method.trim()
    ? req.body.payment_method.trim()
    : null

  try {
    const updatedId = db.transaction(() => {
      const invoice = db.prepare('SELECT id, total, paid, status, payment_method FROM invoices WHERE id = ?').get(invoiceId) as
        | { id: number; total: number; paid: number; status: string; payment_method: string | null }
        | undefined
      if (!invoice) throw new ApiError('Invoice not found', 404)
      if (invoice.status === 'Void') throw new ApiError('Cannot record a payment on a voided invoice', 409)
      const remaining = Number((invoice.total - invoice.paid).toFixed(2))
      if (remaining <= 0) throw new ApiError('Invoice is already fully paid', 409)
      if (amount > remaining) throw new ApiError(`Payment cannot exceed the remaining balance (${remaining.toFixed(2)})`, 400)

      const newPaid = Number((invoice.paid + amount).toFixed(2))
      const newStatus = newPaid >= invoice.total ? 'Paid' : 'Partial'
      const method = paymentMethod || invoice.payment_method || 'Cash'
      const receivedBy = Number((req as AuthRequest).user?.id) || null
      db.prepare('UPDATE invoices SET paid = ?, status = ?, payment_method = ? WHERE id = ?')
        .run(newPaid, newStatus, method, invoiceId)
      db.prepare('INSERT INTO invoice_payments (invoice_id,amount,payment_method,received_by) VALUES (?,?,?,?)')
        .run(invoiceId, amount, method, receivedBy)
      return invoiceId
    })()
    res.json(getInvoice(updatedId))
  } catch (error) {
    if (error instanceof ApiError) return res.status(error.status).json({ error: error.message })
    throw error
  }
})

app.post('/api/invoices/:id/void', requireAdmin, (req, res) => {
  const invoiceId = Number(req.params.id)
  try {
    const voidedId = db.transaction(() => {
      const invoice = db.prepare('SELECT id, status FROM invoices WHERE id = ?').get(invoiceId) as
        | { id: number; status: string }
        | undefined
      if (!invoice) throw new ApiError('Invoice not found', 404)
      if (invoice.status === 'Void') throw new ApiError('Invoice is already voided', 409)

      const items = db.prepare('SELECT product_id, quantity FROM invoice_items WHERE invoice_id = ? AND product_id IS NOT NULL').all(invoiceId) as
        | { product_id: number; quantity: number }[]
      for (const item of items) {
        db.prepare('UPDATE products SET stock = stock + ? WHERE id = ?').run(item.quantity, item.product_id)
      }
      db.prepare("UPDATE invoices SET status = 'Void' WHERE id = ?").run(invoiceId)
      return invoiceId
    })()
    res.json(getInvoice(voidedId))
  } catch (error) {
    if (error instanceof ApiError) return res.status(error.status).json({ error: error.message })
    throw error
  }
})

app.delete('/api/invoices/:id', requireAdmin, (req, res) => {
  const invoiceId = Number(req.params.id)
  try {
    db.transaction(() => {
      const invoice = db.prepare('SELECT id, status FROM invoices WHERE id = ?').get(invoiceId) as
        | { id: number; status: string }
        | undefined
      if (!invoice) throw new ApiError('Invoice not found', 404)

      if (invoice.status !== 'Void') {
        const items = db.prepare('SELECT product_id, quantity FROM invoice_items WHERE invoice_id = ? AND product_id IS NOT NULL').all(invoiceId) as
          | { product_id: number; quantity: number }[]
        for (const item of items) {
          db.prepare('UPDATE products SET stock = stock + ? WHERE id = ?').run(item.quantity, item.product_id)
        }
      }
      db.prepare('DELETE FROM invoices WHERE id = ?').run(invoiceId)
    })()
    res.status(204).send()
  } catch (error) {
    if (error instanceof ApiError) return res.status(error.status).json({ error: error.message })
    throw error
  }
})

app.get('/api/settings', (_req, res) => {
  res.json(Object.fromEntries(db.prepare('SELECT key,value FROM settings').all().map((row: any) => [row.key, row.value])))
})
app.put('/api/settings', requireAdmin, (req, res) => {
  const transaction = db.transaction(() => {
    for (const [key, value] of Object.entries(req.body)) {
      db.prepare('INSERT INTO settings (key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run(key, String(value))
    }
  })
  transaction()
  res.json(req.body)
})

app.get('/api/users', requireAdmin, (_req, res) => {
  res.json(db.prepare('SELECT id,name,email,role,active,created_at FROM users ORDER BY id').all())
})

app.post('/api/users', requireAdmin, (req, res) => {
  const name = typeof req.body?.name === 'string' ? req.body.name.trim() : ''
  const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : ''
  const password = typeof req.body?.password === 'string' ? req.body.password : ''
  const role = req.body?.role === 'admin' ? 'admin' : 'staff'
  if (!name || !email) return res.status(400).json({ error: 'Name and email are required' })
  if (password.length < 8) return res.status(400).json({ error: 'Password must be at least 8 characters' })

  try {
    const result = db.prepare('INSERT INTO users (name,email,password_hash,role) VALUES (?,?,?,?)')
      .run(name, email, bcrypt.hashSync(password, 10), role)
    const user = db.prepare('SELECT id,name,email,role,active,created_at FROM users WHERE id = ?').get(result.lastInsertRowid)
    res.status(201).json(user)
  } catch (error: any) {
    if (error?.code === 'SQLITE_CONSTRAINT_UNIQUE') {
      return res.status(409).json({ error: 'An employee with this email already exists' })
    }
    throw error
  }
})

app.put('/api/users/:id', requireAdmin, (req, res) => {
  const targetId = Number(req.params.id)
  const actorId = Number((req as AuthRequest).user.id)
  const current = db.prepare('SELECT id,name,email,role,active FROM users WHERE id = ?').get(targetId) as
    | { id: number; name: string; email: string; role: string; active: number }
    | undefined
  if (!current) return res.status(404).json({ error: 'Employee not found' })

  const name = typeof req.body?.name === 'string' && req.body.name.trim() ? req.body.name.trim() : current.name
  const role = req.body?.role === 'admin' || req.body?.role === 'staff' ? req.body.role : current.role
  const active = req.body?.active === undefined ? current.active : (Number(req.body.active) ? 1 : 0)
  const password = typeof req.body?.password === 'string' ? req.body.password : ''

  if (targetId === actorId && (active === 0 || role !== 'admin')) {
    return res.status(400).json({ error: 'You cannot deactivate or demote your own administrator account' })
  }
  if (password && password.length < 8) {
    return res.status(400).json({ error: 'Password must be at least 8 characters' })
  }

  db.prepare('UPDATE users SET name = ?, role = ?, active = ? WHERE id = ?').run(name, role, active, targetId)
  if (password) {
    db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(bcrypt.hashSync(password, 10), targetId)
  }
  res.json(db.prepare('SELECT id,name,email,role,active,created_at FROM users WHERE id = ?').get(targetId))
})

app.get('/api/backup', requireAdmin, async (_req, res) => {
  const backupPath = path.join(os.tmpdir(), `hikkaduwa-optical-backup-${Date.now()}.sqlite`)
  try {
    await db.backup(backupPath)
    const filename = `hikkaduwa-optical-${new Date().toISOString().slice(0, 10)}.sqlite`
    res.download(backupPath, filename, () => {
      fs.rmSync(backupPath, { force: true })
    })
  } catch (error) {
    fs.rmSync(backupPath, { force: true })
    throw error
  }
})

app.use('/api', (_req, res) => {
  res.status(404).json({ error: 'API endpoint not found' })
})

const distDir = path.join(process.cwd(), 'dist')
const distIndex = path.join(distDir, 'index.html')
if (fs.existsSync(distIndex)) {
  app.use(express.static(distDir))
  app.get('/{*splat}', (_req, res) => {
    res.sendFile(distIndex)
  })
}

app.use((err: any, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  console.error('Unhandled API error', err)
  res.status(err?.status || 500).json({ error: 'Internal server error' })
})

export function resetLoginAttempts() {
  loginAttempts.clear()
}

export { app, db }

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  app.listen(port, () => console.log(`Hikkaduwa Optical API listening on http://localhost:${port}`))
}
