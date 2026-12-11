import { useEffect, useRef, useState } from 'react'
import type { FormEvent, ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { LayoutDashboard, ShoppingCart, Package, Users, Eye, ClipboardList, CalendarDays, WalletCards, Truck, BarChart3, ShieldCheck, Bell, Settings, Search, Plus, Moon, Sun, LogOut, Menu, X, TrendingUp, AlertTriangle, Printer, RotateCcw, FileDown, Trash2, Download, CreditCard } from 'lucide-react'
import './App.css'

type Data = Record<string, any>
const nav = [
  ['Dashboard', LayoutDashboard], ['POS & Invoices', ShoppingCart], ['Products', Package],
  ['Customers', Users], ['Eye Care', Eye], ['Prescriptions', ClipboardList],
  ['Orders', ClipboardList], ['Appointments', CalendarDays], ['Finance', WalletCards],
  ['Suppliers', Truck], ['Reports', BarChart3], ['Employees', ShieldCheck],
  ['Notifications', Bell], ['Settings', Settings],
] as const

const configs: Record<string,{title:string;endpoint:string;fields:{key:string;label:string;type?:string;options?:string[]}[]}> = {
  Products:{title:'Product & Inventory',endpoint:'products',fields:[
    {key:'name',label:'Product name'},{key:'sku',label:'SKU'},{key:'category',label:'Category'},
    {key:'brand',label:'Brand'},{key:'selling_price',label:'Selling price',type:'number'},
    {key:'cost_price',label:'Cost price',type:'number'},{key:'stock',label:'Stock',type:'number'},
    {key:'reorder_level',label:'Reorder level',type:'number'},
    {key:'status',label:'Status',options:['active','inactive']}]},
  Customers:{title:'Customers',endpoint:'customers',fields:[
    {key:'name',label:'Full name'},{key:'phone',label:'Phone'},{key:'email',label:'Email',type:'email'},
    {key:'address',label:'Address'},{key:'date_of_birth',label:'Date of birth',type:'date'},{key:'notes',label:'Notes'}]},
  Prescriptions:{title:'Prescriptions',endpoint:'prescriptions',fields:[
    {key:'customer_id',label:'Customer ID',type:'number'},{key:'right_sphere',label:'Right sphere'},
    {key:'right_cylinder',label:'Right cylinder'},{key:'right_axis',label:'Right axis'},
    {key:'right_add',label:'Right add'},{key:'left_sphere',label:'Left sphere'},
    {key:'left_cylinder',label:'Left cylinder'},{key:'left_axis',label:'Left axis'},
    {key:'left_add',label:'Left add'},{key:'pd',label:'Pupillary distance'},{key:'notes',label:'Notes'}]},
  Orders:{title:'Optical Orders',endpoint:'orders',fields:[
    {key:'customer_id',label:'Customer ID',type:'number'},{key:'item_description',label:'Item description'},
    {key:'total',label:'Total',type:'number'},{key:'paid',label:'Paid',type:'number'},
    {key:'due_date',label:'Due date',type:'date'},
    {key:'status',label:'Status',options:['Pending','In Progress','Ready','Completed','Cancelled']},{key:'notes',label:'Notes'}]},
  Appointments:{title:'Appointments',endpoint:'appointments',fields:[
    {key:'customer_id',label:'Customer ID',type:'number'},
    {key:'type',label:'Type',options:['Eye Examination','Contact Lens','Follow-up','Frame Selection']},
    {key:'appointment_date',label:'Date',type:'date'},{key:'appointment_time',label:'Time',type:'time'},
    {key:'status',label:'Status',options:['Scheduled','Confirmed','Completed','Cancelled']},{key:'notes',label:'Notes'}]},
  Suppliers:{title:'Suppliers',endpoint:'suppliers',fields:[
    {key:'name',label:'Supplier name'},{key:'contact_name',label:'Contact person'},
    {key:'phone',label:'Phone'},{key:'email',label:'Email',type:'email'},
    {key:'address',label:'Address'},{key:'notes',label:'Notes'}]},
  Notifications:{title:'Notifications',endpoint:'notifications',fields:[
    {key:'title',label:'Title'},{key:'message',label:'Message'},
    {key:'category',label:'Category',options:['General','Reminder','Inventory','Payment']}]},
}

type AppSettings={businessName:string;currency:string}
const defaultSettings:AppSettings={businessName:'Hikkaduwa Optical',currency:'LKR'}

function formatMoney(value:number,currency='LKR') {
  return `${currency || 'LKR'} ${Number(value||0).toLocaleString('en-LK',{minimumFractionDigits:2,maximumFractionDigits:2})}`
}

async function api(path:string,options?:RequestInit) {
  const token=localStorage.getItem('optical-token')
  const headers:Record<string,string>={'Content-Type':'application/json',...(token?{Authorization:`Bearer ${token}`}:{})}
  if(options?.headers)Object.assign(headers,options.headers)
  const res=await fetch(path,{...options,headers})
  if(res.status===401 && path!=='/api/auth/login' && path!=='/api/auth/change-password'){
    localStorage.removeItem('optical-token')
    localStorage.removeItem('optical-user')
    window.dispatchEvent(new Event('optical-unauthorized'))
  }
  if(!res.ok) throw new Error((await res.json().catch(()=>({}))).error || 'Request failed')
  return res.status===204?null:res.json()
}

function printDate(value:string) {
  const parsed=new Date(value.includes('T')?value:`${value.replace(' ','T')}Z`)
  return Number.isNaN(parsed.getTime())?value:parsed.toLocaleString()
}

function localDate(date:Date) {
  return `${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,'0')}-${String(date.getDate()).padStart(2,'0')}`
}

const reportToday=localDate(new Date())
const reportStartDate=new Date(`${reportToday}T00:00:00`)
reportStartDate.setDate(reportStartDate.getDate()-29)
const reportDefaultFrom=localDate(reportStartDate)

function PrintDialog({type,data,settings,onClose}:{type:'invoice'|'prescription';data:Data;settings:AppSettings;onClose:()=>void}) {
  const money=(value:number)=>formatMoney(value,settings.currency)
  const businessName=settings.businessName||'Hikkaduwa Optical'
  return createPortal(<div className="print-modal-backdrop">
    <div className={type==='invoice'?'print-modal print-modal--4in':'print-modal'}>
      <div className="print-actions">
        <button className="primary" onClick={()=>window.print()}><Printer size={17}/>Print {type}</button>
        <button className="secondary" onClick={onClose}><X size={17}/>Close</button>
      </div>
      <article className={type==='invoice'?'print-sheet print-sheet--4in':'print-sheet'}>
        <header className="print-brand">
          <img src="/print-optical-logo.png" alt={businessName}/>
          <div className="print-contact">
            <p>Hikkaduwa Optical, Baddegama Road, Hikkaduwa, Sri Lanka.</p>
            <p>hikkaduwaoptical@gmail.com</p>
            <p>Contact Us: +94 77 714 3032 · +94 76 620 5611 · +94 71 893 7030</p>
          </div>
        </header>
        {type==='invoice'?<>
          <h2>Invoice</h2>
          <div className="print-meta">
            <p><strong>Invoice:</strong> {data.invoice_number}</p>
            <p><strong>Date:</strong> {printDate(data.created_at)}</p>
            <p><strong>Customer:</strong> {data.customer_name||'Walk-in customer'}</p>
            <p><strong>Method:</strong> {data.payment_method||'Cash'}</p>
            <p><strong>Optician:</strong> Dhanushika Senarathna</p>
          </div>
          <table className="print-table"><thead><tr><th>Item</th><th>Qty</th><th>Price</th><th>Total</th></tr></thead>
            <tbody>{data.items?.map((item:Data,index:number)=><tr key={`${item.description}-${index}`}><td>{item.description}</td><td>{item.quantity}</td><td>{money(item.unit_price)}</td><td>{money(item.line_total)}</td></tr>)}</tbody>
          </table>
          <div className="print-totals">
            <p><span>Subtotal</span><strong>{money(data.subtotal)}</strong></p>
            {Number(data.discount)>0&&<p><span>Discount</span><strong>−{money(data.discount)}</strong></p>}
            {Number(data.tax)>0&&<p><span>Tax</span><strong>{money(data.tax)}</strong></p>}
            <p className="print-grand-total"><span>Total</span><strong>{money(data.total)}</strong></p>
            <p><span>Paid</span><strong>{money(data.paid)}</strong></p>
            <p><span>Balance due</span><strong>{money(Math.max(0,Number(data.total)-Number(data.paid)))}</strong></p>
          </div>
          <p className="print-status">Payment status: {data.status}</p>
          {data.notes&&<p className="print-notes"><strong>Notes:</strong> {data.notes}</p>}
          {Array.isArray(data.payments)&&data.payments.length>0&&<div className="print-payments">
            <strong>Payment history</strong>
            {data.payments.map((p:Data)=><p key={p.id}><span>{printDate(p.created_at)} · {p.payment_method}{p.received_by_name?` (${p.received_by_name})`:''}</span><strong>{money(p.amount)}</strong></p>)}
          </div>}
        </>:<>
          <h2>Prescription</h2>
          <div className="print-meta">
            <p><strong>Prescription ref:</strong> RX-{data.id}</p>
            <p><strong>Patient:</strong> {data.customer_name||'Patient not linked'}</p>
            {data.customer_phone&&<p><strong>Phone:</strong> {data.customer_phone}</p>}
            <p><strong>Date:</strong> {printDate(data.created_at)}</p>
            {data.created_by_name&&<p><strong>Recorded by:</strong> {data.created_by_name}</p>}
          </div>
          <table className="print-table prescription-table"><thead><tr><th>Eye</th><th>SPH</th><th>CYL</th><th>Axis</th><th>ADD</th></tr></thead>
            <tbody>
              <tr><th>Right (OD)</th><td>{data.right_sphere||'—'}</td><td>{data.right_cylinder||'—'}</td><td>{data.right_axis||'—'}</td><td>{data.right_add||'—'}</td></tr>
              <tr><th>Left (OS)</th><td>{data.left_sphere||'—'}</td><td>{data.left_cylinder||'—'}</td><td>{data.left_axis||'—'}</td><td>{data.left_add||'—'}</td></tr>
            </tbody>
          </table>
          <p className="print-pd"><strong>Pupillary distance (PD):</strong> {data.pd||'—'}</p>
          {data.notes&&<p className="print-notes"><strong>Notes:</strong> {data.notes}</p>}
          <div className="print-signature">Optometrist / authorized signature</div>
        </>}
        <footer className="print-footer">Thank you for choosing {businessName}.</footer>
      </article>
    </div>
  </div>,document.body)
}

function Login({onLogin}:{onLogin:(u:Data)=>void}) {
  const [error,setError]=useState('')
  async function submit(e:FormEvent<HTMLFormElement>) {
    e.preventDefault();setError('')
    const data=new FormData(e.currentTarget)
    try {
      const result=await api('/api/auth/login',{method:'POST',body:JSON.stringify({email:data.get('email'),password:data.get('password')})})
      localStorage.setItem('optical-token',result.token);onLogin(result.user)
    } catch(e:any){setError(e.message)}
  }
  return <div className="login-page"><form className="login-card" onSubmit={submit}>
    <img className="login-logo" src="/hikkaduwa-optical-logo.png" alt="Hikkaduwa Optical"/><h1>Hikkaduwa Optical</h1><p>Management Workspace</p>
    {error&&<div className="alert">{error}</div>}
    <label>Email address<input name="email" type="email" required/></label>
    <label>Password<input name="password" type="password" required/></label>
    <button className="primary">Sign in</button>
  </form></div>
}

function Dashboard({navigate,settings}:{navigate:(p:string)=>void;settings:AppSettings}) {
  const [data,setData]=useState<Data|null>(null)
  const [error,setError]=useState('')
  useEffect(()=>{
    let active=true
    api('/api/dashboard')
      .then(result=>{if(active){setData(result);setError('')}})
      .catch(e=>{if(active)setError(e.message)})
    return ()=>{active=false}
  },[])
  const money=(n:number)=>formatMoney(n,settings.currency)
  if(error)return <div className="page"><div className="alert" role="alert">{error}</div></div>
  if(!data)return <div className="loading">Loading dashboard…</div>
  const cards=[
    ['Customers',data.customers,Users,'blue'],['Products',data.products,Package,'purple'],
    ['Open orders',data.orders,ClipboardList,'amber'],["Today's appointments",data.appointments,CalendarDays,'green'],
  ] as const
  return <div className="page"><div className="page-heading"><div><p className="eyebrow">Operations overview</p><h1>Good day</h1></div><button className="primary" onClick={()=>navigate('POS & Invoices')}><ShoppingCart size={17}/>New sale</button></div>
    <div className="metric-grid">{cards.map(([label,value,Icon,color])=>{const C=Icon;return <div className="metric-card" key={label}><div className={`metric-icon ${color}`}><C size={20}/></div><div><p>{label}</p><h2>{value}</h2></div></div>})}</div>
    <div className="insight-grid"><div className="panel"><div className="panel-head"><div><p className="eyebrow">Today</p><h3>Sales performance</h3></div><TrendingUp size={20}/></div><div className="big-number">{money(data.salesToday)}</div><p className="muted">Recorded sales today</p></div>
    <div className="panel"><div className="panel-head"><div><p className="eyebrow">Receivables</p><h3>Outstanding balance</h3></div><WalletCards size={20}/></div><div className="big-number">{money(data.outstanding)}</div><p className="muted">Open order balances</p></div></div>
    <div className="panel"><div className="panel-head"><div><p className="eyebrow">Inventory alert</p><h3>Low stock</h3></div><AlertTriangle size={20}/></div>
      {data.lowStock.length?<div className="stock-list">{data.lowStock.map((p:Data)=><div className="stock-row" key={p.id}><div><strong>{p.name}</strong><small>{p.sku||'No SKU'}</small></div><span className="badge danger">{p.stock} left</span></div>)}</div>:<div className="empty-inline">No products are currently below their reorder level.</div>}
    </div></div>
}

function Collection({name,isAdmin,settings}:{name:string;isAdmin:boolean;settings:AppSettings}) {
  const c=configs[name];const endpoint=c.endpoint
  const canWrite=isAdmin || !['Products','Suppliers'].includes(name)
  const [rows,setRows]=useState<Data[]>([]);const [customers,setCustomers]=useState<Data[]>([]);const [search,setSearch]=useState('');const [from,setFrom]=useState('');const [to,setTo]=useState('');const [open,setOpen]=useState(false);const [editing,setEditing]=useState<Data|null>(null);const [error,setError]=useState('')
  const hasCustomerField=c.fields.some(f=>f.key==='customer_id')
  const isPrescriptions=name==='Prescriptions'
  const [prescriptionToPrint,setPrescriptionToPrint]=useState<Data|null>(null)
  const [imageFile,setImageFile]=useState<File|null>(null);const [imageUrl,setImageUrl]=useState('');const [imagePreview,setImagePreview]=useState('')
  const imagePreviewRef=useRef('')
  function updateImagePreview(url:string){
    if(imagePreviewRef.current.startsWith('blob:'))URL.revokeObjectURL(imagePreviewRef.current)
    imagePreviewRef.current=url;setImagePreview(url)
  }
  useEffect(()=>()=>{if(imagePreviewRef.current.startsWith('blob:'))URL.revokeObjectURL(imagePreviewRef.current)},[])
  function openEditor(row:Data|null=null){
    setError('');setEditing(row);setImageFile(null);setImageUrl(row?.image_url||'');updateImagePreview(row?.image_url||'');setOpen(true)
  }
  function closeEditor(){setOpen(false);setImageFile(null);setImageUrl('');updateImagePreview('')}
  function buildQuery(q=search,start=from,end=to){
    const params=new URLSearchParams()
    if(q.trim())params.set('search',q.trim())
    if(isPrescriptions&&start)params.set('from',start)
    if(isPrescriptions&&end)params.set('to',end)
    const qs=params.toString()
    return `/api/${endpoint}${qs?`?${qs}`:''}`
  }
  useEffect(()=>{
    let active=true
    const params=new URLSearchParams()
    if(isPrescriptions&&search.trim())params.set('search',search.trim())
    if(isPrescriptions&&from)params.set('from',from)
    if(isPrescriptions&&to)params.set('to',to)
    const qs=params.toString()
    Promise.all([api(`/api/${endpoint}${qs?`?${qs}`:''}`),hasCustomerField?api('/api/customers'):Promise.resolve([])])
      .then(([result,customerRows])=>{if(active){setRows(result);setCustomers(customerRows);setError('')}})
      .catch(e=>{if(active)setError(e.message)})
    return ()=>{active=false}
  },[endpoint,hasCustomerField,isPrescriptions,search,from,to])
  async function load(q=search){
    try{setRows(await api(buildQuery(q)));setError('')}
    catch(e:any){setError(e.message)}
  }
  function exportPrescriptionsCsv(){
    if(!rows.length)return
    const cell=(value:unknown)=>`"${String(value??'').replaceAll('"','""')}"`
    const header=['Ref','Date','Patient','Phone','Recorded by','R SPH','R CYL','R Axis','R ADD','L SPH','L CYL','L Axis','L ADD','PD','Notes']
    const body=rows.map(r=>[
      `RX-${r.id}`,printDate(r.created_at),r.customer_name||'',r.customer_phone||'',r.created_by_name||'',
      r.right_sphere||'',r.right_cylinder||'',r.right_axis||'',r.right_add||'',
      r.left_sphere||'',r.left_cylinder||'',r.left_axis||'',r.left_add||'',r.pd||'',r.notes||'',
    ])
    const csv=[header,...body].map(line=>line.map(cell).join(',')).join('\r\n')
    const url=URL.createObjectURL(new Blob([`\uFEFF${csv}`],{type:'text/csv;charset=utf-8'}))
    const link=document.createElement('a');link.href=url;link.download=`prescriptions-${localDate(new Date())}.csv`;link.click();URL.revokeObjectURL(url)
  }
  async function submit(e:FormEvent<HTMLFormElement>){
    e.preventDefault();const fd=new FormData(e.currentTarget);const body:Data={}
    c.fields.forEach(f=>body[f.key]=fd.get(f.key)??'')
    if(name==='Products'){
      if(imageFile){
        try{
          const uploaded=await api('/api/product-images',{method:'POST',headers:{'Content-Type':imageFile.type},body:imageFile})
          body.image_url=uploaded.image_url
        }catch(e:any){setError(e.message);return}
      }else if(imageUrl){body.image_url=imageUrl}
      else{setError('Upload a product image before saving.');return}
    }
    try{
      await api(`/api/${endpoint}${editing?`/${editing.id}`:''}`,{method:editing?'PUT':'POST',body:JSON.stringify(body)})
      closeEditor();setEditing(null);await load(search)
    }catch(e:any){setError(e.message)}
  }
  async function remove(id:number){
    if(confirm('Delete this record?')){
      try{await api(`/api/${endpoint}/${id}`,{method:'DELETE'});await load(search)}
      catch(e:any){setError(e.message)}
    }
  }
  async function printPrescription(id:number){
    try{setPrescriptionToPrint(await api(`/api/prescriptions/${id}`));setError('')}
    catch(e:any){setError(e.message)}
  }
  return <div className="page"><div className="page-heading"><div><p className="eyebrow">{isPrescriptions?'Database archive':'Management'}</p><h1>{isPrescriptions?`Prescriptions (${rows.length})`:c.title}</h1></div><div style={{display:'flex',gap:8}}>{isPrescriptions&&<button className="secondary" onClick={exportPrescriptionsCsv} disabled={!rows.length}><FileDown size={17}/>Export CSV</button>}{canWrite&&<button className="primary" onClick={()=>openEditor()}><Plus size={17}/>Add new</button>}</div></div>
    {error&&<div className="alert" role="alert">{error}</div>}
    {isPrescriptions
      ?<section className="panel report-filters">
        <div className="search"><Search size={17}/><input value={search} onChange={e=>setSearch(e.target.value)} placeholder="Search patient, phone, RX #, PD, notes..."/></div>
        <div className="report-date-fields">
          <label>From<input type="date" value={from} max={to||undefined} onChange={e=>setFrom(e.target.value)}/></label>
          <label>To<input type="date" value={to} min={from||undefined} onChange={e=>setTo(e.target.value)}/></label>
        </div>
      </section>
      :<div className="toolbar"><div className="search"><Search size={17}/><input value={search} onChange={e=>setSearch(e.target.value)} onKeyDown={e=>e.key==='Enter'&&load(search)} placeholder={`Search ${c.title.toLowerCase()}...`}/></div></div>}
    <div className="panel table-panel"><table><thead><tr>{name==='Products'&&<th>Image</th>}{c.fields.slice(0,5).map(f=><th key={f.key}>{name==='Prescriptions'&&f.key==='customer_id'?'Patient':f.label}</th>)}<th></th></tr></thead><tbody>{rows.map(r=><tr key={r.id}>{name==='Products'&&<td>{r.image_url?<img className="product-thumb" src={r.image_url} alt={r.name} loading="lazy"/>:<div className="product-thumb placeholder" aria-label="Image required"><Package size={18}/></div>}</td>}{c.fields.slice(0,5).map(f=><td key={f.key}>{name==='Prescriptions'&&f.key==='customer_id'?r.customer_name||'Patient not linked':r[f.key]??'—'}</td>)}<td className="row-actions">{name==='Prescriptions'&&<button onClick={()=>printPrescription(r.id)}><Printer size={14}/> Print</button>}{canWrite&&<button onClick={()=>openEditor(r)}>Edit</button>}{isAdmin&&<button className="danger-link" onClick={()=>remove(r.id)}>Delete</button>}</td></tr>)}</tbody></table>{!rows.length&&<div className="empty-inline">No records found.</div>}</div>
    {open&&<div className="modal-backdrop" onMouseDown={closeEditor}><div className="modal" onMouseDown={e=>e.stopPropagation()}><div className="modal-head"><h2>{editing?'Edit':'Add'} {c.title}</h2><button className="icon-button" onClick={closeEditor}><X size={18}/></button></div>{error&&<div className="alert" role="alert">{error}</div>}<form id="collection-form" onSubmit={submit} className="form-grid">{c.fields.map(f=>f.key==='customer_id'?<label key={f.key}>{name==='Prescriptions'?'Patient':'Customer'}<select name={f.key} required={name==='Prescriptions'} defaultValue={editing?.[f.key]??''}><option value="" disabled={name==='Prescriptions'}>{name==='Prescriptions'?'Select a patient':'— No customer / Walk-in —'}</option>{customers.map(cust=><option key={cust.id} value={cust.id}>{cust.name}{cust.phone?` (${cust.phone})`:''}</option>)}</select></label>:f.options?<label key={f.key}>{f.label}<select name={f.key} defaultValue={editing?.[f.key]||f.options[0]}>{f.options.map(o=><option key={o}>{o}</option>)}</select></label>:<label key={f.key}>{f.label}{name==='Products'&&f.key==='sku'&&<small className="field-hint">Leave blank to generate a SKU automatically.</small>}<input name={f.key} type={f.type||'text'} defaultValue={editing?.[f.key]||''}/></label>)}{name==='Products'&&<div className="product-image-field"><div className="product-image-preview">{imagePreview?<img src={imagePreview} alt="Product preview"/>:<Package size={28}/>}</div><label>Product image (required)<input type="file" accept="image/jpeg,image/png,image/webp" onChange={e=>{const file=e.currentTarget.files?.[0];if(!file)return;if(file.size>5*1024*1024){setError('Image must be 5 MB or smaller.');e.currentTarget.value='';return}if(!['image/jpeg','image/png','image/webp'].includes(file.type)){setError('Choose a JPEG, PNG, or WebP image.');e.currentTarget.value='';return}setError('');setImageFile(file);updateImagePreview(URL.createObjectURL(file))}}/></label><small>JPEG, PNG, or WebP; maximum size 5 MB.</small></div>}</form><div className="modal-actions"><button type="button" className="secondary" onClick={closeEditor}>Cancel</button><button type="submit" className="primary" form="collection-form">{editing?'Save changes':'Create record'}</button></div></div></div>}
    {prescriptionToPrint&&<PrintDialog type="prescription" data={prescriptionToPrint} settings={settings} onClose={()=>setPrescriptionToPrint(null)}/>}
  </div>
}

function POS({isAdmin,settings}:{isAdmin:boolean;settings:AppSettings}) {
  const [tab,setTab]=useState<'new'|'saved'>('new')
  const [products,setProducts]=useState<Data[]>([]);const [customers,setCustomers]=useState<Data[]>([]);const [cart,setCart]=useState<Data[]>([])
  const [productSearch,setProductSearch]=useState('');const [customer,setCustomer]=useState('');const [paymentMethod,setPaymentMethod]=useState('Cash')
  const [paid,setPaid]=useState(0);const [discount,setDiscount]=useState(0);const [tax,setTax]=useState(0);const [notes,setNotes]=useState('')
  const [error,setError]=useState('');const [invoiceToPrint,setInvoiceToPrint]=useState<Data|null>(null)
  const money=(value:number)=>formatMoney(value,settings.currency)
  async function refreshProducts(){
    const productRows=await api('/api/products')
    setProducts(productRows.filter((p:Data)=>p.status==='active'&&Number(p.stock)>0))
  }
  useEffect(()=>{
    let active=true
    Promise.all([api('/api/products'),api('/api/customers')])
      .then(([productRows,customerRows])=>{
        if(active){
          setProducts(productRows.filter((p:Data)=>p.status==='active'&&Number(p.stock)>0))
          setCustomers(customerRows)
        }
      })
      .catch(e=>{if(active)setError(e.message)})
    return ()=>{active=false}
  },[])
  if(tab==='saved'){
    return <InvoicesPage isAdmin={isAdmin} settings={settings} headerExtra={<button className="primary" onClick={()=>setTab('new')}><ShoppingCart size={17}/>New sale</button>}/>
  }
  const query=productSearch.trim().toLowerCase()
  const filteredProducts=query
    ? products.filter(p=>[p.name,p.sku,p.brand,p.category].some(v=>String(v||'').toLowerCase().includes(query)))
    : products
  const subtotal=cart.reduce((s,i)=>s+Number(i.selling_price)*i.quantity,0)
  const total=Math.max(0,subtotal-Number(discount||0)+Number(tax||0))
  async function checkout(){
    if(!cart.length)return
    try{
      const invoice=await api('/api/invoices',{method:'POST',body:JSON.stringify({customer_id:customer||null,discount:Number(discount||0),tax:Number(tax||0),paid:Number(paid||0),payment_method:paymentMethod,notes,items:cart.map(i=>({product_id:i.id,description:i.name,quantity:i.quantity,unit_price:i.selling_price}))})})
      setInvoiceToPrint(invoice)
      setCart([]);setPaid(0);setDiscount(0);setTax(0);setNotes('');setError('')
      await refreshProducts()
    }catch(e:any){setError(e.message)}
  }
  function add(p:Data){
    const current=cart.find(i=>i.id===p.id)
    if(current&&current.quantity>=Number(p.stock)){setError(`Only ${p.stock} unit(s) of ${p.name} are in stock.`);return}
    setError('')
    setCart(c=>{const found=c.find(i=>i.id===p.id);return found?c.map(i=>i.id===p.id?{...i,quantity:i.quantity+1}:i):[...c,{...p,quantity:1}]})
  }
  function removeItem(id:number){setCart(c=>c.filter(i=>i.id!==id))}
  return <><div className="page"><div className="page-heading"><div><p className="eyebrow">Point of sale</p><h1>New invoice</h1></div><button className="secondary" onClick={()=>setTab('saved')}><ClipboardList size={17}/>Saved invoices</button></div><div className="pos-layout"><div className="panel pos-products"><div className="toolbar"><div className="search"><Search size={17}/><input value={productSearch} onChange={e=>setProductSearch(e.target.value)} placeholder="Search by name, SKU, or brand..."/></div></div><div className="product-grid">{filteredProducts.map(p=><button className="product-card" key={p.id} onClick={()=>add(p)}><div className="pos-product-image">{p.image_url?<img src={p.image_url} alt={p.name} loading="lazy"/>:<Package size={28}/>}</div><span>{p.category||'Optical'} · {p.stock} in stock</span><strong>{p.name}</strong><b>{money(p.selling_price)}</b></button>)}</div>{!filteredProducts.length&&<div className="empty-inline">{products.length?'No matching products found.':'Add products before creating a sale.'}</div>}</div>
    <div className="panel cart"><h3>Current sale</h3>{error&&<div className="alert" role="alert">{error}</div>}<label>Customer<select value={customer} onChange={e=>setCustomer(e.target.value)}><option value="">Walk-in customer</option>{customers.map(c=><option value={c.id} key={c.id}>{c.name}</option>)}</select></label><div className="cart-items">{cart.map(i=><div className="cart-row" key={i.id}><div><strong>{i.name}</strong><small>{money(i.selling_price)}</small></div><div className="qty"><button type="button" onClick={()=>setCart(cart.map(x=>x.id===i.id?{...x,quantity:Math.max(1,x.quantity-1)}:x))}>−</button><span>{i.quantity}</span><button type="button" disabled={i.quantity>=Number(i.stock)} onClick={()=>setCart(cart.map(x=>x.id===i.id?{...x,quantity:x.quantity+1}:x))}>+</button><button type="button" className="danger-link" title="Remove item" onClick={()=>removeItem(i.id)}><Trash2 size={14}/></button></div></div>)}</div>
    <div className="totals"><label>Payment method<select value={paymentMethod} onChange={e=>setPaymentMethod(e.target.value)}><option>Cash</option><option>Card</option><option>Bank Transfer</option></select></label><label>Discount<input type="number" min="0" step="0.01" value={discount} onChange={e=>setDiscount(Number(e.target.value))}/></label><label>Tax<input type="number" min="0" step="0.01" value={tax} onChange={e=>setTax(Number(e.target.value))}/></label><label>Amount paid<input type="number" min="0" step="0.01" value={paid} onChange={e=>setPaid(Number(e.target.value))}/></label><label style={{width:'98%'}}>Notes (optional)<input value={notes} onChange={e=>setNotes(e.target.value)} placeholder="Prescription ref, delivery note..."/></label><div><span>Subtotal</span><strong>{money(subtotal)}</strong></div><div className="grand"><span>Total</span><strong>{money(total)}</strong></div></div><button className="primary checkout" onClick={checkout} disabled={!cart.length}>Complete sale</button></div></div></div>{invoiceToPrint&&<PrintDialog type="invoice" data={invoiceToPrint} settings={settings} onClose={()=>setInvoiceToPrint(null)}/>}</>
}

function InvoicesPage({isAdmin,settings,headerExtra}:{isAdmin:boolean;settings:AppSettings;headerExtra?:ReactNode}) {
  const [rows,setRows]=useState<Data[]>([])
  const [search,setSearch]=useState('');const [statusFilter,setStatusFilter]=useState('All')
  const [from,setFrom]=useState('');const [to,setTo]=useState('')
  const [invoiceToPrint,setInvoiceToPrint]=useState<Data|null>(null)
  const [payingInvoice,setPayingInvoice]=useState<Data|null>(null)
  const [payAmount,setPayAmount]=useState('');const [payMethod,setPayMethod]=useState('Cash')
  const [numberEditingInvoice,setNumberEditingInvoice]=useState<Data|null>(null)
  const [invoiceNumberDraft,setInvoiceNumberDraft]=useState('')
  const [numberEditError,setNumberEditError]=useState('')
  const [savingInvoiceNumber,setSavingInvoiceNumber]=useState(false)
  const [error,setError]=useState('')
  function buildQuery(){
    const params=new URLSearchParams()
    if(search.trim())params.set('search',search.trim())
    if(statusFilter&&statusFilter!=='All')params.set('status',statusFilter)
    if(from)params.set('from',from)
    if(to)params.set('to',to)
    const qs=params.toString()
    return qs?`/api/invoices?${qs}`:'/api/invoices'
  }
  async function load(){
    try{setRows(await api(buildQuery()));setError('')}
    catch(e:any){setError(e.message)}
  }
  useEffect(()=>{
    let active=true
    const params=new URLSearchParams()
    if(search.trim())params.set('search',search.trim())
    if(statusFilter&&statusFilter!=='All')params.set('status',statusFilter)
    if(from)params.set('from',from)
    if(to)params.set('to',to)
    const qs=params.toString()
    api(qs?`/api/invoices?${qs}`:'/api/invoices')
      .then(result=>{if(active){setRows(result);setError('')}})
      .catch(e=>{if(active)setError(e.message)})
    return ()=>{active=false}
  },[search,statusFilter,from,to])
  async function printInvoice(id:number){
    try{setInvoiceToPrint(await api(`/api/invoices/${id}`));setError('')}
    catch(e:any){setError(e.message)}
  }
  function openPayment(row:Data){
    const remaining=Math.max(0,Number(row.total)-Number(row.paid))
    setPayingInvoice(row);setPayAmount(remaining.toFixed(2));setPayMethod(row.payment_method||'Cash');setError('')
  }
  async function submitPayment(e:FormEvent){
    e.preventDefault()
    if(!payingInvoice)return
    try{
      await api(`/api/invoices/${payingInvoice.id}/payments`,{method:'POST',body:JSON.stringify({amount:Number(payAmount),payment_method:payMethod})})
      setPayingInvoice(null);await load()
    }catch(e:any){setError(e.message)}
  }
  function openInvoiceNumberEditor(row:Data){
    setNumberEditingInvoice(row)
    setInvoiceNumberDraft(/^\d{6}$/.test(String(row.invoice_number))?String(row.invoice_number):'')
    setNumberEditError('')
  }
  async function submitInvoiceNumber(e:FormEvent<HTMLFormElement>){
    e.preventDefault()
    if(!numberEditingInvoice)return
    setSavingInvoiceNumber(true);setNumberEditError('')
    try{
      await api(`/api/invoices/${numberEditingInvoice.id}/number`,{method:'PATCH',body:JSON.stringify({invoice_number:invoiceNumberDraft})})
      setNumberEditingInvoice(null);await load()
    }catch(e:any){setNumberEditError(e.message)}
    finally{setSavingInvoiceNumber(false)}
  }
  async function voidInvoice(row:Data){
    if(!window.confirm(`Void invoice ${row.invoice_number}? This will restore product stock and exclude it from revenue.`))return
    try{await api(`/api/invoices/${row.id}/void`,{method:'POST'});await load()}
    catch(e:any){setError(e.message)}
  }
  async function deleteInvoice(row:Data){
    const note=row.status==='Void'?'':' Product stock will be restored.'
    if(!window.confirm(`Permanently delete invoice ${row.invoice_number}?${note}`))return
    try{await api(`/api/invoices/${row.id}`,{method:'DELETE'});await load()}
    catch(e:any){setError(e.message)}
  }
  function exportCsv(){
    if(!rows.length)return
    const cell=(value:unknown)=>`"${String(value??'').replaceAll('"','""')}"`
    const header=['Invoice','Date','Customer','Cashier','Method','Subtotal','Discount','Tax','Total','Paid','Balance','Status','Notes']
    const body=rows.map(r=>[
      r.invoice_number,printDate(r.created_at),r.customer_name||'Walk-in customer',r.cashier_name||'',
      r.payment_method||'Cash',r.subtotal,r.discount,r.tax,r.total,r.paid,
      r.status==='Void'?0:Math.max(0,Number(r.total)-Number(r.paid)),r.status,r.notes||'',
    ])
    const csv=[header,...body].map(line=>line.map(cell).join(',')).join('\r\n')
    const url=URL.createObjectURL(new Blob([`\uFEFF${csv}`],{type:'text/csv;charset=utf-8'}))
    const link=document.createElement('a');link.href=url;link.download=`invoices-${localDate(new Date())}.csv`;link.click();URL.revokeObjectURL(url)
  }
  const money=(value:number)=>formatMoney(value,settings.currency)
  return <><div className="page">
    <div className="page-heading"><div><p className="eyebrow">Database archive</p><h1>Saved Invoices ({rows.length})</h1></div><div style={{display:'flex',gap:8}}><button className="secondary" onClick={exportCsv} disabled={!rows.length}><FileDown size={17}/>Export CSV</button>{headerExtra}</div></div>
    {error&&<div className="alert" role="alert">{error}</div>}
    <section className="panel report-filters">
      <div className="search"><Search size={17}/><input value={search} onChange={e=>setSearch(e.target.value)} placeholder="Search invoice #, customer, method, notes..."/></div>
      <div className="report-date-fields">
        <label>Status<select value={statusFilter} onChange={e=>setStatusFilter(e.target.value)} style={{height:38,border:'1px solid var(--line)',borderRadius:8,padding:'0 10px',background:'var(--panel)',color:'var(--text)'}}><option>All</option><option>Paid</option><option>Partial</option><option>Unpaid</option><option>Void</option></select></label>
        <label>From<input type="date" value={from} max={to||undefined} onChange={e=>setFrom(e.target.value)}/></label>
        <label>To<input type="date" value={to} min={from||undefined} onChange={e=>setTo(e.target.value)}/></label>
      </div>
    </section>
    <div className="panel table-panel"><table><thead><tr><th>Invoice</th><th>Date</th><th>Customer</th><th>Cashier</th><th>Method</th><th>Total</th><th>Paid</th><th>Balance</th><th>Status</th><th></th></tr></thead>
      <tbody>{rows.map(row=>{
        const balance=row.status==='Void'?0:Math.max(0,Number(row.total)-Number(row.paid))
        return <tr key={row.id}><td>{row.invoice_number}</td><td>{printDate(row.created_at)}</td><td>{row.customer_name||'Walk-in customer'}</td><td>{row.cashier_name||'—'}</td><td>{row.payment_method||'Cash'}</td><td>{money(row.total)}</td><td>{money(row.paid)}</td><td>{money(balance)}</td><td>{row.status}</td><td className="row-actions">{row.status!=='Void'&&balance>0&&<button onClick={()=>openPayment(row)}><CreditCard size={14}/> Pay</button>}<button onClick={()=>printInvoice(row.id)}><Printer size={14}/> Print</button>{isAdmin&&<button onClick={()=>openInvoiceNumberEditor(row)}>Edit #</button>}{isAdmin&&row.status!=='Void'&&<button className="danger-link" onClick={()=>voidInvoice(row)}>Void</button>}{isAdmin&&<button className="danger-link" onClick={()=>deleteInvoice(row)}>Delete</button>}</td></tr>
      })}</tbody>
    </table>{!rows.length&&!error&&<div className="empty-inline">No stored invoices match your filters.</div>}</div>
  </div>
  {payingInvoice&&<div className="modal-backdrop" onMouseDown={()=>setPayingInvoice(null)}><div className="modal" onMouseDown={e=>e.stopPropagation()}><div className="modal-head"><h2>Record payment — {payingInvoice.invoice_number}</h2><button className="icon-button" onClick={()=>setPayingInvoice(null)}><X size={18}/></button></div><form id="payment-form" className="form-grid" onSubmit={submitPayment}><label>Amount ({settings.currency})<input type="number" step="0.01" min="0.01" max={Math.max(0,Number(payingInvoice.total)-Number(payingInvoice.paid)).toFixed(2)} value={payAmount} onChange={e=>setPayAmount(e.target.value)} required/></label><label>Payment method<select value={payMethod} onChange={e=>setPayMethod(e.target.value)}><option>Cash</option><option>Card</option><option>Bank Transfer</option></select></label></form><div className="modal-actions"><button type="button" className="secondary" onClick={()=>setPayingInvoice(null)}>Cancel</button><button type="submit" className="primary" form="payment-form">Save payment</button></div></div></div>}
  {numberEditingInvoice&&<div className="modal-backdrop" onMouseDown={()=>setNumberEditingInvoice(null)}><div className="modal" role="dialog" aria-modal="true" aria-labelledby="invoice-number-title" onMouseDown={e=>e.stopPropagation()}><div className="modal-head"><h2 id="invoice-number-title">Edit invoice number</h2><button className="icon-button" aria-label="Close dialog" onClick={()=>setNumberEditingInvoice(null)}><X size={18}/></button></div><p className="muted">Current number: {numberEditingInvoice.invoice_number}</p>{numberEditError&&<div className="alert" role="alert">{numberEditError}</div>}<form id="invoice-number-form" className="form-grid" onSubmit={submitInvoiceNumber}><label>New invoice number<input type="text" inputMode="numeric" pattern="[0-9]{6}" maxLength={6} value={invoiceNumberDraft} onChange={e=>setInvoiceNumberDraft(e.target.value)} placeholder="000123" required/><small className="field-hint">Enter exactly six digits. Invoice numbers must be unique.</small></label></form><div className="modal-actions"><button type="button" className="secondary" onClick={()=>setNumberEditingInvoice(null)} disabled={savingInvoiceNumber}>Cancel</button><button type="submit" className="primary" form="invoice-number-form" disabled={savingInvoiceNumber}>{savingInvoiceNumber?'Saving…':'Save number'}</button></div></div></div>}
  {invoiceToPrint&&<PrintDialog type="invoice" data={invoiceToPrint} settings={settings} onClose={()=>setInvoiceToPrint(null)}/>}</>
}

function ReportsPage({settings}:{settings:AppSettings}) {
  const [from,setFrom]=useState(reportDefaultFrom);const [to,setTo]=useState(reportToday)
  const [report,setReport]=useState<Data|null>(null);const [requestError,setRequestError]=useState<{range:string;message:string}|null>(null)
  const money=(value:number)=>formatMoney(value,settings.currency)
  const rangeKey=`${from}:${to}`
  const invalidRange=!from||!to||from>to
  const loading=!report||report.from!==from||report.to!==to
  const error=invalidRange?'Select a valid date range.':requestError?.range===rangeKey?requestError.message:''
  useEffect(()=>{
    if(!from||!to||from>to)return
    let active=true
    api(`/api/reports?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`)
      .then(result=>{if(active)setReport(result)})
      .catch(e=>{if(active)setRequestError({range:rangeKey,message:e.message})})
    return ()=>{active=false}
  },[from,to,rangeKey])
  function setPreset(days:number){
    const end=new Date();const start=new Date(end.getTime()-(days-1)*86_400_000)
    setFrom(localDate(start));setTo(localDate(end))
  }
  function exportCsv(){
    if(!report)return
    const csvCell=(value:unknown)=>`"${String(value??'').replaceAll('"','""')}"`
    const lines=[
      ['Report period',report.from,report.to],
      ['Sales summary','Invoices',report.sales.invoice_count,'Revenue',report.sales.revenue,'Collected',report.sales.collected,'Average sale',report.sales.average_sale],
      [],
      ['Daily sales'],
      ['Date','Invoices','Revenue','Collected'],
      ...report.sales_by_day.map((day:Data)=>[day.date,day.invoice_count,day.revenue,day.collected]),
      [],
      ['Top products'],
      ['Product','Units sold','Line revenue'],
      ...report.top_products.map((item:Data)=>[item.description,item.units_sold,item.revenue]),
      [],
      ['Top customers'],
      ['Customer','Invoices','Revenue'],
      ...report.top_customers.map((item:Data)=>[item.name,item.invoice_count,item.revenue]),
    ]
    const csv=lines.map((row:unknown[])=>row.map(csvCell).join(',')).join('\r\n')
    const url=URL.createObjectURL(new Blob([`\uFEFF${csv}`],{type:'text/csv;charset=utf-8'}))
    const link=document.createElement('a');link.href=url;link.download=`optical-report-${report.from}-to-${report.to}.csv`;link.click();URL.revokeObjectURL(url)
  }
  const daily:Data[]=report?.sales_by_day||[]
  const chartWidth=760;const chartHeight=220;const chartTop=20;const chartBottom=chartHeight-34
  const maxRevenue=Math.max(1,...daily.map(day=>Number(day.revenue)))
  const hasDailySales=daily.some(day=>Number(day.revenue)>0)
  const chartLabelIndexes=[...new Set([0,Math.floor((daily.length-1)/2),daily.length-1])]
  const chartPoints=daily.map((day,index)=>{
    const x=daily.length<2?chartWidth/2:20+index*(chartWidth-40)/(daily.length-1)
    const y=chartBottom-(Number(day.revenue)/maxRevenue)*(chartBottom-chartTop)
    return `${x},${y}`
  }).join(' ')
  const revenueChange=report&&Number(report.previous_revenue)>0
    ?(Number(report.sales.revenue)-Number(report.previous_revenue))/Number(report.previous_revenue)*100
    :Number(report?.sales.revenue)>0?null:0
  return <div className="page reports-page">
    <div className="page-heading"><div><p className="eyebrow">Business intelligence</p><h1>Reports</h1><p className="muted">Sales, collections, and operational performance.</p></div><button className="secondary" onClick={exportCsv} disabled={!report||loading}><FileDown size={17}/>Export CSV</button></div>
    <section className="panel report-filters">
      <div className="report-date-fields"><label>From<input type="date" value={from} max={to||reportToday} onChange={e=>setFrom(e.target.value)}/></label><label>To<input type="date" value={to} min={from} max={reportToday} onChange={e=>setTo(e.target.value)}/></label></div>
      <div className="report-presets"><button className="secondary" onClick={()=>setPreset(7)}>7 days</button><button className="secondary" onClick={()=>setPreset(30)}>30 days</button><button className="secondary" onClick={()=>setPreset(90)}>90 days</button></div>
      <span className="report-period-note">Sales are compared with the immediately previous period of the same length.</span>
    </section>
    {error&&<div className="alert" role="alert">{error}</div>}
    {loading&&!report?<div className="loading">Loading reports…</div>:report&&<>
      {loading&&<p className="report-refreshing" role="status">Updating report…</p>}
      <section className="report-metrics">
        <article className="report-metric panel"><span>Revenue</span><strong>{money(report.sales.revenue)}</strong><small className={revenueChange!==null&&revenueChange<0?'negative':'positive'}>{revenueChange===null?'New sales':`${revenueChange>=0?'+':''}${revenueChange.toFixed(1)}%`} vs previous period</small></article>
        <article className="report-metric panel"><span>Invoices</span><strong>{report.sales.invoice_count}</strong><small>Average sale {money(report.sales.average_sale)}</small></article>
        <article className="report-metric panel"><span>Collected</span><strong>{money(report.sales.collected)}</strong><small>{Number(report.sales.revenue)>0?`${(Number(report.sales.collected)/Number(report.sales.revenue)*100).toFixed(1)}% of sales collected`:'No sales in range'}</small></article>
        <article className="report-metric panel"><span>Current receivables</span><strong>{money(report.outstanding)}</strong><small>Across all open invoices and orders</small></article>
      </section>
      <section className="report-grid">
        <article className="panel report-chart-panel"><div className="panel-head"><div><p className="eyebrow">Sales trend</p><h3>Daily revenue</h3></div><TrendingUp size={19}/></div>
          <div className="report-chart-wrap"><svg className="sales-chart" viewBox={`0 0 ${chartWidth} ${chartHeight}`} role="img" aria-label={`Daily revenue from ${from} through ${to}`}>
            {[0,1,2,3].map(step=>{const y=chartTop+step*(chartBottom-chartTop)/3;return <g key={step}><line x1="20" x2={chartWidth-20} y1={y} y2={y} className="chart-grid-line"/><text x="0" y={y+4} className="chart-axis-label">{money(hasDailySales?maxRevenue*(1-step/3):0).replace(`${settings.currency} `,'')}</text></g>})}
            {hasDailySales&&chartPoints&&<polyline points={chartPoints} className="chart-line"/>}
            {!hasDailySales&&<text x={chartWidth/2} y={(chartTop+chartBottom)/2} textAnchor="middle" className="chart-axis-label">No sales in this period</text>}
            {chartLabelIndexes.map(index=><text key={daily[index]?.date||index} x={daily.length<2?chartWidth/2:20+index*(chartWidth-40)/(daily.length-1)} y={chartHeight-6} textAnchor="middle" className="chart-axis-label">{daily[index]?.date.slice(5)}</text>)}
          </svg></div>
        </article>
        <article className="panel report-ops-panel"><div className="panel-head"><div><p className="eyebrow">Operations</p><h3>Current snapshot</h3></div><Package size={19}/></div>
          <div className="report-ops-list"><div><span>Open orders</span><strong>{report.operations.open_orders}</strong></div><div><span>Appointments in range</span><strong>{report.operations.appointments}</strong></div><div><span>Products at/below reorder</span><strong>{report.operations.low_stock_products}</strong></div><div><span>Inventory cost value</span><strong>{money(report.operations.inventory_cost_value)}</strong></div></div>
        </article>
      </section>
      <section className="report-grid report-detail-grid">
        <article className="panel report-table-panel"><div className="panel-head"><div><p className="eyebrow">Product performance</p><h3>Top products</h3></div></div>
          {report.top_products.length?<table><thead><tr><th>Product</th><th>Units</th><th>Line revenue</th></tr></thead><tbody>{report.top_products.map((item:Data)=><tr key={item.description}><td>{item.description}</td><td>{item.units_sold}</td><td>{money(item.revenue)}</td></tr>)}</tbody></table>:<div className="empty-inline">No product sales in this period.</div>}
        </article>
        <article className="panel report-table-panel"><div className="panel-head"><div><p className="eyebrow">Collections</p><h3>Payment status</h3></div></div>
          {report.payment_statuses.length?<table><thead><tr><th>Status</th><th>Invoices</th><th>Total</th></tr></thead><tbody>{report.payment_statuses.map((item:Data)=><tr key={item.status}><td>{item.status}</td><td>{item.invoice_count}</td><td>{money(item.total)}</td></tr>)}</tbody></table>:<div className="empty-inline">No invoices in this period.</div>}
        </article>
        <article className="panel report-table-panel"><div className="panel-head"><div><p className="eyebrow">Customer insights</p><h3>Top customers</h3></div></div>
          {report.top_customers.length?<table><thead><tr><th>Customer</th><th>Invoices</th><th>Revenue</th></tr></thead><tbody>{report.top_customers.map((item:Data)=><tr key={item.name}><td>{item.name}</td><td>{item.invoice_count}</td><td>{money(item.revenue)}</td></tr>)}</tbody></table>:<div className="empty-inline">No named customer sales in this period.</div>}
        </article>
      </section>
    </>}
  </div>
}

function EmployeesPage() {
  const [rows,setRows]=useState<Data[]>([]);const [open,setOpen]=useState(false);const [editing,setEditing]=useState<Data|null>(null);const [error,setError]=useState('')
  async function load(){
    try{setRows(await api('/api/users'));setError('')}
    catch(e:any){setError(e.message)}
  }
  useEffect(()=>{
    let active=true
    api('/api/users')
      .then(result=>{if(active){setRows(result);setError('')}})
      .catch(e=>{if(active)setError(e.message)})
    return ()=>{active=false}
  },[])
  function openEditor(row:Data|null=null){setError('');setEditing(row);setOpen(true)}
  async function submit(e:FormEvent<HTMLFormElement>){
    e.preventDefault();const fd=new FormData(e.currentTarget)
    const body:Data={name:fd.get('name'),role:fd.get('role')}
    if(editing){
      body.active=fd.get('active')==='1'?1:0
      const pw=String(fd.get('password')||'')
      if(pw)body.password=pw
    }else{
      body.email=fd.get('email')
      body.password=fd.get('password')
    }
    try{
      await api(`/api/users${editing?`/${editing.id}`:''}`,{method:editing?'PUT':'POST',body:JSON.stringify(body)})
      setOpen(false);setEditing(null);await load()
    }catch(e:any){setError(e.message)}
  }
  return <div className="page">
    <div className="page-heading"><div><p className="eyebrow">Access control</p><h1>Employees</h1></div><button className="primary" onClick={()=>openEditor()}><Plus size={17}/>Add employee</button></div>
    {error&&<div className="alert" role="alert">{error}</div>}
    <div className="panel table-panel"><table><thead><tr><th>Name</th><th>Email</th><th>Role</th><th>Status</th><th></th></tr></thead>
      <tbody>{rows.map(r=><tr key={r.id}><td>{r.name}</td><td>{r.email}</td><td>{r.role}</td><td>{r.active?'Active':'Inactive'}</td><td className="row-actions"><button onClick={()=>openEditor(r)}>Edit</button></td></tr>)}</tbody>
    </table>{!rows.length&&!error&&<div className="empty-inline">No employees found.</div>}</div>
    {open&&<div className="modal-backdrop" onMouseDown={()=>setOpen(false)}><div className="modal" onMouseDown={e=>e.stopPropagation()}><div className="modal-head"><h2>{editing?'Edit employee':'Add employee'}</h2><button className="icon-button" onClick={()=>setOpen(false)}><X size={18}/></button></div>{error&&<div className="alert" role="alert">{error}</div>}<form id="employee-form" className="form-grid" onSubmit={submit}><label>Full name<input name="name" defaultValue={editing?.name||''} required/></label>{!editing&&<label>Email address<input name="email" type="email" required/></label>}<label>Role<select name="role" defaultValue={editing?.role||'staff'}><option value="staff">staff</option><option value="admin">admin</option></select></label>{editing&&<label>Status<select name="active" defaultValue={editing.active?'1':'0'}><option value="1">Active</option><option value="0">Inactive</option></select></label>}<label>{editing?'New password (optional)':'Password (min 8 chars)'}<input name="password" type="password" minLength={8} required={!editing}/></label></form><div className="modal-actions"><button type="button" className="secondary" onClick={()=>setOpen(false)}>Cancel</button><button type="submit" className="primary" form="employee-form">{editing?'Save changes':'Create employee'}</button></div></div></div>}
  </div>
}

function SimplePage({name}:{name:string}) {
  const [rows,setRows]=useState<Data[]>([])
  const [error,setError]=useState('')
  useEffect(()=>{
    let active=true
    const endpoints:Record<string,string>={Finance:'invoices','Eye Care':'prescriptions',Employees:'users'}
    api(`/api/${endpoints[name]||'notifications'}`)
      .then(result=>{if(active){setRows(result);setError('')}})
      .catch(e=>{if(active)setError(e.message)})
    return ()=>{active=false}
  },[name])
  return <div className="page"><div className="page-heading"><div><p className="eyebrow">Workspace</p><h1>{name}</h1></div></div><div className="panel table-panel">
    {error?<div className="alert" role="alert">{error}</div>:rows.length?<table><thead><tr>{Object.keys(rows[0]).filter(k=>k!=='password_hash').slice(0,6).map(k=><th key={k}>{k.replaceAll('_',' ')}</th>)}</tr></thead><tbody>{rows.map(r=><tr key={r.id}>{Object.keys(rows[0]).filter(k=>k!=='password_hash').slice(0,6).map(k=><td key={k}>{String(r[k]??'—')}</td>)}</tr>)}</tbody></table>:<div className="empty-inline">No {name.toLowerCase()} data has been recorded yet.</div>}
  </div></div>
}

function SettingsPage({isAdmin,settings,onSettingsChange}:{isAdmin:boolean;settings:AppSettings;onSettingsChange:(next:AppSettings)=>void}){
  const [values,setValues]=useState<AppSettings>(settings)
  const [error,setError]=useState('');const [saved,setSaved]=useState('');const [resetting,setResetting]=useState(false);const [backingUp,setBackingUp]=useState(false)
  const [currentPassword,setCurrentPassword]=useState('');const [newPassword,setNewPassword]=useState('')
  async function save(e:FormEvent){
    e.preventDefault();setError('');setSaved('')
    try{
      await api('/api/settings',{method:'PUT',body:JSON.stringify(values)})
      onSettingsChange(values)
      setSaved('Settings saved.')
    }catch(e:any){setError(e.message)}
  }
  async function changePassword(e:FormEvent){
    e.preventDefault();setError('');setSaved('')
    try{
      await api('/api/auth/change-password',{method:'POST',body:JSON.stringify({current_password:currentPassword,new_password:newPassword})})
      setCurrentPassword('');setNewPassword('');setSaved('Password updated.')
    }catch(e:any){setError(e.message)}
  }
  async function downloadBackup(){
    setBackingUp(true);setError('')
    try{
      const token=localStorage.getItem('optical-token')
      const res=await fetch('/api/backup',{headers:token?{Authorization:`Bearer ${token}`}:{}})
      if(!res.ok)throw new Error((await res.json().catch(()=>({}))).error||'Backup failed')
      const blob=await res.blob()
      const url=URL.createObjectURL(blob)
      const link=document.createElement('a');link.href=url;link.download=`hikkaduwa-optical-${new Date().toISOString().slice(0,10)}.sqlite`;link.click();URL.revokeObjectURL(url)
    }catch(e:any){setError(e.message)}
    finally{setBackingUp(false)}
  }
  async function resetFinancials(){
    const confirmed=window.confirm('This permanently deletes all invoice and order records, including invoice history in Finance. Products, stock, customers, and settings will not be changed. Continue?')
    if(!confirmed)return
    setResetting(true);setError('')
    try{await api('/api/dashboard/reset-financials',{method:'POST'});setSaved('Sales and balance records were reset.')}
    catch(e:any){setError(e.message)}
    finally{setResetting(false)}
  }
  return <div className="page"><div className="page-heading"><div><p className="eyebrow">Configuration</p><h1>Settings</h1></div></div>{error&&<div className="alert" role="alert">{error}</div>}{saved&&<p role="status">{saved}</p>}
    {isAdmin&&<form className="panel settings-form" onSubmit={save}><h3>Store settings</h3><label>Business name<input value={values.businessName||''} onChange={e=>setValues({...values,businessName:e.target.value})}/></label><label>Currency<input value={values.currency||'LKR'} onChange={e=>setValues({...values,currency:e.target.value})}/></label><button className="primary">Save settings</button></form>}
    <form className="panel settings-form" style={{marginTop:18}} onSubmit={changePassword}><h3>Change password</h3><label>Current password<input type="password" value={currentPassword} onChange={e=>setCurrentPassword(e.target.value)} required/></label><label>New password (min 8 chars)<input type="password" minLength={8} value={newPassword} onChange={e=>setNewPassword(e.target.value)} required/></label><button className="primary">Update password</button></form>
    {isAdmin&&<section className="panel reset-panel"><div><h2>Database backup</h2><p className="muted">Download a consistent SQLite snapshot of all customers, products, prescriptions, orders, and invoices.</p></div><button className="secondary" onClick={downloadBackup} disabled={backingUp}><Download size={16}/>{backingUp?'Preparing…':'Download backup'}</button></section>}
    {isAdmin&&<section className="panel reset-panel"><div><h2>Reset sales & balance</h2><p className="muted">Permanently deletes invoice and order history. Customer records, products, stock, and settings are kept.</p></div><button className="secondary" onClick={resetFinancials} disabled={resetting}><RotateCcw size={16}/>{resetting?'Resetting…':'Reset sales & balance'}</button></section>}
  </div>
}

function App(){
  const [session,setSession]=useState<Data|null>(()=>{try{return JSON.parse(localStorage.getItem('optical-user')||'null')}catch{return null}})
  const [settings,setSettings]=useState<AppSettings>(defaultSettings)
  const [page,setPage]=useState('Dashboard');const [dark,setDark]=useState(false);const [menu,setMenu]=useState(false)
  const [quickJumpOpen,setQuickJumpOpen]=useState(false);const [quickQuery,setQuickQuery]=useState('')
  const isAdmin=session?.role==='admin'
  const visibleNav=nav.filter(([label])=>isAdmin || !['Reports','Employees'].includes(label))
  useEffect(()=>{
    const onUnauthorized=()=>setSession(null)
    const onKeyDown=(e:KeyboardEvent)=>{
      if((e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==='k'){e.preventDefault();setQuickJumpOpen(v=>!v);setQuickQuery('')}
    }
    window.addEventListener('optical-unauthorized',onUnauthorized)
    window.addEventListener('keydown',onKeyDown)
    return ()=>{window.removeEventListener('optical-unauthorized',onUnauthorized);window.removeEventListener('keydown',onKeyDown)}
  },[])
  useEffect(()=>{
    if(!session)return
    let active=true
    api('/api/settings')
      .then(result=>{if(active)setSettings({businessName:result.businessName||'Hikkaduwa Optical',currency:result.currency||'LKR'})})
      .catch(()=>{})
    return ()=>{active=false}
  },[session])
  function login(u:Data){localStorage.setItem('optical-user',JSON.stringify(u));setSession(u)}
  function logout(){localStorage.removeItem('optical-token');localStorage.removeItem('optical-user');setSession(null)}
  if(!session)return <Login onLogin={login}/>
  const activePage=visibleNav.some(([label])=>label===page)?page:'Dashboard'
  const content=activePage==='Dashboard'?<Dashboard navigate={setPage} settings={settings}/>:activePage==='POS & Invoices'?<POS isAdmin={isAdmin} settings={settings}/>:activePage==='Finance'?<InvoicesPage isAdmin={isAdmin} settings={settings}/>:activePage==='Reports'?<ReportsPage settings={settings}/>:activePage==='Employees'?<EmployeesPage/>:activePage==='Settings'?<SettingsPage key={`${settings.businessName}:${settings.currency}`} isAdmin={isAdmin} settings={settings} onSettingsChange={setSettings}/>:configs[activePage]?<Collection name={activePage} isAdmin={isAdmin} settings={settings}/>:<SimplePage name={activePage}/>
  const matchingNav=visibleNav.filter(([label])=>label.toLowerCase().includes(quickQuery.trim().toLowerCase()))
  return <div className={dark?'app dark':'app'}>
    <aside className={menu?'sidebar open':'sidebar'}>
      <div className="brand"><img src="/hikkaduwa-optical-logo.png" alt={settings.businessName}/><button className="close-menu" aria-label="Close navigation" onClick={()=>setMenu(false)}><X size={18}/></button></div>
      <nav>{visibleNav.map(([label,Icon])=>{const I=Icon;return <button key={label} className={activePage===label?'active':''} onClick={()=>{setPage(label);setMenu(false)}}><I size={18}/><span>{label}</span></button>})}</nav>
      <div className="powered-by">
        <small>Management system created by</small>
        <img src="/ceylonforce-logo.png" alt="Ceylonforce"/>
      </div>
      <div className="profile"><div className="avatar">{session.name?.[0]||'A'}</div><div><strong>{session.name}</strong><span>{session.role}</span></div><button className="icon-button" onClick={logout} title="Sign out"><LogOut size={17}/></button></div>
    </aside>
    {menu&&<button className="sidebar-backdrop" aria-label="Close navigation" onClick={()=>setMenu(false)}/>}
    <main><header><button className="menu-button" onClick={()=>setMenu(true)}><Menu size={20}/></button><button type="button" className="top-search" onClick={()=>{setQuickJumpOpen(true);setQuickQuery('')}}><Search size={16}/><span>Jump to page...</span><kbd>⌘ K</kbd></button><div className="header-actions"><button className="icon-button" onClick={()=>setDark(v=>!v)} title="Toggle theme">{dark?<Sun size={18}/>:<Moon size={18}/>}</button><button className="icon-button" onClick={()=>setPage('Notifications')} title="Notifications"><Bell size={18}/></button></div></header><div className="content">{content}</div></main>
    {quickJumpOpen&&<div className="modal-backdrop" onMouseDown={()=>setQuickJumpOpen(false)}><div className="modal" onMouseDown={e=>e.stopPropagation()}><div className="modal-head"><h2>Jump to page</h2><button className="icon-button" onClick={()=>setQuickJumpOpen(false)}><X size={18}/></button></div><div className="toolbar" style={{marginTop:14}}><div className="search" style={{width:'100%'}}><Search size={17}/><input autoFocus value={quickQuery} onChange={e=>setQuickQuery(e.target.value)} placeholder="Type a page name..."/></div></div><div className="stock-list">{matchingNav.map(([label,Icon])=>{const I=Icon;return <button type="button" key={label} className="stock-row" style={{width:'100%',background:'transparent',border:0,borderTop:'1px solid var(--line)',color:'var(--text)',cursor:'pointer'}} onClick={()=>{setPage(label);setQuickJumpOpen(false)}}><span style={{display:'flex',alignItems:'center',gap:10}}><I size={16}/>{label}</span></button>})}</div></div></div>}
  </div>
}
export default App
