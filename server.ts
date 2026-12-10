import express from 'express'
import cors from 'cors'
import Database from 'better-sqlite3'
import bcrypt from 'bcryptjs'
import jwt from 'jsonwebtoken'
import path from 'node:path'
import fs from 'node:fs'
import { randomUUID } from 'node:crypto'

const envFile = path.join(process.cwd(), '.env')
if (fs.existsSync(envFile)) process.loadEnvFile(envFile)

const app = express()
const port = Number(process.env.PORT || 4000)
const jwtSecret = process.env.JWT_SECRET || 'development-only-change-before-production'
if (process.env.NODE_ENV === 'production' && !process.env.JWT_SECRET) {
  throw new Error('JWT_SECRET must be set in production')
}
app.use(cors())
app.use(express.json({ limit: '5mb' }))

const dataDir = path.join(process.cwd(), 'data')
fs.mkdirSync(dataDir, { recursive: true })
const db = new Database(path.join(dataDir, 'hikkaduwa-optical.sqlite'))
db.pragma('journal_mode = WAL')
db.pragma('foreign_keys = ON')

db.exec(`
  CREATE TABLE IF NOT EXISTS users (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, email TEXT UNIQUE NOT NULL, password_hash TEXT NOT NULL, role TEXT NOT NULL DEFAULT 'staff', active INTEGER NOT NULL DEFAULT 1, created_at TEXT DEFAULT CURRENT_TIMESTAMP);
  CREATE TABLE IF NOT EXISTS customers (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, phone TEXT, email TEXT, address TEXT, date_of_birth TEXT, notes TEXT, created_at TEXT DEFAULT CURRENT_TIMESTAMP);
  CREATE TABLE IF NOT EXISTS products (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, sku TEXT UNIQUE, category TEXT, brand TEXT, selling_price REAL NOT NULL DEFAULT 0, cost_price REAL NOT NULL DEFAULT 0, stock INTEGER NOT NULL DEFAULT 0, reorder_level INTEGER NOT NULL DEFAULT 5, status TEXT DEFAULT 'active', image_url TEXT, created_at TEXT DEFAULT CURRENT_TIMESTAMP);
  CREATE TABLE IF NOT EXISTS prescriptions (id INTEGER PRIMARY KEY AUTOINCREMENT, customer_id INTEGER, right_sphere TEXT, right_cylinder TEXT, right_axis TEXT, right_add TEXT, left_sphere TEXT, left_cylinder TEXT, left_axis TEXT, left_add TEXT, pd TEXT, notes TEXT, created_at TEXT DEFAULT CURRENT_TIMESTAMP, FOREIGN KEY(customer_id) REFERENCES customers(id));
  CREATE TABLE IF NOT EXISTS orders (id INTEGER PRIMARY KEY AUTOINCREMENT, customer_id INTEGER, status TEXT DEFAULT 'Pending', item_description TEXT, total REAL NOT NULL DEFAULT 0, paid REAL NOT NULL DEFAULT 0, due_date TEXT, notes TEXT, created_at TEXT DEFAULT CURRENT_TIMESTAMP, FOREIGN KEY(customer_id) REFERENCES customers(id));
  CREATE TABLE IF NOT EXISTS appointments (id INTEGER PRIMARY KEY AUTOINCREMENT, customer_id INTEGER, type TEXT, appointment_date TEXT, appointment_time TEXT, status TEXT DEFAULT 'Scheduled', notes TEXT, created_at TEXT DEFAULT CURRENT_TIMESTAMP, FOREIGN KEY(customer_id) REFERENCES customers(id));
  CREATE TABLE IF NOT EXISTS suppliers (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, contact_name TEXT, phone TEXT, email TEXT, address TEXT, notes TEXT, created_at TEXT DEFAULT CURRENT_TIMESTAMP);
  CREATE TABLE IF NOT EXISTS purchases (id INTEGER PRIMARY KEY AUTOINCREMENT, supplier_id INTEGER, reference TEXT, status TEXT DEFAULT 'Ordered', total REAL NOT NULL DEFAULT 0, purchase_date TEXT, notes TEXT, created_at TEXT DEFAULT CURRENT_TIMESTAMP, FOREIGN KEY(supplier_id) REFERENCES suppliers(id));
  CREATE TABLE IF NOT EXISTS invoices (id INTEGER PRIMARY KEY AUTOINCREMENT, invoice_number TEXT UNIQUE NOT NULL, customer_id INTEGER, subtotal REAL NOT NULL DEFAULT 0, discount REAL NOT NULL DEFAULT 0, tax REAL NOT NULL DEFAULT 0, total REAL NOT NULL DEFAULT 0, paid REAL NOT NULL DEFAULT 0, payment_method TEXT, status TEXT DEFAULT 'Paid', created_at TEXT DEFAULT CURRENT_TIMESTAMP, FOREIGN KEY(customer_id) REFERENCES customers(id));
  CREATE TABLE IF NOT EXISTS invoice_items (id INTEGER PRIMARY KEY AUTOINCREMENT, invoice_id INTEGER NOT NULL, product_id INTEGER, description TEXT NOT NULL, quantity INTEGER NOT NULL DEFAULT 1, unit_price REAL NOT NULL DEFAULT 0, FOREIGN KEY(invoice_id) REFERENCES invoices(id) ON DELETE CASCADE, FOREIGN KEY(product_id) REFERENCES products(id));
  CREATE TABLE IF NOT EXISTS notifications (id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL, message TEXT, category TEXT DEFAULT 'General', read INTEGER NOT NULL DEFAULT 0, created_at TEXT DEFAULT CURRENT_TIMESTAMP);
  CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
`)

const productColumns = db.pragma('table_info(products)') as { name: string }[]
if (!productColumns.some((column) => column.name === 'image_url')) {
  db.exec('ALTER TABLE products ADD COLUMN image_url TEXT')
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

function auth(req: express.Request, res: express.Response, next: express.NextFunction) {
  const token = req.headers.authorization?.replace(/^Bearer /, '')
  if (!token) return res.status(401).json({ error: 'Authentication required' })
  try {
    ;(req as express.Request & { user: jwt.JwtPayload }).user = jwt.verify(token, jwtSecret) as jwt.JwtPayload
    next()
  } catch {
    res.status(401).json({ error: 'Invalid or expired session' })
  }
}

app.post('/api/auth/login', (req, res) => {
  const { email, password } = req.body
  const user = db.prepare('SELECT * FROM users WHERE email = ? AND active = 1').get(email) as any
  if (!user || !bcrypt.compareSync(password, user.password_hash)) return res.status(401).json({ error: 'Invalid email or password' })
  const token = jwt.sign({ id: user.id, name: user.name, email: user.email, role: user.role }, jwtSecret, { expiresIn: '12h' })
  res.json({ token, user: { id: user.id, name: user.name, email: user.email, role: user.role } })
})

app.use('/api', auth)

function tableRouter(table: string, allowed: string[], searchFields: string[] = []) {
  app.get(`/api/${table}`, (req, res) => {
    const search = String(req.query.search || '').trim()
    if (search && searchFields.length) {
      const clause = searchFields.map((field) => `${field} LIKE ?`).join(' OR ')
      const rows = db.prepare(`SELECT * FROM ${table} WHERE ${clause} ORDER BY id DESC LIMIT 500`).all(...searchFields.map(() => `%${search}%`))
      return res.json(rows)
    }
    res.json(db.prepare(`SELECT * FROM ${table} ORDER BY id DESC LIMIT 500`).all())
  })
  app.post(`/api/${table}`, (req, res) => {
    const keys = allowed.filter((key) => req.body[key] !== undefined)
    if (!keys.length) return res.status(400).json({ error: 'No valid fields supplied' })
    if (table === 'products' && !String(req.body.image_url || '').trim()) {
      return res.status(400).json({ error: 'A product image is required' })
    }
    const cols = keys.join(', ')
    const placeholders = keys.map(() => '?').join(', ')
    const values = keys.map((key) => ['customer_id', 'supplier_id'].includes(key) && req.body[key] === '' ? null : req.body[key])
    const result = db.prepare(`INSERT INTO ${table} (${cols}) VALUES (${placeholders})`).run(...values)
    res.status(201).json(db.prepare(`SELECT * FROM ${table} WHERE id = ?`).get(result.lastInsertRowid))
  })
  app.put(`/api/${table}/:id`, (req, res) => {
    const keys = allowed.filter((key) => req.body[key] !== undefined)
    if (!keys.length) return res.status(400).json({ error: 'No valid fields supplied' })
    if (table === 'products') {
      const current = db.prepare('SELECT image_url FROM products WHERE id = ?').get(req.params.id) as { image_url: string | null } | undefined
      if (!current) return res.status(404).json({ error: 'Record not found' })
      const imageUrl = req.body.image_url === undefined ? current.image_url : req.body.image_url
      if (typeof imageUrl !== 'string' || !imageUrl.trim()) {
        return res.status(400).json({ error: 'A product image is required' })
      }
    }
    const values = keys.map((key) => ['customer_id', 'supplier_id'].includes(key) && req.body[key] === '' ? null : req.body[key])
    db.prepare(`UPDATE ${table} SET ${keys.map((key) => `${key} = ?`).join(', ')} WHERE id = ?`).run(...values, req.params.id)
    const row = db.prepare(`SELECT * FROM ${table} WHERE id = ?`).get(req.params.id)
    if (!row) return res.status(404).json({ error: 'Record not found' })
    res.json(row)
  })
  app.delete(`/api/${table}/:id`, (req, res) => {
    const result = db.prepare(`DELETE FROM ${table} WHERE id = ?`).run(req.params.id)
    if (!result.changes) return res.status(404).json({ error: 'Record not found' })
    res.status(204).send()
  })
}

tableRouter('customers', ['name','phone','email','address','date_of_birth','notes'], ['name','phone','email'])
tableRouter('products', ['name','sku','category','brand','selling_price','cost_price','stock','reorder_level','status','image_url'], ['name','sku','brand','category'])
tableRouter('prescriptions', ['customer_id','right_sphere','right_cylinder','right_axis','right_add','left_sphere','left_cylinder','left_axis','left_add','pd','notes'])
tableRouter('orders', ['customer_id','status','item_description','total','paid','due_date','notes'])
tableRouter('appointments', ['customer_id','type','appointment_date','appointment_time','status','notes'])
tableRouter('suppliers', ['name','contact_name','phone','email','address','notes'], ['name','contact_name','phone'])
tableRouter('purchases', ['supplier_id','reference','status','total','purchase_date','notes'])
tableRouter('notifications', ['title','message','category','read'])

app.get('/api/prescriptions/:id', (req, res) => {
  const prescription = db.prepare(`
    SELECT p.*, c.name AS customer_name, c.phone AS customer_phone
    FROM prescriptions p
    LEFT JOIN customers c ON c.id = p.customer_id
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
    lowStock: db.prepare('SELECT * FROM products WHERE stock <= reorder_level ORDER BY stock ASC LIMIT 8').all(),
    salesToday: db.prepare("SELECT COALESCE(SUM(total),0) value FROM invoices WHERE substr(created_at,1,10) = ?").get(today).value,
    outstanding: scalar(`
      SELECT
        COALESCE((SELECT SUM(CASE WHEN total > paid THEN total - paid ELSE 0 END)
          FROM orders WHERE status NOT IN ('Completed', 'Cancelled')), 0)
        + COALESCE((SELECT SUM(CASE WHEN total > paid THEN total - paid ELSE 0 END)
          FROM invoices), 0) value
    `),
  })
})

app.post('/api/dashboard/reset-financials', (req, res) => {
  const user = (req as express.Request & { user: jwt.JwtPayload }).user
  if (user.role !== 'admin') return res.status(403).json({ error: 'Administrator access required' })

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

app.post('/api/product-images', express.raw({ type: [...productImageTypes.keys()], limit: '5mb' }), async (req, res) => {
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
  let storageResponse: Response
  try {
    storageResponse = await fetch(`${supabaseUrl}/storage/v1/object/${objectPath}`, {
      method: 'POST',
      headers: {
        apikey: storageKey,
        ...(storageKey.startsWith('eyJ') ? { Authorization: `Bearer ${storageKey}` } : {}),
        'Content-Type': contentType,
      },
      body: req.body,
    })
  } catch (error) {
    console.error('Unable to reach Supabase Storage', error)
    return res.status(502).json({ error: 'Unable to reach Supabase Storage' })
  }

  if (!storageResponse.ok) {
    const details = await storageResponse.text()
    console.error('Supabase Storage rejected product image upload', storageResponse.status, details)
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
    SELECT i.*, c.name AS customer_name
    FROM invoices i
    LEFT JOIN customers c ON c.id = i.customer_id
    WHERE i.id = ?
  `).get(invoiceId) as any
  if (!invoice) return undefined
  invoice.items = db.prepare(`
    SELECT description, quantity, unit_price, quantity * unit_price AS line_total
    FROM invoice_items
    WHERE invoice_id = ?
    ORDER BY id
  `).all(invoiceId)
  return invoice
}

app.post('/api/invoices', (req, res) => {
  const body = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {}
  const { customer_id, items = [], discount = 0, tax = 0, paid = 0, payment_method = 'Cash' } = body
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

      const invoiceNumber = `INV-${randomUUID().toUpperCase()}`
      const status = paidAmount >= total ? 'Paid' : paidAmount > 0 ? 'Partial' : 'Unpaid'
      const result = db.prepare('INSERT INTO invoices (invoice_number,customer_id,subtotal,discount,tax,total,paid,payment_method,status) VALUES (?,?,?,?,?,?,?,?,?)')
        .run(invoiceNumber, customerId, subtotal, discountAmount, taxAmount, total, paidAmount, String(payment_method || 'Cash'), status)
      const invoiceId = Number(result.lastInsertRowid)
      for (const item of resolvedItems) {
        db.prepare('INSERT INTO invoice_items (invoice_id,product_id,description,quantity,unit_price) VALUES (?,?,?,?,?)')
          .run(invoiceId, item.productId, item.description, item.quantity, item.unitPrice)
      }
      return invoiceId
    })
    res.status(201).json(getInvoice(transaction()))
  } catch (error) {
    if (error instanceof ApiError) return res.status(error.status).json({ error: error.message })
    throw error
  }
})
app.get('/api/invoices', (_req, res) => {
  res.json(db.prepare('SELECT i.*, c.name AS customer_name FROM invoices i LEFT JOIN customers c ON c.id=i.customer_id ORDER BY i.id DESC LIMIT 500').all())
})
app.get('/api/invoices/:id', (req, res) => {
  const invoice = getInvoice(Number(req.params.id))
  if (!invoice) return res.status(404).json({ error: 'Invoice not found' })
  res.json(invoice)
})

app.get('/api/settings', (_req, res) => {
  res.json(Object.fromEntries(db.prepare('SELECT key,value FROM settings').all().map((row: any) => [row.key, row.value])))
})
app.put('/api/settings', (req, res) => {
  const transaction = db.transaction(() => {
    for (const [key, value] of Object.entries(req.body)) {
      db.prepare('INSERT INTO settings (key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run(key, String(value))
    }
  })
  transaction()
  res.json(req.body)
})
app.get('/api/users', (_req, res) => res.json(db.prepare('SELECT id,name,email,role,active,created_at FROM users ORDER BY id').all()))

app.listen(port, () => console.log(`Hikkaduwa Optical API listening on http://localhost:${port}`))
