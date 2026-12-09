import express from 'express'
import cors from 'cors'
import Database from 'better-sqlite3'
import bcrypt from 'bcryptjs'
import jwt from 'jsonwebtoken'
import path from 'node:path'
import fs from 'node:fs'

const app = express()
const port = Number(process.env.PORT || 4000)
const jwtSecret = process.env.JWT_SECRET || 'development-only-change-before-production'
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
  CREATE TABLE IF NOT EXISTS products (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, sku TEXT UNIQUE, category TEXT, brand TEXT, selling_price REAL NOT NULL DEFAULT 0, cost_price REAL NOT NULL DEFAULT 0, stock INTEGER NOT NULL DEFAULT 0, reorder_level INTEGER NOT NULL DEFAULT 5, status TEXT DEFAULT 'active', created_at TEXT DEFAULT CURRENT_TIMESTAMP);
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

const admin = db.prepare('SELECT id FROM users WHERE email = ?').get('admin@hikkaduwaoptical.lk')
if (!admin) {
  db.prepare('INSERT INTO users (name,email,password_hash,role) VALUES (?,?,?,?)').run(
    'Administrator',
    'admin@hikkaduwaoptical.lk',
    bcrypt.hashSync('Admin@123', 10),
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
    const cols = keys.join(', ')
    const placeholders = keys.map(() => '?').join(', ')
    const result = db.prepare(`INSERT INTO ${table} (${cols}) VALUES (${placeholders})`).run(...keys.map((key) => req.body[key]))
    res.status(201).json(db.prepare(`SELECT * FROM ${table} WHERE id = ?`).get(result.lastInsertRowid))
  })
  app.put(`/api/${table}/:id`, (req, res) => {
    const keys = allowed.filter((key) => req.body[key] !== undefined)
    if (!keys.length) return res.status(400).json({ error: 'No valid fields supplied' })
    db.prepare(`UPDATE ${table} SET ${keys.map((key) => `${key} = ?`).join(', ')} WHERE id = ?`).run(...keys.map((key) => req.body[key]), req.params.id)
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
tableRouter('products', ['name','sku','category','brand','selling_price','cost_price','stock','reorder_level','status'], ['name','sku','brand','category'])
tableRouter('prescriptions', ['customer_id','right_sphere','right_cylinder','right_axis','right_add','left_sphere','left_cylinder','left_axis','left_add','pd','notes'])
tableRouter('orders', ['customer_id','status','item_description','total','paid','due_date','notes'])
tableRouter('appointments', ['customer_id','type','appointment_date','appointment_time','status','notes'])
tableRouter('suppliers', ['name','contact_name','phone','email','address','notes'], ['name','contact_name','phone'])
tableRouter('purchases', ['supplier_id','reference','status','total','purchase_date','notes'])
tableRouter('notifications', ['title','message','category','read'])

app.get('/api/dashboard', (_req, res) => {
  const scalar = (sql: string) => (db.prepare(sql).get() as any).value
  const today = new Date().toISOString().slice(0, 10)
  res.json({
    customers: scalar('SELECT COUNT(*) value FROM customers'),
    products: scalar('SELECT COUNT(*) value FROM products'),
    orders: scalar("SELECT COUNT(*) value FROM orders WHERE status != 'Completed'"),
    appointments: scalar(`SELECT COUNT(*) value FROM appointments WHERE appointment_date = '${today}'`),
    lowStock: db.prepare('SELECT * FROM products WHERE stock <= reorder_level ORDER BY stock ASC LIMIT 8').all(),
    salesToday: scalar("SELECT COALESCE(SUM(total),0) value FROM invoices WHERE substr(created_at,1,10) = '" + today + "'"),
    outstanding: scalar("SELECT COALESCE(SUM(total-paid),0) value FROM orders"),
  })
})

app.post('/api/invoices', (req, res) => {
  const { customer_id, items = [], discount = 0, tax = 0, paid = 0, payment_method = 'Cash' } = req.body
  const subtotal = items.reduce((sum: number, item: any) => sum + Number(item.quantity) * Number(item.unit_price), 0)
  const total = subtotal - Number(discount) + Number(tax)
  const invoiceNumber = `INV-${Date.now().toString().slice(-8)}`
  const transaction = db.transaction(() => {
    const result = db.prepare('INSERT INTO invoices (invoice_number,customer_id,subtotal,discount,tax,total,paid,payment_method,status) VALUES (?,?,?,?,?,?,?,?,?)')
      .run(invoiceNumber, customer_id || null, subtotal, discount, tax, total, paid, payment_method, paid >= total ? 'Paid' : 'Partial')
    const invoiceId = Number(result.lastInsertRowid)
    for (const item of items) {
      db.prepare('INSERT INTO invoice_items (invoice_id,product_id,description,quantity,unit_price) VALUES (?,?,?,?,?)')
        .run(invoiceId, item.product_id || null, item.description, item.quantity, item.unit_price)
      if (item.product_id) db.prepare('UPDATE products SET stock = stock - ? WHERE id = ?').run(item.quantity, item.product_id)
    }
    return db.prepare('SELECT * FROM invoices WHERE id = ?').get(invoiceId)
  })
  res.status(201).json(transaction())
})
app.get('/api/invoices', (_req, res) => {
  res.json(db.prepare('SELECT i.*, c.name AS customer_name FROM invoices i LEFT JOIN customers c ON c.id=i.customer_id ORDER BY i.id DESC LIMIT 500').all())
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
