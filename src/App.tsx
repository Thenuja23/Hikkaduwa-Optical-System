import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { createPortal } from 'react-dom'
import { LayoutDashboard, ShoppingCart, Package, Users, Eye, ClipboardList, CalendarDays, WalletCards, Truck, BarChart3, ShieldCheck, Bell, Settings, Search, Plus, Moon, Sun, LogOut, Menu, X, TrendingUp, AlertTriangle, Printer, RotateCcw } from 'lucide-react'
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
    {key:'reorder_level',label:'Reorder level',type:'number'}]},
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

async function api(path:string,options?:RequestInit) {
  const token=localStorage.getItem('optical-token')
  const res=await fetch(path,{...options,headers:{'Content-Type':'application/json',...(token?{Authorization:`Bearer ${token}`}:{}),...options?.headers}})
  if(!res.ok) throw new Error((await res.json().catch(()=>({}))).error || 'Request failed')
  return res.status===204?null:res.json()
}

function printDate(value:string) {
  const parsed=new Date(value.includes('T')?value:`${value.replace(' ','T')}Z`)
  return Number.isNaN(parsed.getTime())?value:parsed.toLocaleString()
}

function PrintDialog({type,data,onClose}:{type:'invoice'|'prescription';data:Data;onClose:()=>void}) {
  const money=(value:number)=>`LKR ${Number(value||0).toLocaleString('en-LK',{minimumFractionDigits:2,maximumFractionDigits:2})}`
  return createPortal(<div className="print-modal-backdrop">
    <div className="print-modal">
      <div className="print-actions">
        <button className="primary" onClick={()=>window.print()}><Printer size={17}/>Print {type}</button>
        <button className="secondary" onClick={onClose}><X size={17}/>Close</button>
      </div>
      <article className="print-sheet">
        <header className="print-brand">
          <img src="/print-optical-logo.png" alt="Hikkaduwa Optical"/>
          <h1>Hikkaduwa Optical</h1>
        </header>
        {type==='invoice'?<>
          <h2>Invoice</h2>
          <div className="print-meta">
            <p><strong>Invoice:</strong> {data.invoice_number}</p>
            <p><strong>Date:</strong> {printDate(data.created_at)}</p>
            <p><strong>Customer:</strong> {data.customer_name||'Walk-in customer'}</p>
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
        </>:<>
          <h2>Prescription</h2>
          <div className="print-meta">
            <p><strong>Patient:</strong> {data.customer_name||'—'}</p>
            {data.customer_phone&&<p><strong>Phone:</strong> {data.customer_phone}</p>}
            <p><strong>Date:</strong> {printDate(data.created_at)}</p>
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
        <footer className="print-footer">Thank you for choosing Hikkaduwa Optical.</footer>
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

function Dashboard({navigate}:{navigate:(p:string)=>void}) {
  const [data,setData]=useState<Data|null>(null)
  const [error,setError]=useState('')
  useEffect(()=>{
    let active=true
    api('/api/dashboard')
      .then(result=>{if(active){setData(result);setError('')}})
      .catch(e=>{if(active)setError(e.message)})
    return ()=>{active=false}
  },[])
  const money=(n:number)=>`LKR ${Number(n||0).toLocaleString('en-US',{minimumFractionDigits:2})}`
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

function Collection({name}:{name:string}) {
  const c=configs[name];const endpoint=c.endpoint
  const [rows,setRows]=useState<Data[]>([]);const [search,setSearch]=useState('');const [open,setOpen]=useState(false);const [editing,setEditing]=useState<Data|null>(null);const [error,setError]=useState('')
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
  useEffect(()=>{
    let active=true
    api(`/api/${endpoint}`)
      .then(result=>{if(active){setRows(result);setError('')}})
      .catch(e=>{if(active)setError(e.message)})
    return ()=>{active=false}
  },[endpoint])
  async function load(q=''){
    try{setRows(await api(`/api/${endpoint}${q?`?search=${encodeURIComponent(q)}`:''}`));setError('')}
    catch(e:any){setError(e.message)}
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
  return <div className="page"><div className="page-heading"><div><p className="eyebrow">Management</p><h1>{c.title}</h1></div><button className="primary" onClick={()=>openEditor()}><Plus size={17}/>Add new</button></div>
    {error&&<div className="alert" role="alert">{error}</div>}
    <div className="toolbar"><div className="search"><Search size={17}/><input value={search} onChange={e=>setSearch(e.target.value)} onKeyDown={e=>e.key==='Enter'&&load(search)} placeholder={`Search ${c.title.toLowerCase()}...`}/></div></div>
    <div className="panel table-panel"><table><thead><tr>{name==='Products'&&<th>Image</th>}{c.fields.slice(0,5).map(f=><th key={f.key}>{f.label}</th>)}<th></th></tr></thead><tbody>{rows.map(r=><tr key={r.id}>{name==='Products'&&<td>{r.image_url?<img className="product-thumb" src={r.image_url} alt={r.name} loading="lazy"/>:<div className="product-thumb placeholder" aria-label="Image required"><Package size={18}/></div>}</td>}{c.fields.slice(0,5).map(f=><td key={f.key}>{r[f.key]??'—'}</td>)}<td className="row-actions">{name==='Prescriptions'&&<button onClick={()=>printPrescription(r.id)}><Printer size={14}/> Print</button>}<button onClick={()=>openEditor(r)}>Edit</button><button className="danger-link" onClick={()=>remove(r.id)}>Delete</button></td></tr>)}</tbody></table>{!rows.length&&<div className="empty-inline">No records found.</div>}</div>
    {open&&<div className="modal-backdrop" onMouseDown={closeEditor}><div className="modal" onMouseDown={e=>e.stopPropagation()}><div className="modal-head"><h2>{editing?'Edit':'Add'} {c.title}</h2><button className="icon-button" onClick={closeEditor}><X size={18}/></button></div>{error&&<div className="alert" role="alert">{error}</div>}<form id="collection-form" onSubmit={submit} className="form-grid">{c.fields.map(f=>f.options?<label key={f.key}>{f.label}<select name={f.key} defaultValue={editing?.[f.key]||f.options[0]}>{f.options.map(o=><option key={o}>{o}</option>)}</select></label>:<label key={f.key}>{f.label}<input name={f.key} type={f.type||'text'} defaultValue={editing?.[f.key]||''}/></label>)}{name==='Products'&&<div className="product-image-field"><div className="product-image-preview">{imagePreview?<img src={imagePreview} alt="Product preview"/>:<Package size={28}/>}</div><label>Product image (required)<input type="file" accept="image/jpeg,image/png,image/webp" onChange={e=>{const file=e.currentTarget.files?.[0];if(!file)return;if(file.size>5*1024*1024){setError('Image must be 5 MB or smaller.');e.currentTarget.value='';return}if(!['image/jpeg','image/png','image/webp'].includes(file.type)){setError('Choose a JPEG, PNG, or WebP image.');e.currentTarget.value='';return}setError('');setImageFile(file);updateImagePreview(URL.createObjectURL(file))}}/></label><small>JPEG, PNG, or WebP; maximum size 5 MB.</small></div>}</form><div className="modal-actions"><button type="button" className="secondary" onClick={closeEditor}>Cancel</button><button type="submit" className="primary" form="collection-form">{editing?'Save changes':'Create record'}</button></div></div></div>}
    {prescriptionToPrint&&<PrintDialog type="prescription" data={prescriptionToPrint} onClose={()=>setPrescriptionToPrint(null)}/>}
  </div>
}

function POS() {
  const [products,setProducts]=useState<Data[]>([]);const [customers,setCustomers]=useState<Data[]>([]);const [cart,setCart]=useState<Data[]>([]);const [customer,setCustomer]=useState('');const [paid,setPaid]=useState(0);const [discount,setDiscount]=useState(0);const [error,setError]=useState('');const [invoiceToPrint,setInvoiceToPrint]=useState<Data|null>(null)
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
  const subtotal=cart.reduce((s,i)=>s+Number(i.selling_price)*i.quantity,0);const total=subtotal-Number(discount)
  async function checkout(){
    if(!cart.length)return
    try{
      const invoice=await api('/api/invoices',{method:'POST',body:JSON.stringify({customer_id:customer||null,discount,paid,items:cart.map(i=>({product_id:i.id,description:i.name,quantity:i.quantity,unit_price:i.selling_price}))})})
      setInvoiceToPrint(invoice)
      setCart([]);setPaid(0);setDiscount(0);setError('')
    }catch(e:any){setError(e.message)}
  }
  function add(p:Data){
    const current=cart.find(i=>i.id===p.id)
    if(current&&current.quantity>=Number(p.stock)){setError(`Only ${p.stock} unit(s) of ${p.name} are in stock.`);return}
    setError('')
    setCart(c=>{const found=c.find(i=>i.id===p.id);return found?c.map(i=>i.id===p.id?{...i,quantity:i.quantity+1}:i):[...c,{...p,quantity:1}]})
  }
  return <><div className="page"><div className="page-heading"><div><p className="eyebrow">Point of sale</p><h1>New invoice</h1></div></div><div className="pos-layout"><div className="panel pos-products"><div className="toolbar"><div className="search"><Search size={17}/><input placeholder="Search products..."/></div></div><div className="product-grid">{products.map(p=><button className="product-card" key={p.id} onClick={()=>add(p)}><div className="pos-product-image">{p.image_url?<img src={p.image_url} alt={p.name} loading="lazy"/>:<Package size={28}/>}</div><span>{p.category||'Optical'}</span><strong>{p.name}</strong><b>LKR {Number(p.selling_price).toFixed(2)}</b></button>)}</div>{!products.length&&<div className="empty-inline">Add products before creating a sale.</div>}</div>
    <div className="panel cart"><h3>Current sale</h3>{error&&<div className="alert" role="alert">{error}</div>}<select value={customer} onChange={e=>setCustomer(e.target.value)}><option value="">Walk-in customer</option>{customers.map(c=><option value={c.id} key={c.id}>{c.name}</option>)}</select><div className="cart-items">{cart.map(i=><div className="cart-row" key={i.id}><div><strong>{i.name}</strong><small>LKR {Number(i.selling_price).toFixed(2)}</small></div><div className="qty"><button onClick={()=>setCart(cart.map(x=>x.id===i.id?{...x,quantity:Math.max(1,x.quantity-1)}:x))}>−</button><span>{i.quantity}</span><button disabled={i.quantity>=Number(i.stock)} onClick={()=>setCart(cart.map(x=>x.id===i.id?{...x,quantity:x.quantity+1}:x))}>+</button></div></div>)}</div>
    <div className="totals"><label>Discount<input type="number" value={discount} onChange={e=>setDiscount(Number(e.target.value))}/></label><label>Amount paid<input type="number" value={paid} onChange={e=>setPaid(Number(e.target.value))}/></label><div><span>Subtotal</span><strong>LKR {subtotal.toFixed(2)}</strong></div><div className="grand"><span>Total</span><strong>LKR {total.toFixed(2)}</strong></div></div><button className="primary checkout" onClick={checkout} disabled={!cart.length}>Complete sale</button></div></div></div>{invoiceToPrint&&<PrintDialog type="invoice" data={invoiceToPrint} onClose={()=>setInvoiceToPrint(null)}/>}</>
}

function InvoicesPage() {
  const [rows,setRows]=useState<Data[]>([])
  const [invoiceToPrint,setInvoiceToPrint]=useState<Data|null>(null)
  const [error,setError]=useState('')
  useEffect(()=>{
    let active=true
    api('/api/invoices')
      .then(result=>{if(active)setRows(result)})
      .catch(e=>{if(active)setError(e.message)})
    return ()=>{active=false}
  },[])
  async function printInvoice(id:number){
    try{setInvoiceToPrint(await api(`/api/invoices/${id}`));setError('')}
    catch(e:any){setError(e.message)}
  }
  const money=(value:number)=>`LKR ${Number(value||0).toLocaleString('en-LK',{minimumFractionDigits:2,maximumFractionDigits:2})}`
  return <><div className="page">
    <div className="page-heading"><div><p className="eyebrow">Sales</p><h1>Invoices</h1></div></div>
    {error&&<div className="alert" role="alert">{error}</div>}
    <div className="panel table-panel"><table><thead><tr><th>Invoice</th><th>Date</th><th>Customer</th><th>Total</th><th>Paid</th><th>Status</th><th></th></tr></thead>
      <tbody>{rows.map(row=><tr key={row.id}><td>{row.invoice_number}</td><td>{printDate(row.created_at)}</td><td>{row.customer_name||'Walk-in customer'}</td><td>{money(row.total)}</td><td>{money(row.paid)}</td><td>{row.status}</td><td className="row-actions"><button onClick={()=>printInvoice(row.id)}><Printer size={14}/> Print</button></td></tr>)}</tbody>
    </table>{!rows.length&&!error&&<div className="empty-inline">No invoices have been recorded yet.</div>}</div>
  </div>{invoiceToPrint&&<PrintDialog type="invoice" data={invoiceToPrint} onClose={()=>setInvoiceToPrint(null)}/>}</>
}

function SimplePage({name}:{name:string}) {
  const [rows,setRows]=useState<Data[]>([])
  const [error,setError]=useState('')
  useEffect(()=>{
    let active=true
    const endpoints:Record<string,string>={Finance:'invoices','Eye Care':'prescriptions',Reports:'invoices',Employees:'users'}
    api(`/api/${endpoints[name]||'notifications'}`)
      .then(result=>{if(active){setRows(result);setError('')}})
      .catch(e=>{if(active)setError(e.message)})
    return ()=>{active=false}
  },[name])
  return <div className="page"><div className="page-heading"><div><p className="eyebrow">Workspace</p><h1>{name}</h1></div></div><div className="panel table-panel">
    {error?<div className="alert" role="alert">{error}</div>:rows.length?<table><thead><tr>{Object.keys(rows[0]).filter(k=>k!=='password_hash').slice(0,6).map(k=><th key={k}>{k.replaceAll('_',' ')}</th>)}</tr></thead><tbody>{rows.map(r=><tr key={r.id}>{Object.keys(rows[0]).filter(k=>k!=='password_hash').slice(0,6).map(k=><td key={k}>{String(r[k]??'—')}</td>)}</tr>)}</tbody></table>:<div className="empty-inline">No {name.toLowerCase()} data has been recorded yet.</div>}
  </div></div>
}

function SettingsPage({isAdmin}:{isAdmin:boolean}){
  const [values,setValues]=useState<Data>({})
  const [error,setError]=useState('');const [saved,setSaved]=useState(false);const [resetting,setResetting]=useState(false)
  useEffect(()=>{
    let active=true
    api('/api/settings')
      .then(result=>{if(active){setValues(result);setError('')}})
      .catch(e=>{if(active)setError(e.message)})
    return ()=>{active=false}
  },[])
  async function save(e:FormEvent){
    e.preventDefault();setError('');setSaved(false)
    try{await api('/api/settings',{method:'PUT',body:JSON.stringify(values)});setSaved(true)}
    catch(e:any){setError(e.message)}
  }
  async function resetFinancials(){
    const confirmed=window.confirm('This permanently deletes all invoice and order records, including invoice history in Finance. Products, stock, customers, and settings will not be changed. Continue?')
    if(!confirmed)return
    setResetting(true);setError('')
    try{await api('/api/dashboard/reset-financials',{method:'POST'});setSaved(false)}
    catch(e:any){setError(e.message)}
    finally{setResetting(false)}
  }
  return <div className="page"><div className="page-heading"><div><p className="eyebrow">Configuration</p><h1>Settings</h1></div></div>{error&&<div className="alert" role="alert">{error}</div>}{saved&&<p role="status">Settings saved.</p>}<form className="panel settings-form" onSubmit={save}><label>Business name<input value={values.businessName||''} onChange={e=>setValues({...values,businessName:e.target.value})}/></label><label>Currency<input value={values.currency||'LKR'} onChange={e=>setValues({...values,currency:e.target.value})}/></label><button className="primary">Save settings</button></form>{isAdmin&&<section className="panel reset-panel"><div><h2>Reset sales & balance</h2><p className="muted">Permanently deletes invoice and order history. Customer records, products, stock, and settings are kept.</p></div><button className="secondary" onClick={resetFinancials} disabled={resetting}><RotateCcw size={16}/>{resetting?'Resetting…':'Reset sales & balance'}</button></section>}</div>
}

function App(){
  const [session,setSession]=useState<Data|null>(()=>{try{return JSON.parse(localStorage.getItem('optical-user')||'null')}catch{return null}})
  const [page,setPage]=useState('Dashboard');const [dark,setDark]=useState(false);const [menu,setMenu]=useState(false)
  function login(u:Data){localStorage.setItem('optical-user',JSON.stringify(u));setSession(u)}
  function logout(){localStorage.removeItem('optical-token');localStorage.removeItem('optical-user');setSession(null)}
  if(!session)return <Login onLogin={login}/>
  const content=page==='Dashboard'?<Dashboard navigate={setPage}/>:page==='POS & Invoices'?<POS/>:page==='Finance'?<InvoicesPage/>:page==='Settings'?<SettingsPage isAdmin={session.role==='admin'}/>:configs[page]?<Collection name={page}/>:<SimplePage name={page}/>
  return <div className={dark?'app dark':'app'}><aside className={menu?'sidebar open':'sidebar'}><div className="brand"><img src="/hikkaduwa-optical-logo.png" alt="Hikkaduwa Optical"/></div><nav>{nav.map(([label,Icon])=>{const I=Icon;return <button key={label} className={page===label?'active':''} onClick={()=>{setPage(label);setMenu(false)}}><I size={18}/><span>{label}</span></button>})}</nav><div className="profile"><div className="avatar">{session.name?.[0]||'A'}</div><div><strong>{session.name}</strong><span>{session.role}</span></div><button className="icon-button" onClick={logout} title="Sign out"><LogOut size={17}/></button></div></aside>
    <main><header><button className="menu-button" onClick={()=>setMenu(true)}><Menu size={20}/></button><div className="top-search"><Search size={16}/><span>Search workspace</span><kbd>⌘ K</kbd></div><div className="header-actions"><button className="icon-button" onClick={()=>setDark(v=>!v)}>{dark?<Sun size={18}/>:<Moon size={18}/>}</button><button className="icon-button"><Bell size={18}/></button></div></header><div className="content">{content}</div></main>
  </div>
}
export default App
