import { after, before, describe, it } from 'node:test'
import assert from 'node:assert/strict'
import type { AddressInfo } from 'node:net'
import type { Server } from 'node:http'

process.env.DB_PATH = ':memory:'
process.env.JWT_SECRET = 'test-jwt-secret-key'
process.env.INITIAL_ADMIN_EMAIL = 'admin@test.local'
process.env.INITIAL_ADMIN_PASSWORD = 'AdminTestPassword1!'

const { app, resetLoginAttempts } = await import('../server.ts')

let server: Server
let baseUrl = ''
let adminToken = ''
let staffToken = ''

async function request(path: string, options: RequestInit = {}, token?: string) {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' }
  if (token) headers.Authorization = `Bearer ${token}`
  if (options.headers) Object.assign(headers, options.headers)
  const res = await fetch(`${baseUrl}${path}`, { ...options, headers })
  const text = await res.text()
  const body = text ? JSON.parse(text) : null
  return { status: res.status, body }
}

before(async () => {
  await new Promise<void>((resolve) => {
    server = app.listen(0, '127.0.0.1', () => {
      const address = server.address() as AddressInfo
      baseUrl = `http://127.0.0.1:${address.port}`
      resolve()
    })
  })
})

after(async () => {
  await new Promise<void>((resolve, reject) => {
    server.close((err) => (err ? reject(err) : resolve()))
  })
})

describe('Hikkaduwa Optical POS API', () => {
  it('exposes public health endpoint and blocks unauthenticated API access', async () => {
    const health = await request('/api/health')
    assert.equal(health.status, 200)
    assert.equal(health.body.ok, true)

    const unauth = await request('/api/products')
    assert.equal(unauth.status, 401)
  })

  it('authenticates admin, creates staff user, and enforces RBAC', async () => {
    const login = await request('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email: 'admin@test.local', password: 'AdminTestPassword1!' }),
    })
    assert.equal(login.status, 200)
    assert.equal(login.body.user.role, 'admin')
    adminToken = login.body.token

    const createStaff = await request('/api/users', {
      method: 'POST',
      body: JSON.stringify({
        name: 'Cashier One',
        email: 'cashier@test.local',
        password: 'CashierPassword1!',
        role: 'staff',
      }),
    }, adminToken)
    assert.equal(createStaff.status, 201)
    assert.equal(createStaff.body.role, 'staff')

    const staffLogin = await request('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email: 'cashier@test.local', password: 'CashierPassword1!' }),
    })
    assert.equal(staffLogin.status, 200)
    staffToken = staffLogin.body.token

    // Staff cannot access admin-only endpoints
    const staffReports = await request('/api/reports?from=2026-01-01&to=2026-01-07', {}, staffToken)
    assert.equal(staffReports.status, 403)

    const staffUsers = await request('/api/users', {}, staffToken)
    assert.equal(staffUsers.status, 403)

    const staffCreateProduct = await request('/api/products', {
      method: 'POST',
      body: JSON.stringify({ name: 'Blocked Frame', selling_price: 5000, stock: 5, image_url: 'https://example.com/a.jpg' }),
    }, staffToken)
    assert.equal(staffCreateProduct.status, 403)
  })

  it('handles checkout, stock checks, partial payments, voids, and FK delete protection', async () => {
    const customer = await request('/api/customers', {
      method: 'POST',
      body: JSON.stringify({ name: 'Nimal Perera', phone: '0771234567' }),
    }, staffToken)
    assert.equal(customer.status, 201)

    const product = await request('/api/products', {
      method: 'POST',
      body: JSON.stringify({
        name: 'Ray-Ban Aviator',
        category: 'Frames',
        brand: 'Ray-Ban',
        selling_price: 15000,
        cost_price: 9000,
        stock: 3,
        reorder_level: 1,
        status: 'active',
        image_url: 'https://example.com/aviator.jpg',
      }),
    }, adminToken)
    assert.equal(product.status, 201)

    // Overselling stock returns 409
    const oversell = await request('/api/invoices', {
      method: 'POST',
      body: JSON.stringify({
        customer_id: customer.body.id,
        paid: 0,
        items: [{ product_id: product.body.id, quantity: 5 }],
      }),
    }, staffToken)
    assert.equal(oversell.status, 409)

    // Partial payment checkout decrements stock
    const invoice = await request('/api/invoices', {
      method: 'POST',
      body: JSON.stringify({
        customer_id: customer.body.id,
        discount: 1000,
        tax: 500,
        paid: 5000,
        payment_method: 'Card',
        notes: 'Frame pickup Friday',
        items: [{ product_id: product.body.id, quantity: 2 }],
      }),
    }, staffToken)
    assert.equal(invoice.status, 201)
    assert.match(invoice.body.invoice_number, /^\d{6}$/)
    assert.equal(invoice.body.total, 29500)
    assert.equal(invoice.body.status, 'Partial')
    assert.equal(invoice.body.payment_method, 'Card')
    assert.equal(invoice.body.notes, 'Frame pickup Friday')
    assert.equal(invoice.body.cashier_name, 'Cashier One')
    assert.equal(invoice.body.payments.length, 1)
    assert.equal(invoice.body.payments[0].amount, 5000)

    let products = await request('/api/products', {}, staffToken)
    assert.equal(products.body.find((p: any) => p.id === product.body.id).stock, 1)

    // Follow-up payment settles invoice and appends to payment ledger
    const followUp = await request(`/api/invoices/${invoice.body.id}/payments`, {
      method: 'POST',
      body: JSON.stringify({ amount: 24500, payment_method: 'Cash' }),
    }, staffToken)
    assert.equal(followUp.status, 200)
    assert.equal(followUp.body.status, 'Paid')
    assert.equal(followUp.body.paid, 29500)
    assert.equal(followUp.body.payments.length, 2)

    // Search & status filters find stored invoice
    const filtered = await request('/api/invoices?search=pickup&status=Paid', {}, staffToken)
    assert.equal(filtered.status, 200)
    assert.equal(filtered.body.length, 1)
    assert.equal(filtered.body[0].id, invoice.body.id)

    // Referenced product cannot be hard-deleted (returns 409 instead of 500)
    const delUsedProduct = await request(`/api/products/${product.body.id}`, { method: 'DELETE' }, adminToken)
    assert.equal(delUsedProduct.status, 409)

    // Staff cannot void; admin can void and stock is restored
    const staffVoid = await request(`/api/invoices/${invoice.body.id}/void`, { method: 'POST' }, staffToken)
    assert.equal(staffVoid.status, 403)

    const adminVoid = await request(`/api/invoices/${invoice.body.id}/void`, { method: 'POST' }, adminToken)
    assert.equal(adminVoid.status, 200)
    assert.equal(adminVoid.body.status, 'Void')

    products = await request('/api/products', {}, staffToken)
    assert.equal(products.body.find((p: any) => p.id === product.body.id).stock, 3)

    // Dashboard excludes voided invoice revenue
    const dashboard = await request('/api/dashboard', {}, adminToken)
    assert.equal(dashboard.status, 200)
    assert.equal(dashboard.body.salesToday, 0)

    // Staff cannot delete; admin can delete and invoice is removed (stock stays 3 since already voided)
    const staffDelete = await request(`/api/invoices/${invoice.body.id}`, { method: 'DELETE' }, staffToken)
    assert.equal(staffDelete.status, 403)

    const adminDelete = await request(`/api/invoices/${invoice.body.id}`, { method: 'DELETE' }, adminToken)
    assert.equal(adminDelete.status, 204)

    const missing = await request(`/api/invoices/${invoice.body.id}`, {}, adminToken)
    assert.equal(missing.status, 404)

    products = await request('/api/products', {}, staffToken)
    assert.equal(products.body.find((p: any) => p.id === product.body.id).stock, 3)

    const nextInvoice = await request('/api/invoices', {
      method: 'POST',
      body: JSON.stringify({
        paid: 100,
        items: [{ description: 'Custom lens service', quantity: 1, unit_price: 100 }],
      }),
    }, staffToken)
    assert.equal(nextInvoice.status, 201)
    assert.match(nextInvoice.body.invoice_number, /^\d{6}$/)
    assert.notEqual(nextInvoice.body.invoice_number, invoice.body.invoice_number)

    const staffEdit = await request(`/api/invoices/${nextInvoice.body.id}/number`, {
      method: 'PATCH',
      body: JSON.stringify({ invoice_number: '123456' }),
    }, staffToken)
    assert.equal(staffEdit.status, 403)

    const invalidEdit = await request(`/api/invoices/${nextInvoice.body.id}/number`, {
      method: 'PATCH',
      body: JSON.stringify({ invoice_number: '12345' }),
    }, adminToken)
    assert.equal(invalidEdit.status, 400)

    const edited = await request(`/api/invoices/${nextInvoice.body.id}/number`, {
      method: 'PATCH',
      body: JSON.stringify({ invoice_number: '123456' }),
    }, adminToken)
    assert.equal(edited.status, 200)
    assert.equal(edited.body.invoice_number, '123456')

    const generatedAfterEdit = await request('/api/invoices', {
      method: 'POST',
      body: JSON.stringify({
        paid: 100,
        items: [{ description: 'Second custom lens service', quantity: 1, unit_price: 100 }],
      }),
    }, staffToken)
    assert.equal(generatedAfterEdit.status, 201)
    assert.equal(generatedAfterEdit.body.invoice_number, '123457')

    const duplicateEdit = await request(`/api/invoices/${nextInvoice.body.id}/number`, {
      method: 'PATCH',
      body: JSON.stringify({ invoice_number: generatedAfterEdit.body.invoice_number }),
    }, adminToken)
    assert.equal(duplicateEdit.status, 409)
  })

  it('rate-limits repeated failed login attempts', async () => {
    resetLoginAttempts()
    for (let i = 0; i < 10; i++) {
      const res = await request('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email: 'admin@test.local', password: 'wrong-password' }),
      })
      assert.equal(res.status, 401)
    }
    const blocked = await request('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email: 'admin@test.local', password: 'AdminTestPassword1!' }),
    })
    assert.equal(blocked.status, 429)
    resetLoginAttempts()
  })
})
