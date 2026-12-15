import { useCallback, useEffect, useMemo, useState } from 'react'
import { BarChart3, CalendarDays, CheckCircle2, ChevronLeft, ChevronRight, Clock3, Banknote, CreditCard, Download, Flame, LayoutDashboard, LogOut, PackageOpen, Printer, Search, Settings, ShoppingBag, ToggleLeft, ToggleRight, UtensilsCrossed, Plus, Pencil, Trash2, X, ImagePlus, Truck } from 'lucide-react'
import { supabase, supabaseConfigured } from './supabase'

const orderSelect='delivery_type,delivery_address,delivery_zone,delivery_fee,requested_payment,courier_id,courier_name,courier_phone,routed_at,deleted_at,id,order_number,customer_name,customer_phone,pickup_label,payment_method,payment_status,settlement_method,total,status,cashback_used,first_order_discount,rain_delivery_fee,tip_amount,cash_received,change_due,card_folio,paid_at,kitchen_acknowledged_at,delivered_at,order_source,created_at,order_items(id,item_type,name,quantity,unit_price,base_name,guisados,extras,variant)'

const tableTabSelect='id,deleted_at,table_number,status,total,tip_amount,payment_method,cash_received,change_due,card_folio,opened_at,closed_at,table_tab_items(id,item_type,name,quantity,unit_price,base_name,guisados,extras,variant)'
const tableToOrder=(tab)=>({
 id:`mesa-${tab.id}`,raw_table_id:tab.id,deleted_at:tab.deleted_at,table_number:tab.table_number,is_table_order:true,
 order_number:`Mesa ${tab.table_number}`,customer_name:`Mesa ${tab.table_number}`,customer_phone:null,
 pickup_label:`Mesa ${tab.table_number}`,payment_method:'pickup',payment_status:'paid',
 settlement_method:tab.payment_method,total:tab.total,tip_amount:tab.tip_amount||0,
 status:'Entregado',cashback_used:0,first_order_discount:0,rain_delivery_fee:0,
 cash_received:tab.cash_received,change_due:tab.change_due,card_folio:tab.card_folio,
 created_at:tab.opened_at,paid_at:tab.closed_at,
 order_items:tab.table_tab_items||[]
})
const orderPaidTotal=o=>Number(o.total||0)+Number(o.tip_amount||0)+Number(o.delivery_fee||0)
const orderPlace=o=>o.is_table_order?`Mesa ${o.table_number}`:(o.customer_name||'Mostrador')
const deliveryOrigin=o=>o.delivery_type==='delivery'?(o.order_source==='staff'?'Domicilio desde mostrador':'Domicilio desde la app'):'Pickup'
const trackedAppOrder=o=>!o.is_table_order&&o.order_source!=='staff'
const durationSeconds=(start,end)=>start&&end?Math.max(0,Math.floor((new Date(end)-new Date(start))/1000)):null
const durationLabel=seconds=>{
 if(seconds===null||!Number.isFinite(seconds))return 'Pendiente'
 const h=Math.floor(seconds/3600),m=Math.floor(seconds%3600/60),s=seconds%60
 return `${h?`${h} h `:''}${m?`${m} min `:''}${s} seg`
}


const itemSummary=(o)=>(o.order_items||[]).map(i=>`${i.quantity>1?`${i.quantity}× `:''}${i.name}`).join(' + ') || 'Sin productos'
const pickupShort=(label='')=>label.replace('Hoy, ','').replace('Lo antes posible · ','ASAP · ')
const money=(n)=>Number(n||0).toLocaleString('es-MX',{style:'currency',currency:'MXN',minimumFractionDigits:2,maximumFractionDigits:2})
const orderSubtotal=(o)=>Math.max(0,Number(o?.total||0)+Number(o?.cashback_used||0)+Number(o?.first_order_discount||0)-Number(o?.rain_delivery_fee||0))
const paymentLabel=(o)=>{
 const settled=String(o?.settlement_method||'').toLowerCase()
 if(settled==='cash')return 'Pagado en efectivo'
 if(settled==='card')return 'Pagado con tarjeta'
 if(settled==='online')return 'Pagado en línea'
 if(o?.requested_payment==='terminal')return o?.payment_status==='paid'?'Terminal':'Terminal al recibir'
 if(o?.requested_payment==='cash')return o?.payment_status==='paid'?'Efectivo':'Efectivo al recibir'
 if(o?.payment_method==='online')return o?.payment_status==='paid'?'Pagado en línea':'Pago en línea'
 return o?.payment_status==='paid'?'Pagado al recoger':'Pago al recoger'
}
const localDateValue=(date=new Date())=>{
 const y=date.getFullYear(),m=String(date.getMonth()+1).padStart(2,'0'),d=String(date.getDate()).padStart(2,'0')
 return `${y}-${m}-${d}`
}
const dateBounds=(value)=>{
 const [y,m,d]=String(value).split('-').map(Number)
 const start=new Date(y,m-1,d,0,0,0,0)
 const end=new Date(y,m-1,d+1,0,0,0,0)
 return {start,end}
}
const dateLabel=(value)=>{
 const [y,m,d]=String(value).split('-').map(Number)
 return new Intl.DateTimeFormat('es-MX',{weekday:'long',day:'numeric',month:'long',year:'numeric'}).format(new Date(y,m-1,d))
}

const RECEIPT_COLS=36
const thermalPlain=value=>String(value??'')
 .normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[“”]/g,'"').replace(/[‘’]/g,"'").replace(/·/g,'-').replace(/…/g,'...').replace(/[^\x20-\x7E\n]/g,'')
const escapeHtml=value=>String(value??'').replace(/[&<>\"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','\"':'&quot;',"'":'&#039;'}[c]))
const thermalWrap=(value,width=RECEIPT_COLS)=>{
 const text=thermalPlain(value).replace(/\s+/g,' ').trim();if(!text)return []
 const words=text.split(' '),lines=[];let line=''
 for(const word of words){if(word.length>width){if(line){lines.push(line);line=''}for(let i=0;i<word.length;i+=width)lines.push(word.slice(i,i+width))}else if(!line)line=word;else if(line.length+1+word.length<=width)line+=` ${word}`;else{lines.push(line);line=word}}
 if(line)lines.push(line);return lines
}
const thermalCenter=value=>{const text=thermalPlain(value).trim().slice(0,RECEIPT_COLS);return `${' '.repeat(Math.max(0,Math.floor((RECEIPT_COLS-text.length)/2)))}${text}`}
const thermalRule=(char='-')=>char.repeat(RECEIPT_COLS)
const thermalPair=(left,right)=>{const l=thermalPlain(left).trim(),r=thermalPlain(right).trim();if(!r)return thermalWrap(l);if(l.length+r.length+1<=RECEIPT_COLS)return [`${l}${' '.repeat(RECEIPT_COLS-l.length-r.length)}${r}`];return [...thermalWrap(l),...thermalWrap(r).map(x=>x.padStart(RECEIPT_COLS))]}
const thermalMoney=value=>`$${Number(value||0).toLocaleString('es-MX',{minimumFractionDigits:2,maximumFractionDigits:2})}`
const thermalDate=value=>new Date(value).toLocaleString('es-MX',{day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit'})
const thermalStyles=`
 @page{margin:2mm 3mm 5mm}
 html,body{margin:0!important;padding:0!important;background:#fff!important;color:#000!important}
 body{font-family:"Courier New",Courier,monospace!important}
 .receipt{box-sizing:border-box!important;width:70mm!important;max-width:70mm!important;margin:0!important;padding:0!important}
 .ticket-line{display:block!important;box-sizing:border-box!important;width:100%!important;min-height:3.3mm!important;margin:0!important;padding:0!important;white-space:pre-wrap!important;word-break:normal!important;overflow-wrap:break-word!important;font-family:"Courier New",Courier,monospace!important;font-size:8.2pt!important;line-height:1.25!important;font-weight:600!important;color:#000!important;clear:both!important;break-inside:avoid!important}
 .ticket-line.blank{height:3.3mm!important;min-height:3.3mm!important}
 @media print{html,body{width:auto!important;max-width:none!important}.receipt{width:70mm!important;max-width:70mm!important}body{-webkit-print-color-adjust:exact!important;print-color-adjust:exact!important}}
`
const saleProductLines=(order)=>{
 const lines=[]
 for(const item of (order.order_items||[])){
   const qty=Math.max(1,Number(item.quantity||1)),unit=Number(item.unit_price||0)
   lines.push(...thermalPair(`${qty}x ${item.name||'Producto'}`,thermalMoney(unit*qty)))
   if(item.base_name)lines.push(...thermalWrap(`  Base: ${item.base_name}`))
   if(item.variant)lines.push(...thermalWrap(`  ${item.variant}`))
   if(Array.isArray(item.guisados)&&item.guisados.length)lines.push(...thermalWrap(`  Guisados: ${item.guisados.join(', ')}`))
   if(Array.isArray(item.extras)&&item.extras.length)lines.push(...thermalWrap(`  Extras: ${item.extras.map(extra=>`${Number(extra?.quantity||1)>1?`${extra.quantity}x `:''}${extra?.name||'Extra'}`).join(', ')}`))
 }
 return lines
}
const printSaleTicket=(order)=>{
 const popup=window.open('','_blank','width=480,height=820')
 if(!popup){window.alert('El navegador bloqueó la ventana de impresión. Permite ventanas emergentes para Panel.');return}
 const lines=[thermalCenter('CHI-NITO'),thermalCenter('TICKET DE VENTA'),thermalRule('='),...thermalWrap(`PEDIDO: ${order.order_number||''}`),...thermalWrap(`FECHA: ${thermalDate(order.paid_at||order.created_at)}`),...thermalWrap(`${order.is_table_order?'MESA':'CLIENTE'}: ${orderPlace(order)}`)]
 if(order.customer_phone)lines.push(...thermalWrap(`TEL: ${order.customer_phone}`))
 lines.push(...thermalWrap(order.delivery_type==='delivery'?`ENTREGA: ${deliveryOrigin(order)}`:`PICKUP: ${order.pickup_label||'Lo antes posible'}`),...thermalWrap(`PAGO: ${paymentLabel(order).toUpperCase()} - ${order.payment_status==='paid'?'PAGADO':'PENDIENTE'}`),thermalRule('='),...saleProductLines(order),thermalRule('='),...thermalPair('SUBTOTAL',thermalMoney(orderSubtotal(order))))
 if(order.delivery_type==='delivery'){lines.push(...thermalWrap(`DOMICILIO: ${order.delivery_zone||''}`));lines.push(...thermalWrap(`${order.delivery_address?.street||''} ${order.delivery_address?.exterior_number||''}${order.delivery_address?.interior_number?`, Int. ${order.delivery_address.interior_number}`:''}`));if(order.delivery_address?.references)lines.push(...thermalWrap(`REFERENCIAS: ${order.delivery_address.references}`));lines.push(...thermalPair('ENVIO',thermalMoney(order.delivery_fee)));if(order.courier_name)lines.push(...thermalWrap(`REPARTIDOR: ${order.courier_name}`))}
 if(Number(order.rain_delivery_fee||0)>0)lines.push(...thermalPair('ENVIO CON LLUVIA',`+${thermalMoney(order.rain_delivery_fee)}`))
 if(Number(order.first_order_discount||0)>0)lines.push(...thermalPair('REGALO PRIMER PEDIDO',`-${thermalMoney(order.first_order_discount)}`))
 if(Number(order.cashback_used||0)>0)lines.push(...thermalPair('CASHBACK',`-${thermalMoney(order.cashback_used)}`))
 lines.push(...thermalPair('TOTAL CONSUMO',thermalMoney(order.total)))
  if(Number(order.tip_amount||0)>0)lines.push(...thermalPair('PROPINA',`+${thermalMoney(order.tip_amount)}`))
  lines.push(...thermalPair('TOTAL PAGADO',thermalMoney(orderPaidTotal(order))))
 if(order.settlement_method==='cash'){lines.push(...thermalPair('RECIBIDO',thermalMoney(order.cash_received)));lines.push(...thermalPair('CAMBIO',thermalMoney(order.change_due)))}
 else if(order.settlement_method==='card'&&order.card_folio)lines.push(...thermalWrap(`FOLIO TARJETA: ${order.card_folio}`))
 lines.push(thermalRule('='),'',thermalCenter('GRACIAS POR SU COMPRA'),thermalCenter('ESTE TICKET NO ES COMPROBANTE FISCAL'),'','','')
 const htmlLines=lines.map(line=>line.length?`<div class="ticket-line">${escapeHtml(line)}</div>`:'<div class="ticket-line blank">&nbsp;</div>').join('')
 popup.document.open();popup.document.write(`<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Ticket de venta ${escapeHtml(order.order_number||'')}</title><style>${thermalStyles}</style></head><body><main class="receipt">${htmlLines}</main><script>window.onload=()=>setTimeout(()=>{window.print();window.onafterprint=()=>window.close()},350)<\/script></body></html>`);popup.document.close()
}

const monthRangeFor=(value)=>{
 const [y,m]=String(value).split('-').map(Number)
 const first=new Date(y,m-1,1)
 const last=new Date(y,m,0)
 return {from:localDateValue(first),to:localDateValue(last)}
}

const csvCell=(value='')=>`"${String(value??'').replace(/"/g,'""')}"`
const csvNumber=(value)=>Number(value||0).toFixed(2)
const downloadCsv=(filename,rows)=>{
 const csv='\uFEFF'+rows.map(row=>row.map(csvCell).join(',')).join('\r\n')
 const blob=new Blob([csv],{type:'text/csv;charset=utf-8;'})
 const url=URL.createObjectURL(blob)
 const a=document.createElement('a')
 a.href=url
 a.download=filename
 document.body.appendChild(a)
 a.click()
 a.remove()
 setTimeout(()=>URL.revokeObjectURL(url),1000)
}

const exportableSale=(o)=>o.status!=='Cancelado'&&(o.payment_method==='pickup'||o.payment_status==='paid')
const exportRangeOrders=async(from,to)=>{
 if(!from||!to)throw new Error('Selecciona un periodo válido.')
 if(from>to)throw new Error('La fecha inicial no puede ser posterior a la fecha final.')
 const {start}=dateBounds(from)
 const {end}=dateBounds(to)
 const [ordersResult,tablesResult]=await Promise.all([
   supabase.from('orders').select(orderSelect).is('deleted_at',null).gte('created_at',start.toISOString()).lt('created_at',end.toISOString()).order('created_at',{ascending:true}),
   supabase.from('table_tabs').select(tableTabSelect).eq('status','closed').is('deleted_at',null).gte('closed_at',start.toISOString()).lt('closed_at',end.toISOString()).order('closed_at',{ascending:true})
  ])
  if(ordersResult.error)throw ordersResult.error
  if(tablesResult.error)throw tablesResult.error
  return [...(ordersResult.data||[]).filter(exportableSale),...(tablesResult.data||[]).map(tableToOrder)]
}

const exportPeriodLabel=(from,to)=>from===to?dateLabel(from):`${dateLabel(from)} a ${dateLabel(to)}`
const exportStamp=(from,to)=>from===to?from:`${from}_a_${to}`


export default function App(){
 const [section,setSection]=useState('Resumen')
 const [orders,setOrders]=useState([])
 const [tableHistory,setTableHistory]=useState([])
 const [menu,setMenu]=useState([])
 const [settings,setSettings]=useState(null)
 const [q,setQ]=useState('')
 const [session,setSession]=useState(null)
 const [authReady,setAuthReady]=useState(false)
 const [authError,setAuthError]=useState('')
 const [loading,setLoading]=useState(true)
 const [selectedDate,setSelectedDate]=useState(()=>localDateValue())

 const validateSession=useCallback(async(nextSession)=>{
   if(!nextSession || !supabase){ setSession(null); setAuthReady(true); return }
   const {data,error}=await supabase.from('staff_users').select('role,active').eq('user_id',nextSession.user.id).maybeSingle()
   if(error || !data?.active || data.role!=='admin'){
     setAuthError('Esta cuenta no tiene acceso de administrador.')
     await supabase.auth.signOut()
     setSession(null)
   } else {
     setAuthError('')
     setSession(nextSession)
   }
   setAuthReady(true)
 },[])

 useEffect(()=>{
   if(!supabaseConfigured){ setAuthReady(true); return }
   supabase.auth.getSession().then(({data})=>validateSession(data.session))
   const {data:{subscription}}=supabase.auth.onAuthStateChange((_event,next)=>{setTimeout(()=>validateSession(next),0)})
   return ()=>subscription.unsubscribe()
 },[validateSession])

 const loadData=useCallback(async()=>{
   if(!supabase || !session) return
   setLoading(true)
   const {start,end}=dateBounds(selectedDate)
   const [ordersRes,tablesRes,menuRes,settingsRes]=await Promise.all([
     supabase.from('orders').select(orderSelect).is('deleted_at',null).gte('created_at',start.toISOString()).lt('created_at',end.toISOString()).order('created_at',{ascending:false}),
      supabase.from('table_tabs').select(tableTabSelect).eq('status','closed').is('deleted_at',null).gte('closed_at',start.toISOString()).lt('closed_at',end.toISOString()).order('closed_at',{ascending:false}),
     supabase.from('menu_items').select('*').order('sort_order',{ascending:true}),
     supabase.from('store_settings').select('*').eq('id',1).maybeSingle(),
   ])
   if(ordersRes.data) setOrders(ordersRes.data)
    if(tablesRes.data)setTableHistory(tablesRes.data.map(tableToOrder))
    else if(tablesRes.error)console.error('Error leyendo historial de mesas:',tablesRes.error)
   if(menuRes.data) setMenu(menuRes.data)
   if(settingsRes.data) setSettings(settingsRes.data)
   setLoading(false)
 },[session,selectedDate])

 useEffect(()=>{loadData()},[loadData])
 useEffect(()=>{
   if(!supabase || !session) return
   const channel=supabase.channel('panel-live')
     .on('postgres_changes',{event:'*',schema:'public',table:'orders'},loadData)
      .on('postgres_changes',{event:'*',schema:'public',table:'table_tabs'},loadData)
      .on('postgres_changes',{event:'*',schema:'public',table:'table_tab_items'},loadData)
     .on('postgres_changes',{event:'*',schema:'public',table:'order_items'},loadData)
     .on('postgres_changes',{event:'*',schema:'public',table:'menu_items'},loadData)
     .on('postgres_changes',{event:'*',schema:'public',table:'store_settings'},loadData)
     .subscribe()
   return ()=>{supabase.removeChannel(channel)}
 },[session,loadData])

 const active=useMemo(()=>menu.filter(x=>x.active).length,[menu])
 const visibleOrders=useMemo(()=>[...orders.filter(o=>!o.deleted_at&&(o.payment_method==='pickup'||o.payment_status==='paid'||o.status==='Cancelado')),...tableHistory.filter(o=>!o.deleted_at)].sort((a,b)=>new Date(b.paid_at||b.created_at)-new Date(a.paid_at||a.created_at)),[orders,tableHistory])
 const nav=[['Resumen',LayoutDashboard],['Pedidos',ShoppingBag],['Menú',UtensilsCrossed],['Disponibilidad',Flame],['Repartidores',Truck],['Configuración',Settings]]

 if(!supabaseConfigured) return <SetupMissing app="Panel" />
 if(!authReady) return <div className="auth-screen"><div className="auth-card"><p>Conectando con Supabase…</p></div></div>
 if(!session) return <StaffLogin title="Panel de administración" error={authError} />

 return <div className="admin-shell">
  <aside><div className="logo-wrap"><img src="/logo.jpg" alt="Chi-nito"/><div><b>CHI-NITO</b><span>Panel</span></div></div><nav>{nav.map(([n,I])=><button key={n} onClick={()=>setSection(n)} className={section===n?'active':''}><I size={19}/>{n}</button>)}</nav><div className="aside-foot"><span>Sucursal</span><b>{settings?.store_name||'Chi-nito Centro'}</b><small>Pickup y domicilio</small><button className="logout-btn" onClick={()=>supabase.auth.signOut()}><LogOut size={15}/> Cerrar sesión</button></div></aside>
  <main><header><div><span className="eyebrow">ADMINISTRACIÓN</span><h1>{section}</h1></div><div className="panel-header-actions">{['Resumen','Pedidos'].includes(section)&&<DateNavigator value={selectedDate} onChange={setSelectedDate}/>}<div className="live"><i/> {loading?'Actualizando…':'Supabase conectado'}</div></div></header>
   {section==='Resumen'&&<Dashboard orders={visibleOrders} active={active} settings={settings} setSection={setSection} selectedDate={selectedDate} session={session} onOrderDeleted={loadData}/>} 
   {section==='Pedidos'&&<Orders orders={visibleOrders} onAdvance={advanceOrder} selectedDate={selectedDate} session={session} onOrderDeleted={loadData}/>} 
   {section==='Menú'&&<Menu menu={menu} q={q} setQ={setQ} onToggle={toggleMenu} onSaved={loadData}/>} 
   {section==='Disponibilidad'&&<Availability menu={menu} onToggle={toggleMenu}/>} 
   {section==='Repartidores'&&<DeliveryAdmin/>}
   {section==='Configuración'&&<SettingsPage settings={settings} setSettings={setSettings}/>} 
  </main>
 </div>

 async function advanceOrder(order){
   if(order.delivery_type==='delivery'&&['Listo','En camino'].includes(order.status)){window.alert('Las entregas a domicilio se despachan y cobran desde Cocina.');return}
   if(order.payment_method==='online'&&order.payment_status!=='paid') return
   if(order.status==='Listo'&&order.payment_method==='pickup'&&order.payment_status!=='paid'){window.alert('Este pedido debe cobrarse y entregarse desde Cocina para registrar efectivo/tarjeta, cambio o folio.');return}
   const next=(order.status==='Nuevo'||order.status==='Preparando')?'Listo':order.status==='Listo'?'Entregado':order.status
   if(next===order.status) return
   const {error}=await supabase.from('orders').update({status:next}).eq('id',order.id)
   if(!error) setOrders(prev=>prev.map(o=>o.id===order.id?{...o,status:next}:o))
 }
 async function toggleMenu(item){
   const next=!item.active
   const {error}=await supabase.from('menu_items').update({active:next}).eq('id',item.id)
   if(!error) setMenu(prev=>prev.map(m=>m.id===item.id?{...m,active:next}:m))
 }
}

function DateNavigator({value,onChange}){
 const today=localDateValue()
 const move=(days)=>{const {start}=dateBounds(value);start.setDate(start.getDate()+days);const next=localDateValue(start);if(next<=today)onChange(next)}
 return <div className="date-navigator"><button type="button" onClick={()=>move(-1)} aria-label="Día anterior"><ChevronLeft size={16}/></button><label><CalendarDays size={15}/><input type="date" value={value} max={today} onChange={e=>e.target.value&&onChange(e.target.value)}/></label><button type="button" onClick={()=>move(1)} disabled={value>=today} aria-label="Día siguiente"><ChevronRight size={16}/></button>{value!==today&&<button type="button" className="today" onClick={()=>onChange(today)}>Hoy</button>}</div>
}

// Calendario de la sucursal (Querétaro). No usa ventanas móviles de 24 horas.
const queretaroDate=()=>{
 const parts=new Intl.DateTimeFormat('en-US',{timeZone:'America/Mexico_City',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date())
 const part=(name)=>parts.find(p=>p.type===name)?.value
 return `${part('year')}-${part('month')}-${part('day')}`
}
const queretaroDayBounds=(value)=>{
 const start=new Date(`${value}T00:00:00-06:00`)
 return {start:start.toISOString(),end:new Date(start.getTime()+86400000).toISOString()}
}
const stepCalendarDay=(value,days)=>{
 const [year,month,day]=value.split('-').map(Number)
 return new Date(Date.UTC(year,month-1,day+days)).toISOString().slice(0,10)
}
const withinDay=(timestamp,start,end)=>Boolean(timestamp&&Date.parse(timestamp)>=Date.parse(start)&&Date.parse(timestamp)<Date.parse(end))

function DailyTipsCard({session}){
 const [day,setDay]=useState(queretaroDate)
 const [amount,setAmount]=useState(0)
 const [count,setCount]=useState(0)
 const [busy,setBusy]=useState(true)
 const [error,setError]=useState('')
 const today=queretaroDate()
 const refresh=useCallback(async()=>{
   if(!supabase||!session)return
   const {start,end}=queretaroDayBounds(day)
   // Buscamos por fecha de cobro, incluyendo pedidos creados en días anteriores.
   // created_at sirve de respaldo para pedidos históricos sin sello de pago.
   const selected='id,deleted_at,tip_amount,created_at,paid_at,stripe_paid_at,payment_status,status'
   const [paid,online,legacy,tables]=await Promise.all([
     supabase.from('orders').select(selected).gte('paid_at',start).lt('paid_at',end),
     supabase.from('orders').select(selected).gte('stripe_paid_at',start).lt('stripe_paid_at',end),
     supabase.from('orders').select(selected).gte('created_at',start).lt('created_at',end),
     supabase.from('table_tabs').select('id,tip_amount,closed_at').eq('status','closed').is('deleted_at',null).gte('closed_at',start).lt('closed_at',end),
   ])
   const failure=[paid,online,legacy,tables].find(result=>result.error)
   if(failure){setError('No se pudieron consultar las propinas.');setBusy(false);return}
   const deduplicated=new Map()
   for(const order of [...(paid.data||[]),...(online.data||[]),...(legacy.data||[])])deduplicated.set(order.id,order)
   let total=0,entries=0
   for(const order of deduplicated.values()){
     if(order.deleted_at||order.payment_status!=='paid'||order.status==='Cancelado')continue
     const paymentDate=order.paid_at||order.stripe_paid_at||order.created_at
     if(!withinDay(paymentDate,start,end))continue
     const tip=Number(order.tip_amount||0)
     if(Number.isFinite(tip)&&tip>0){total+=tip;entries++}
   }
   for(const tab of tables.data||[]){
     const tip=Number(tab.tip_amount||0)
     if(Number.isFinite(tip)&&tip>0){total+=tip;entries++}
   }
   setAmount(total)
   setCount(entries)
   setError('')
   setBusy(false)
 },[session,day])
 useEffect(()=>{
   setBusy(true)
   refresh()
 },[refresh])
 useEffect(()=>{
   if(!supabase||!session)return
   const channel=supabase.channel('panel-daily-tips')
     .on('postgres_changes',{event:'*',schema:'public',table:'orders'},refresh)
     .on('postgres_changes',{event:'*',schema:'public',table:'table_tabs'},refresh)
     .subscribe()
   return ()=>{supabase.removeChannel(channel)}
 },[session,refresh])
 return <div className="stat daily-tips-stat">
   <i><Banknote size={23}/></i>
   <div className="daily-tips-heading"><span>Propinas del día</span><div className="daily-tips-nav"><button type="button" aria-label="Ver propinas del día anterior" onClick={()=>setDay(current=>stepCalendarDay(current,-1))}><ChevronLeft size={17}/></button><button type="button" aria-label="Ver propinas del día siguiente" disabled={day>=today} onClick={()=>setDay(current=>stepCalendarDay(current,1))}><ChevronRight size={17}/></button></div></div>
   <strong aria-live="polite">{busy?'…':error?'—':money(amount)}</strong>
   <small>{error||`${dateLabel(day)} · ${count} ${count===1?'pedido con propina':'pedidos con propina'}`}</small>
 </div>
}

// Pagos por Stripe del día calendario de Querétaro (no últimas 24 horas).
// Se utiliza el sello de Stripe; paid_at cubre registros antiguos sin stripe_paid_at.
function DailyStripeCard({session}){
  const [day,setDay]=useState(queretaroDate)
  const [amount,setAmount]=useState(0)
  const [count,setCount]=useState(0)
  const [busy,setBusy]=useState(true)
  const [error,setError]=useState('')
  const today=queretaroDate()
  const refresh=useCallback(async()=>{
    if(!supabase||!session)return
    const {start,end}=queretaroDayBounds(day)
    const fields='id,deleted_at,created_at,paid_at,stripe_paid_at,payment_method,settlement_method,payment_status,status,total,tip_amount,delivery_fee'
    const [stripeResult,legacyResult]=await Promise.all([
      supabase.from('orders').select(fields).eq('payment_status','paid').is('deleted_at',null).gte('stripe_paid_at',start).lt('stripe_paid_at',end),
      supabase.from('orders').select(fields).eq('payment_status','paid').is('deleted_at',null).is('stripe_paid_at',null).gte('paid_at',start).lt('paid_at',end),
    ])
    if(stripeResult.error||legacyResult.error){
      console.error('Error consultando pagos de Stripe:',stripeResult.error||legacyResult.error)
      setError('No se pudieron consultar los pagos en línea.')
      setBusy(false)
      return
    }
    const unique=new Map()
    for(const order of [...(stripeResult.data||[]),...(legacyResult.data||[])])unique.set(order.id,order)
    let total=0,entries=0
    for(const order of unique.values()){
      if(order.deleted_at||order.status==='Cancelado'||order.payment_status!=='paid')continue
      const isOnline=['online','stripe','online_card'].includes(String(order.payment_method||'').toLowerCase())||String(order.settlement_method||'').toLowerCase()==='online'
      if(!isOnline)continue
      const chargedAt=order.stripe_paid_at||order.paid_at
      if(!withinDay(chargedAt,start,end))continue
      const charged=orderPaidTotal(order)
      if(!Number.isFinite(charged)||charged<0)continue
      total+=charged
      entries++
    }
    setAmount(total)
    setCount(entries)
    setError('')
    setBusy(false)
  },[session,day])
  useEffect(()=>{setBusy(true);refresh()},[refresh])
  useEffect(()=>{
    if(!supabase||!session)return
    const channel=supabase.channel('panel-daily-stripe')
      .on('postgres_changes',{event:'*',schema:'public',table:'orders'},refresh)
      .subscribe()
    return ()=>{supabase.removeChannel(channel)}
  },[session,refresh])
  return <div className="stat daily-tips-stat daily-stripe-stat">
    <i><CreditCard size={23}/></i>
    <div className="daily-tips-heading"><span>Pagos en Stripe del día</span><div className="daily-tips-nav"><button type="button" aria-label="Ver pagos de Stripe del día anterior" onClick={()=>setDay(current=>stepCalendarDay(current,-1))}><ChevronLeft size={17}/></button><button type="button" aria-label="Ver pagos de Stripe del día siguiente" disabled={day>=today} onClick={()=>setDay(current=>stepCalendarDay(current,1))}><ChevronRight size={17}/></button></div></div>
    <strong aria-live="polite">{busy?'…':error?'—':money(amount)}</strong>
    <small>{error||`${dateLabel(day)} · ${count} ${count===1?'pago en línea':'pagos en línea'} · incluye propinas y envíos`}</small>
  </div>
}

// Cobros efectivamente registrados por día calendario de Querétaro.
// Terminal física es settlement_method=card; no se mezcla con Stripe/online.
const recordedPaymentMethod=order=>{
  const settled=String(order.settlement_method||'').toLowerCase()
  if(settled==='cash'||settled==='card')return settled
  if(settled==='online')return 'online'
  const payment=String(order.payment_method||'').toLowerCase()
  if(['online','stripe','online_card'].includes(payment))return 'online'
  if(['cash','efectivo'].includes(payment))return 'cash'
  if(['card','terminal','pos'].includes(payment))return 'card'
  if(order.delivery_type==='delivery'){
    if(order.requested_payment==='cash')return 'cash'
    if(order.requested_payment==='terminal')return 'card'
  }
  return null
}

function DailySettlementCard({session,method}){
  const [day,setDay]=useState(queretaroDate)
  const [amount,setAmount]=useState(0)
  const [count,setCount]=useState(0)
  const [busy,setBusy]=useState(true)
  const [error,setError]=useState('')
  const today=queretaroDate()
  const isCash=method==='cash'
  const label=isCash?'Efectivo del día':'Terminal del día'
  const refresh=useCallback(async()=>{
    if(!supabase||!session)return
    const {start,end}=queretaroDayBounds(day)
    const fields='id,deleted_at,created_at,paid_at,delivered_at,payment_method,settlement_method,requested_payment,delivery_type,payment_status,status,total,tip_amount,delivery_fee'
    // Cobros con fecha registrada. Para registros antiguos sin paid_at,
    // delivered_at es el respaldo; no se usa created_at como fecha de cobro.
    const [paid,delivered,tables]=await Promise.all([
      supabase.from('orders').select(fields).eq('payment_status','paid').is('deleted_at',null).gte('paid_at',start).lt('paid_at',end),
      supabase.from('orders').select(fields).eq('payment_status','paid').is('deleted_at',null).is('paid_at',null).gte('delivered_at',start).lt('delivered_at',end),
      supabase.from('table_tabs').select('id,deleted_at,status,closed_at,payment_method,total,tip_amount').eq('status','closed').is('deleted_at',null).gte('closed_at',start).lt('closed_at',end),
    ])
    const failed=[paid,delivered,tables].find(result=>result.error)
    if(failed){
      console.error('Error consultando cobros del día:',failed.error)
      setError('No se pudieron consultar los cobros.')
      setBusy(false)
      return
    }
    const unique=new Map()
    for(const order of [...(paid.data||[]),...(delivered.data||[])])unique.set(order.id,order)
    let total=0,entries=0
    for(const order of unique.values()){
      if(order.deleted_at||order.status==='Cancelado'||order.payment_status!=='paid'||recordedPaymentMethod(order)!==method)continue
      const when=order.paid_at||order.delivered_at
      if(!withinDay(when,start,end))continue
      const value=orderPaidTotal(order)
      if(!Number.isFinite(value)||value<0)continue
      total+=value;entries++
    }
    for(const tab of tables.data||[]){
      if(tab.deleted_at||String(tab.payment_method||'').toLowerCase()!==method||!withinDay(tab.closed_at,start,end))continue
      const value=Number(tab.total||0)+Number(tab.tip_amount||0)
      if(!Number.isFinite(value)||value<0)continue
      total+=value;entries++
    }
    setAmount(total)
    setCount(entries)
    setError('')
    setBusy(false)
  },[session,day,method])
  useEffect(()=>{setBusy(true);refresh()},[refresh])
  useEffect(()=>{
    if(!supabase||!session)return
    const channel=supabase.channel(`panel-daily-${method}`)
      .on('postgres_changes',{event:'*',schema:'public',table:'orders'},refresh)
      .on('postgres_changes',{event:'*',schema:'public',table:'table_tabs'},refresh)
      .subscribe()
    return ()=>{supabase.removeChannel(channel)}
  },[session,method,refresh])
  return <div className={`stat daily-tips-stat daily-settlement-stat ${isCash?'daily-cash-stat':'daily-terminal-stat'}`}>
    <i>{isCash?<Banknote size={23}/>:<CreditCard size={23}/>}</i>
    <div className="daily-tips-heading"><span>{label}</span><div className="daily-tips-nav"><button type="button" aria-label={`Ver ${label} anterior`} onClick={()=>setDay(current=>stepCalendarDay(current,-1))}><ChevronLeft size={17}/></button><button type="button" aria-label={`Ver ${label} siguiente`} disabled={day>=today} onClick={()=>setDay(current=>stepCalendarDay(current,1))}><ChevronRight size={17}/></button></div></div>
    <strong aria-live="polite">{busy?'…':error?'—':money(amount)}</strong>
    <small>{error||`${dateLabel(day)} · ${count} ${count===1?'cobro':'cobros'} · mostrador, mesas y domicilios`}</small>
  </div>
}

function Dashboard({orders,active,settings,setSection,selectedDate,session,onOrderDeleted}){
 const [selected,setSelected]=useState(null)
 const validOrders=orders.filter(o=>o.status!=='Cancelado'&&(o.payment_method==='pickup'||o.payment_status==='paid'))
 const sales=validOrders.reduce((s,o)=>s+Number(o.total||0),0)
 const avg=validOrders.length?sales/validOrders.length:0
 const pending=validOrders.filter(o=>o.status!=='Entregado').length
 return <>
 <section className="stats"><Stat icon={ShoppingBag} label="Pedidos del día" value={validOrders.length} note={`${pending} activos`}/><Stat icon={BarChart3} label="Venta del día" value={money(sales)} note={`Ticket prom. ${money(avg)}`}/><Stat icon={Clock3} label="Pedidos pendientes" value={pending} note="Pickup"/><Stat icon={PackageOpen} label="Productos activos" value={active} note="Disponibles ahora"/><DailyTipsCard session={session}/><DailyStripeCard session={session}/><DailySettlementCard session={session} method="cash"/><DailySettlementCard session={session} method="card"/></section>
 <div className="selected-day-caption"><CalendarDays size={15}/><span>{dateLabel(selectedDate)}</span></div><div className="two-col"><section className="card"><div className="card-head"><div><span className="eyebrow">HISTORIAL DEL DÍA</span><h2>Pedidos recientes</h2></div><button onClick={()=>setSection('Pedidos')}>Ver todos</button></div>{orders.slice(0,6).map(o=><OrderRow key={o.id} o={o} onClick={()=>setSelected(o)}/>)}</section>
 <section className="card accent"><span className="eyebrow">OPERACIÓN</span><h2>{settings?.store_open?'Todo listo para recibir pedidos':'Tienda marcada como cerrada'}</h2><p>Cliente, Panel y Kitchen Mode comparten la misma operación en Supabase.</p><div className="mini-status"><CheckCircle2/><div><b>{settings?.store_open?'Tienda abierta':'Tienda cerrada'}</b><span>{settings?.opening_time||'11:00 a.m.'} – {settings?.closing_time||'9:00 p.m.'}</span></div></div><div className="mini-status"><Flame/><div><b>Cocina conectable</b><span>Pedidos sincronizados por Realtime</span></div></div></section></div>
 {selected&&<PanelOrderDetails order={selected} onClose={()=>setSelected(null)} onDeleted={async()=>{setSelected(null);await onOrderDeleted?.()}}/>}
 </>
}
function Stat({icon:I,label,value,note}){return <div className="stat"><i><I/></i><span>{label}</span><strong>{value}</strong><small>{note}</small></div>}
function OrderRow({o,onClick}){return <div className={`order-row ${onClick?'clickable':''}`} onClick={onClick}><div><b>{o.order_number}</b><span>{orderPlace(o)}</span></div><p>{itemSummary(o)}</p><span>{o.delivery_type==='delivery'?`${deliveryOrigin(o)} · ${o.delivery_zone}`:o.is_table_order?`Mesa ${o.table_number}`:pickupShort(o.pickup_label)}</span><strong>{money(orderPaidTotal(o))}</strong><em className={`status ${o.status.toLowerCase()}`}>{o.status}</em></div>}

function Orders({orders,onAdvance,selectedDate,onOrderDeleted}){
 const [selected,setSelected]=useState(null)
 const initialRange=useMemo(()=>monthRangeFor(selectedDate),[selectedDate])
 const [rangeFrom,setRangeFrom]=useState(initialRange.from)
 const [rangeTo,setRangeTo]=useState(initialRange.to)
 const [exporting,setExporting]=useState('')
 const [exportError,setExportError]=useState('')

 useEffect(()=>{if(selected)setSelected(current=>orders.find(o=>o.id===current.id)||current)},[orders])
 useEffect(()=>{setRangeFrom(initialRange.from);setRangeTo(initialRange.to);setExportError('')},[initialRange.from,initialRange.to])

 const loadExportData=async()=>{
   setExportError('')
   try{return await exportRangeOrders(rangeFrom,rangeTo)}
   catch(error){setExportError(error?.message||'No se pudo preparar la descarga.');throw error}
 }

 const downloadKpi=async()=>{
   setExporting('kpi')
   try{
     const sales=await loadExportData()
     const gross=sales.reduce((sum,o)=>sum+orderSubtotal(o)+Number(o.rain_delivery_fee||0),0)
     const rainFees=sales.reduce((sum,o)=>sum+Number(o.rain_delivery_fee||0),0)
     const firstOrderDiscount=sales.reduce((sum,o)=>sum+Number(o.first_order_discount||0),0)
     const cashback=sales.reduce((sum,o)=>sum+Number(o.cashback_used||0),0)
     const net=sales.reduce((sum,o)=>sum+Number(o.total||0),0)
     const units=sales.reduce((sum,o)=>sum+(o.order_items||[]).reduce((acc,item)=>acc+Number(item.quantity||1),0),0)
     const avg=sales.length?net/sales.length:0
     const uniqueCustomers=new Set(sales.map(o=>String(o.customer_phone||o.customer_name||'').trim().toLowerCase()).filter(Boolean)).size
     const online=sales.filter(o=>o.payment_method==='online')
     const cash=sales.filter(o=>o.settlement_method==='cash')
     const card=sales.filter(o=>o.settlement_method==='card')
     const pickupPending=sales.filter(o=>o.payment_method==='pickup'&&!o.settlement_method)
     const statusCount=sales.reduce((acc,o)=>{acc[o.status]=(acc[o.status]||0)+1;return acc},{})
     const products=new Map()
     for(const order of sales){
       for(const item of (order.order_items||[])){
         const name=item.name||'Producto'
         const qty=Number(item.quantity||1)
         const revenue=Number(item.unit_price||0)*qty
         const current=products.get(name)||{qty:0,revenue:0}
         current.qty+=qty;current.revenue+=revenue;products.set(name,current)
       }
     }
     const productRows=[...products.entries()].sort((a,b)=>b[1].qty-a[1].qty)
     const rows=[
       ['KPI','Valor'],
       ['Periodo',exportPeriodLabel(rangeFrom,rangeTo)],
       ['Pedidos vendidos',sales.length],
       ['Venta bruta antes de descuentos',csvNumber(gross)],
       ['Envíos con lluvia cobrados',csvNumber(rainFees)],
       ['Regalo primer pedido aplicado',csvNumber(firstOrderDiscount)],
       ['Cashback aplicado',csvNumber(cashback)],
       ['Venta neta (sin propinas ni envíos)',csvNumber(net)],
       ['Envíos a domicilio',csvNumber(sales.reduce((sum,o)=>sum+Number(o.delivery_fee||0),0))],
       ['Propinas',csvNumber(sales.reduce((sum,o)=>sum+Number(o.tip_amount||0),0))],
       ['Ticket promedio',csvNumber(avg)],
       ['Unidades vendidas',units],
       ['Clientes únicos',uniqueCustomers],
       ['Pedidos pago en línea',online.length],
       ['Venta pago en línea',csvNumber(online.reduce((sum,o)=>sum+Number(o.total||0),0))],
       ['Pedidos pagados en efectivo',cash.length],
       ['Venta en efectivo',csvNumber(cash.reduce((sum,o)=>sum+Number(o.total||0),0))],
       ['Pedidos pagados con tarjeta',card.length],
       ['Venta con tarjeta',csvNumber(card.reduce((sum,o)=>sum+Number(o.total||0),0))],
       ['Pedidos al recoger aún sin método registrado',pickupPending.length],
       ['Pedidos nuevos',statusCount.Nuevo||0],
       ['Pedidos preparando',statusCount.Preparando||0],
       ['Pedidos listos',statusCount.Listo||0],
       ['Pedidos entregados',statusCount.Entregado||0],
       [],
       ['PRODUCTOS VENDIDOS','Unidades','Importe antes de descuentos'],
       ...productRows.map(([name,data])=>[name,data.qty,csvNumber(data.revenue)])
     ]
     downloadCsv(`chinito-kpi-${exportStamp(rangeFrom,rangeTo)}.csv`,rows)
   }catch{}finally{setExporting('')}
 }

 const downloadRecords=async()=>{
   setExporting('records')
   try{
     const sales=await loadExportData()
     const rows=[[
       'Pedido','Fecha','Hora','Cliente','Teléfono','Pickup','Método de pago','Estado de pago','Estado del pedido','Subtotal','Envío con lluvia','Regalo primer pedido','Cashback','Total consumo','Propina','Total pagado','Mesa','Unidades','Productos','Modalidad','Colonia','Dirección','Envío domicilio','Repartidor'
     ]]
     for(const o of sales){
       const created=new Date(o.created_at)
       const units=(o.order_items||[]).reduce((sum,item)=>sum+Number(item.quantity||1),0)
       const products=(o.order_items||[]).map(item=>{
         const details=[item.base_name?`Base: ${item.base_name}`:'',Array.isArray(item.guisados)&&item.guisados.length?`Guisados: ${item.guisados.join(' / ')}`:'',item.variant||'',Array.isArray(item.extras)&&item.extras.length?`Extras: ${item.extras.map(e=>`${Number(e.quantity||1)>1?`${e.quantity}x `:''}${e.name}`).join(' / ')}`:''].filter(Boolean).join(' | ')
         return `${Number(item.quantity||1)}x ${item.name}${details?` (${details})`:''}`
       }).join(' ; ')
       rows.push([
         o.order_number,
         created.toLocaleDateString('es-MX'),
         created.toLocaleTimeString('es-MX',{hour:'2-digit',minute:'2-digit'}),
         orderPlace(o),o.customer_phone||'',o.pickup_label||'',paymentLabel(o),o.payment_status==='paid'?'Pagado':'Pendiente',o.status,
         csvNumber(orderSubtotal(o)),csvNumber(o.rain_delivery_fee),csvNumber(o.first_order_discount),csvNumber(o.cashback_used),csvNumber(o.total),csvNumber(o.tip_amount),csvNumber(orderPaidTotal(o)),o.is_table_order?o.table_number:'',units,products,deliveryOrigin(o),o.delivery_zone||'',o.delivery_address?`${o.delivery_address.street||''} ${o.delivery_address.exterior_number||''}, int ${o.delivery_address.interior_number||''}, CP ${o.delivery_address.postal_code||''}, ${o.delivery_address.references||''}`:'',csvNumber(o.delivery_fee),o.courier_name||''
       ])
     }
     downloadCsv(`chinito-registros-${exportStamp(rangeFrom,rangeTo)}.csv`,rows)
   }catch{}finally{setExporting('')}
 }

 return <>
  <section className="card">
   <div className="card-head orders-card-head"><div><span className="eyebrow">MOSTRADOR Y MESAS</span><h2>Pedidos · {dateLabel(selectedDate)}</h2></div></div>
   <div className="orders-export-tools">
    <div className="export-range"><label><span>Desde</span><input type="date" value={rangeFrom} onChange={e=>setRangeFrom(e.target.value)}/></label><label><span>Hasta</span><input type="date" value={rangeTo} onChange={e=>setRangeTo(e.target.value)}/></label></div>
    <div className="export-buttons"><button type="button" onClick={downloadKpi} disabled={Boolean(exporting)}><Download size={16}/>{exporting==='kpi'?'Preparando KPI…':'Descargar KPI'}</button><button type="button" className="primary" onClick={downloadRecords} disabled={Boolean(exporting)}><Download size={16}/>{exporting==='records'?'Preparando registros…':'Descargar registros completos'}</button></div>
   </div>
   <p className="export-hint">Las descargas incluyen las ventas válidas del periodo seleccionado y excluyen pedidos cancelados o pagos en línea no confirmados.</p>
   {exportError&&<p className="export-error">{exportError}</p>}
   <div className="table-head"><span>Pedido</span><span>Contenido</span><span>Hora</span><span>Total</span><span>Estado</span></div>{orders.map(o=><div className="order-row clickable" key={o.id} onClick={()=>setSelected(o)}><div><b>{o.order_number}</b><span>{o.customer_name}</span></div><p>{itemSummary(o)}</p><span>{pickupShort(o.pickup_label)}</span><strong>{money(o.total)}</strong><em className={`status ${o.status.toLowerCase()}`}>{o.status}</em></div>)}{!orders.length&&<p className="hint">No hay pedidos registrados en este día.</p>}<p className="hint">Haz clic en un pedido para ver todos sus detalles.</p>
  </section>
  {selected&&<PanelOrderDetails order={selected} onClose={()=>setSelected(null)} onAdvance={async()=>{await onAdvance(selected);setSelected(null)}} onDeleted={async()=>{setSelected(null);await onOrderDeleted?.()}}/>}
 </>
}

function PanelOrderDetails({order,onClose,onAdvance,onDeleted}){
 const [deleteDialog,setDeleteDialog]=useState(false)
 const [deleteCode,setDeleteCode]=useState('')
 const [deleteBusy,setDeleteBusy]=useState(false)
 const [deleteError,setDeleteError]=useState('')
 const softDelete=async(event)=>{
  event.preventDefault()
  if(deleteBusy)return
  setDeleteBusy(true)
  setDeleteError('')
  try{
   const {data,error}=await supabase.rpc('panel_soft_delete_order',{
    p_order_id:order.is_table_order?order.raw_table_id:order.id,
    p_is_table:!!order.is_table_order,
    p_code:deleteCode.trim()
   })
   if(error)throw error
   if(!data)throw new Error('No se pudo ocultar el pedido.')
   setDeleteDialog(false)
   await onDeleted?.()
  }catch(error){setDeleteError(error?.message||'No se pudo eliminar el pedido.')}
  finally{setDeleteBusy(false)}
 }
 const subtotal=orderSubtotal(order)
 const canAdvance=Boolean(onAdvance)&&!['Entregado','Cancelado','En camino'].includes(order.status)&&!(order.delivery_type==='delivery'&&order.status==='Listo')
 return <div className="panel-order-detail-overlay" onMouseDown={onClose}>
  <section className="panel-order-detail-modal" onMouseDown={e=>e.stopPropagation()}>
   <header><div><span className="eyebrow">{order.order_number}</span><h2>{orderPlace(order)}</h2><p>{order.is_table_order?'Consumo en mesa':`${order.customer_phone||'Sin teléfono'} · ${pickupShort(order.pickup_label)}`}</p></div><button onClick={onClose}><X size={20}/></button></header>
   <div className="panel-order-detail-body">
    {order.delivery_type==='delivery'&&<section><h3>{deliveryOrigin(order)}</h3><p>{order.delivery_zone} · {order.delivery_address?.street} {order.delivery_address?.exterior_number}, Int. {order.delivery_address?.interior_number||'—'}, CP {order.delivery_address?.postal_code}</p><p>Referencias: {order.delivery_address?.references||'Sin referencias'}</p><p>Repartidor: {order.courier_name||'Por asignar'} · {order.courier_phone||''}</p><p>Método: {paymentLabel(order)}</p></section>}<div className="panel-order-meta"><div><span>Estado</span><b>{order.status}</b></div><div><span>Pago</span><b>{paymentLabel(order)}</b></div><div><span>Fecha</span><b>{new Date(order.paid_at||order.created_at).toLocaleString('es-MX')}</b></div></div>{order.payment_status==='paid'&&order.settlement_method&&<section className="panel-payment-record"><h3>Pago registrado</h3><div className="panel-payment-record-grid"><div><span>Método</span><b>{paymentLabel(order)}</b></div>{order.settlement_method==='cash'&&<><div><span>Recibido</span><b>{money(order.cash_received)}</b></div><div><span>Cambio</span><b>{money(order.change_due)}</b></div></>}{order.settlement_method==='card'&&<div><span>Folio tarjeta</span><b>{order.card_folio||'Sin folio'}</b></div>}{Number(order.tip_amount||0)>0&&<div><span>Propina</span><b>{money(order.tip_amount)}</b></div>}</div></section>}
    {trackedAppOrder(order)&&<section className="panel-timing-section"><h3>Tiempos de atención</h3><div className="panel-timing-grid"><div><span>Hasta Enterado</span><b>{durationLabel(durationSeconds(order.created_at,order.kitchen_acknowledged_at))}</b>{order.kitchen_acknowledged_at&&<small>{new Date(order.kitchen_acknowledged_at).toLocaleTimeString('es-MX')}</small>}</div><div><span>Tiempo total hasta Entregado</span><b>{durationLabel(durationSeconds(order.created_at,order.delivered_at))}</b>{order.delivered_at&&<small>{new Date(order.delivered_at).toLocaleTimeString('es-MX')}</small>}</div></div></section>}
    <section><h3>Productos</h3><div className="panel-detail-items">{(order.order_items||[]).map((item,index)=><div className="panel-detail-item" key={item.id||index}><div><b>{item.quantity>1?`${item.quantity} × `:''}{item.name}</b>{item.base_name&&<span>Base: {item.base_name}</span>}{Array.isArray(item.guisados)&&item.guisados.length>0&&<span>Guisados: {item.guisados.join(' · ')}</span>}{item.variant&&<span>{item.variant}</span>}{Array.isArray(item.extras)&&item.extras.length>0&&<span>Extras: {item.extras.map(e=>`${Number(e.quantity||1)>1?`${e.quantity}× `:''}${e.name}`).join(', ')}</span>}</div><strong>{money(Number(item.unit_price||0)*Number(item.quantity||1))}</strong></div>)}</div></section>
    <section className="panel-order-totals"><h3>Desglose</h3><div><span>Subtotal</span><b>{money(subtotal)}</b></div>{Number(order.rain_delivery_fee||0)>0&&<div><span>Envío con lluvia</span><b>+{money(order.rain_delivery_fee)}</b></div>}{Number(order.first_order_discount||0)>0&&<div className="discount"><span>Regalo primer pedido</span><b>−{money(order.first_order_discount)}</b></div>}{Number(order.cashback_used||0)>0&&<div className="discount"><span>Cashback</span><b>−{money(order.cashback_used)}</b></div>}{order.delivery_type==='delivery'&&<div><span>Envío {order.delivery_zone}</span><b>+{money(order.delivery_fee)}</b></div>}<div className="total"><span>Total consumo</span><b>{money(order.total)}</b></div>{Number(order.tip_amount||0)>0&&<div><span>Propina</span><b>+{money(order.tip_amount)}</b></div>}<div className="total"><span>Total pagado</span><b>{money(orderPaidTotal(order))}</b></div></section>
   </div>
   <footer><button onClick={onClose}>Cerrar</button>{(order.payment_status==='paid'||order.status==='Entregado')&&<button className="ticket-reprint-button" onClick={()=>printSaleTicket(order)}><Printer size={16}/> Reimprimir ticket de venta</button>}{<button type="button" className="order-soft-delete-button" onClick={()=>{setDeleteCode('');setDeleteError('');setDeleteDialog(true)}}><Trash2 size={16}/> Eliminar pedido</button>}{canAdvance&&<button className="primary" onClick={onAdvance}>{order.status==='Listo'&&order.payment_method==='pickup'&&order.payment_status!=='paid'?'Cobrar desde Cocina':order.status==='Listo'?'Marcar entregado':'Marcar listo'}</button>}</footer>
  </section>
  {deleteDialog&&<div className="panel-delete-overlay" onMouseDown={e=>e.stopPropagation()}>
   <form className="panel-delete-dialog" role="dialog" aria-modal="true" aria-labelledby="delete-order-title" onSubmit={softDelete}>
    <div className="panel-delete-head"><Trash2 size={21}/><h3 id="delete-order-title">Eliminar pedido {order.order_number}</h3></div>
    <p>Este pedido desaparecerá del Panel, estadísticas y reportes. El registro permanecerá en Supabase para poder restaurarlo si fue un error.</p>
    <label>Código de autorización<input type="password" inputMode="numeric" autoComplete="off" maxLength={6} value={deleteCode} onChange={e=>setDeleteCode(e.target.value)} placeholder="Código de 6 dígitos" required autoFocus/></label>
    {deleteError&&<p className="panel-delete-error" role="alert">{deleteError}</p>}
    <div className="panel-delete-actions"><button type="button" disabled={deleteBusy} onClick={()=>setDeleteDialog(false)}>Cancelar</button><button type="submit" disabled={deleteBusy||deleteCode.length!==6}>{deleteBusy?'Eliminando…':'Confirmar eliminación'}</button></div>
   </form>
  </div>}
 </div>
}

const DEFAULT_IMAGES={Base:'/img/product/arroz-frito.jpg',Guisado:'/img/product/orange-chicken.jpg',Bebida:'/img/product/refresco.jpg',Complemento:'/img/product/chinito-bites.jpg',Extra:'/img/product/arroz-frito.jpg'}
const EDIT_CATEGORIES=['Base','Guisado','Bebida','Complemento','Extra']
const editableDefaults=(item=null)=>({
  name:item?.name||'',category:item?.category||'Base',price:String(item?.price??0),
  description:item?.description||'',weight:item?.metadata?.weight||(item?.category==='Extra'?'125 g':''),image:item?.image||'',active:item?.active??true,
  sort_order:String(item?.sort_order??0),
  sell_by_volume:item?.metadata?.sell_by_volume??(Number(item?.metadata?.half_price)>0&&Number(item?.metadata?.liter_price)>0),
  half_price:item?.metadata?.half_price == null?'':String(item.metadata.half_price),
  liter_price:item?.metadata?.liter_price == null?'':String(item.metadata.liter_price),
  max_guisados:item?.metadata?.max_guisados??({ 'chi-nito-1':1,'chi-nito-2':2,'chi-nito-3':3 }[item?.slug]||1),
})
const slugify=(text)=>text.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'').slice(0,70)

function Menu({menu,q,setQ,onToggle,onSaved}){
 const [editing,setEditing]=useState(undefined)
 const [categoryFilter,setCategoryFilter]=useState('Todas')
 const visible=menu.filter(m=>(categoryFilter==='Todas'||m.category===categoryFilter)&&`${m.name} ${m.description||''}`.toLowerCase().includes(q.toLowerCase()))
 return <section className="card menu-management">
   <div className="card-head menu-manager-head"><div><span className="eyebrow">CATÁLOGO SUPABASE</span><h2>Menú</h2><p className="hint">Edita nombres, precios, descripciones, imágenes, orden y disponibilidad.</p></div><button className="primary menu-new-btn" onClick={()=>setEditing(null)}><Plus size={16}/> Nuevo producto</button></div>
   <div className="menu-filterbar"><div className="search"><Search size={18}/><input value={q} onChange={e=>setQ(e.target.value)} placeholder="Buscar producto..."/></div><select aria-label="Filtrar categoría" value={categoryFilter} onChange={e=>setCategoryFilter(e.target.value)}>{['Todas','Chi-nito',...EDIT_CATEGORIES].map(c=><option key={c}>{c}</option>)}</select></div>
   <div className="menu-grid">{visible.map(m=><article className="menu-card" key={m.id}>
     <div className="food-icon">{m.image?<img src={m.image} alt=""/>:'🥡'}</div>
     <div className="menu-card-copy"><small>{m.category}</small><h3>{m.name}</h3>{m.description&&<p title={m.description}>{m.description}</p>}{Number(m.price)>0&&<strong>{money(m.price)}</strong>}{m.category==='Guisado'&&m.metadata?.sell_by_volume!==false&&Number(m.metadata?.half_price)>0&&<small>½ L {money(m.metadata.half_price)} · 1 L {money(m.metadata.liter_price)}</small>}</div>
     <div className="menu-card-actions"><button className="edit-menu-btn" onClick={()=>setEditing(m)} aria-label={`Editar ${m.name}`} title="Editar"><Pencil size={17}/></button><button onClick={()=>onToggle(m)} title={m.active?'Agotar':'Activar'} aria-label={`${m.active?'Agotar':'Activar'} ${m.name}`} className={m.active?'on':''}>{m.active?<ToggleRight/>:<ToggleLeft/>}</button></div>
   </article>)}</div>
   {!visible.length&&<p className="hint">No hay productos con ese filtro.</p>}
   {editing!==undefined&&<MenuEditor key={editing?.id||'new'} item={editing} menu={menu} onClose={()=>setEditing(undefined)} onSaved={async()=>{setEditing(undefined);await onSaved()}}/>}
 </section>
}

function MenuEditor({item,menu,onClose,onSaved}){
 const [draft,setDraft]=useState(()=>editableDefaults(item))
 const [file,setFile]=useState(null)
 const [preview,setPreview]=useState(item?.image||'')
 const [busy,setBusy]=useState(false)
 const [error,setError]=useState('')
 const isBowl=item?.category==='Chi-nito'
 const category=isBowl?'Chi-nito':draft.category
 const update=(field,value)=>setDraft(prev=>({...prev,[field]:value}))
 const onFile=(event)=>{
   const next=event.target.files?.[0]||null
   if(!next){setFile(null);setPreview(item?.image||'');return}
   if(!['image/jpeg','image/png','image/webp'].includes(next.type)||next.size>5*1024*1024){setError('Usa JPG, PNG o WebP de máximo 5 MB.');setFile(null);setPreview(item?.image||'');event.target.value='';return}
   setError('');setFile(next)
   const reader=new FileReader();reader.onload=()=>setPreview(String(reader.result||''));reader.readAsDataURL(next)
 }
 const remove=async()=>{
   if(!item?.id||busy)return
   const confirmed=window.confirm(`¿Eliminar "${item.name}" del menú?\n\nEsta acción no se puede deshacer.`)
   if(!confirmed)return
   setError('')
   setBusy(true)
   try{
     const {error:deleteError}=await supabase.from('menu_items').delete().eq('id',item.id)
     if(deleteError)throw deleteError
     await onSaved()
   }catch(err){
     setError(err?.message||'No se pudo eliminar el producto.')
   }finally{
     setBusy(false)
   }
 }
 const save=async(event)=>{
   event.preventDefault();setError('')
   const name=draft.name.trim(),slug=item?.slug||slugify(name)
   if(!name||!slug){setError('Escribe un nombre válido.');return}
   const price=Number(draft.price)
   if(!Number.isFinite(price)||price<0){setError('El precio no es válido.');return}
   let half=0,liter=0
   if(category==='Guisado'&&draft.sell_by_volume){
     half=Number(draft.half_price);liter=Number(draft.liter_price)
     if(!Number.isFinite(half)||half<=0||!Number.isFinite(liter)||liter<=0){setError('Ingresa precios válidos para medio litro y litro.');return}
   }
   if(!item&&menu.some(m=>m.slug===slug)){setError('Ya existe un producto con ese nombre. Modifica su nombre o edita el existente.');return}
   setBusy(true)
   try{
     let image=item?.image||DEFAULT_IMAGES[category]||null
     if(file){
       const ext=file.type==='image/png'?'png':file.type==='image/webp'?'webp':'jpg'
       const imagePath=`${slug}/${crypto.randomUUID()}.${ext}`
       const uploaded=await supabase.storage.from('chinito-menu').upload(imagePath,file,{contentType:file.type,cacheControl:'3600',upsert:false})
       if(uploaded.error)throw uploaded.error
       image=supabase.storage.from('chinito-menu').getPublicUrl(imagePath).data.publicUrl
     }
     const meta={...(item?.metadata||{})}
     if(category==='Guisado'){
       meta.sell_by_volume=Boolean(draft.sell_by_volume)
       meta.half_price=draft.sell_by_volume?half:null
       meta.liter_price=draft.sell_by_volume?liter:null
     }
     if(category==='Chi-nito')meta.max_guisados=Number(draft.max_guisados)||1
     if(category==='Extra')meta.weight=draft.weight.trim()
     const payload={name,category,price,image,description:draft.description.trim()||null,active:Boolean(draft.active),sort_order:Number(draft.sort_order)||0,metadata:meta}
     const result=item?await supabase.from('menu_items').update(payload).eq('id',item.id).select('id').single():await supabase.from('menu_items').insert({...payload,slug}).select('id').single()
     if(result.error)throw result.error
     await onSaved()
   }catch(err){setError(err.message||'No se pudo guardar el producto.')}finally{setBusy(false)}
 }
 return <div className="menu-dialog-overlay" onMouseDown={e=>{if(e.target===e.currentTarget&&!busy)onClose()}}>
   <div className="menu-dialog" role="dialog" aria-modal="true" aria-label={item?`Editar ${item.name}`:'Agregar producto'}>
    <div className="menu-dialog-head"><div><span className="eyebrow">ADMINISTRACIÓN DE MENÚ</span><h2>{item?'Editar producto':'Nuevo producto'}</h2></div><button type="button" onClick={onClose} disabled={busy} aria-label="Cerrar"><X size={20}/></button></div>
    <form onSubmit={save} className="menu-editor-form">
     <label>Nombre<input required maxLength={110} value={draft.name} onChange={e=>update('name',e.target.value)} placeholder="Nombre en el menú"/></label>
     <label>Categoría<select required disabled={isBowl} value={category} onChange={e=>update('category',e.target.value)}>{isBowl&&<option value="Chi-nito">Chi-nito</option>}{EDIT_CATEGORIES.map(c=><option key={c} value={c}>{c}</option>)}</select></label>
     <label className="menu-field-wide">Descripción<textarea rows={3} maxLength={600} value={draft.description} onChange={e=>update('description',e.target.value)} placeholder="Ingredientes, porciones y descripción del producto"/></label>
     {category==='Extra'&&<label>Porción o presentación<input maxLength={50} value={draft.weight} onChange={e=>update('weight',e.target.value)} placeholder="125 g"/></label>}
     {category==='Chi-nito'&&<label>Máximo de guisados<select value={draft.max_guisados} onChange={e=>update('max_guisados',Number(e.target.value))}>{[1,2,3].map(n=><option value={n} key={n}>{n}</option>)}</select></label>}
     {category!=='Guisado'&&<label>{category==='Base'?'Recargo por esta base (MXN)':'Precio (MXN)'}<input type="number" inputMode="decimal" min="0" step="0.01" required value={draft.price} onChange={e=>update('price',e.target.value)}/></label>}
     {category==='Guisado'&&<><label>Recargo por elegir este guisado en un Chi-nito (MXN)<input type="number" inputMode="decimal" min="0" step="0.01" value={draft.price} onChange={e=>update('price',e.target.value)}/></label>
       <label className="menu-field-wide menu-volume-toggle"><input type="checkbox" checked={Boolean(draft.sell_by_volume)} onChange={e=>update('sell_by_volume',e.target.checked)}/><span>¿Se vende también por ½ litro y 1 litro?</span></label>
       {draft.sell_by_volume&&<><label>Precio de ½ litro (MXN)<input type="number" required min="0.01" step="0.01" value={draft.half_price} onChange={e=>update('half_price',e.target.value)}/></label><label>Precio de 1 litro (MXN)<input type="number" required min="0.01" step="0.01" value={draft.liter_price} onChange={e=>update('liter_price',e.target.value)}/></label></>}
     </>}
     <label>Orden de aparición<input type="number" step="1" value={draft.sort_order} onChange={e=>update('sort_order',e.target.value)}/></label>
     <label className="menu-field-wide menu-volume-toggle"><input type="checkbox" checked={Boolean(draft.active)} onChange={e=>update('active',e.target.checked)}/><span>Producto disponible en la app</span></label>
     <div className="menu-field-wide menu-image-upload"><div className="menu-image-preview">{preview?<img src={preview} alt="Imagen del producto"/>:<ImagePlus size={32}/>}</div><div><b>Imagen del producto</b><p className="hint">Opcional. Si no subes otra, se conserva la imagen actual. JPG/PNG/WebP, máximo 5 MB.</p><input type="file" accept="image/jpeg,image/png,image/webp" onChange={onFile}/>{file&&<small>{file.name}</small>}</div></div>
     {error&&<p className="menu-editor-error menu-field-wide" role="alert">{error}</p>}
     <div className="menu-field-wide menu-editor-actions">
      {item&&<button type="button" className="menu-delete-btn" onClick={remove} disabled={busy}><Trash2 size={16}/> {busy?'Procesando…':'Eliminar producto'}</button>}
      <div className="menu-editor-actions-main"><button type="button" onClick={onClose} disabled={busy}>Cancelar</button><button type="submit" className="primary" disabled={busy}>{busy?'Guardando…':item?'Guardar cambios':'Agregar producto'}</button></div>
     </div>
    </form>
   </div>
 </div>
}

function Availability({menu,onToggle}){return <section className="card"><div className="card-head"><div><span className="eyebrow">CONTROL RÁPIDO</span><h2>Disponibilidad</h2></div></div><p className="lead">Activa o agota productos al instante. El cambio se refleja en la app del cliente.</p><div className="availability">{menu.map(m=><button key={m.id} onClick={()=>onToggle(m)} className={m.active?'available':'sold'}><span>{m.active?'●':'○'}</span><div><b>{m.name}</b><small>{m.category}</small></div><em>{m.active?'Disponible':'Agotado'}</em></button>)}</div></section>}

const WEEK_DAYS=['Domingo','Lunes','Martes','Miércoles','Jueves','Viernes','Sábado']
const DEFAULT_WEEKLY_HOURS={0:{open:true,start:'13:00',end:'20:00'},1:{open:false,start:'13:00',end:'20:00'},2:{open:true,start:'13:00',end:'20:00'},3:{open:true,start:'13:00',end:'20:00'},4:{open:true,start:'13:00',end:'20:00'},5:{open:true,start:'13:00',end:'20:00'},6:{open:true,start:'13:00',end:'20:00'}}
function SettingsPage({settings,setSettings}){
 const [draft,setDraft]=useState(settings||{})
 const [busy,setBusy]=useState(false),[error,setError]=useState(''),[saved,setSaved]=useState(false)
 useEffect(()=>{if(settings)setDraft(settings)},[settings])
 const hours={...DEFAULT_WEEKLY_HOURS,...draft.weekly_hours}
 const changeDay=(index,patch)=>setDraft(d=>({...d,weekly_hours:{...DEFAULT_WEEKLY_HOURS,...d.weekly_hours,[index]:{...hours[index],...patch}}}))
 const save=async()=>{
  setError('');setSaved(false)
  const minimum=Number(draft.minimum_order_amount??200)
  if(!Number.isFinite(minimum)||minimum<0){setError('El pedido mínimo debe ser un importe válido.');return}
  for(let i=0;i<7;i++){const h=hours[i];if(h.open&&(!h.start||!h.end||h.start>=h.end)){setError(`Revisa el horario de ${WEEK_DAYS[i]}.`);return}}
  setBusy(true)
  const {data,error:e}=await supabase.from('store_settings').update({store_name:draft.store_name,store_open:draft.store_open,pickup_enabled:draft.pickup_enabled,minimum_order_amount:minimum,weekly_hours:hours}).eq('id',1).select().single()
  if(e)setError(e.message);else{setSettings(data);setSaved(true)}
  setBusy(false)
 }
 return <div className="settings-weekly-layout">
  <section className="card"><span className="eyebrow">SUCURSAL</span><h2>Datos generales</h2><label>Nombre<input value={draft.store_name||''} onChange={e=>setDraft({...draft,store_name:e.target.value})}/></label><label>Pedido mínimo ($ MXN, solo productos)<input type="number" min="0" step="0.01" value={draft.minimum_order_amount??200} onChange={e=>setDraft({...draft,minimum_order_amount:e.target.value})}/></label><p className="hint">El envío y la propina no cuentan para alcanzar el mínimo.</p></section>
  <section className="card"><span className="eyebrow">OPERACIÓN</span><h2>Estado de la tienda</h2><button className={`setting-toggle ${draft.store_open?'enabled':''}`} onClick={()=>setDraft({...draft,store_open:!draft.store_open})}><div><b>Tienda {draft.store_open?'abierta':'cerrada'}</b><span>Interruptor general de recepción de pedidos inmediatos</span></div>{draft.store_open?<ToggleRight/>:<ToggleLeft/>}</button><button className={`setting-toggle ${draft.pickup_enabled?'enabled':''}`} onClick={()=>setDraft({...draft,pickup_enabled:!draft.pickup_enabled})}><div><b>Pickup {draft.pickup_enabled?'habilitado':'deshabilitado'}</b><span>Disponibilidad para recoger en sucursal</span></div>{draft.pickup_enabled?<ToggleRight/>:<ToggleLeft/>}</button></section>
  <section className="card settings-hours-card"><span className="eyebrow">HORARIOS</span><h2>Horario semanal</h2><p className="hint">Configura de domingo a sábado. Los días cerrados no aparecerán como opción programada.</p>{WEEK_DAYS.map((day,index)=>{const h=hours[index];return <div className="weekly-hour-row" key={day}><label className="weekly-hour-day"><input type="checkbox" checked={!!h.open} onChange={e=>changeDay(index,{open:e.target.checked})}/><b>{day}</b></label><div className="weekly-hour-times"><input type="time" value={h.start} disabled={!h.open} onChange={e=>changeDay(index,{start:e.target.value})}/><span>a</span><input type="time" value={h.end} disabled={!h.open} onChange={e=>changeDay(index,{end:e.target.value})}/></div><small>{h.open?'Abierto':'No abre'}</small></div>})}</section>
  <div className="settings-save-bar"><button className="primary" disabled={busy} onClick={save}>{busy?'Guardando…':'Guardar configuración'}</button>{saved&&<p>Configuración guardada.</p>}{error&&<p className="auth-error">{error}</p>}</div>
 </div>
}

function StaffLogin({title,error}){
 const [email,setEmail]=useState(''); const [password,setPassword]=useState(''); const [busy,setBusy]=useState(false); const [message,setMessage]=useState(error||'')
 useEffect(()=>setMessage(error||''),[error])
 const login=async(e)=>{e.preventDefault();setBusy(true);setMessage('');const {error:loginError}=await supabase.auth.signInWithPassword({email,password});if(loginError)setMessage(loginError.message);setBusy(false)}
 return <div className="auth-screen"><form className="auth-card" onSubmit={login}><img src="/logo.jpg" alt="Chi-nito"/><span className="eyebrow">ACCESO DE PERSONAL</span><h1>{title}</h1><label>Correo<input type="email" required value={email} onChange={e=>setEmail(e.target.value)}/></label><label>Contraseña<input type="password" required value={password} onChange={e=>setPassword(e.target.value)}/></label>{message&&<p className="auth-error">{message}</p>}<button className="primary auth-submit" disabled={busy}>{busy?'Entrando…':'Iniciar sesión'}</button></form></div>
}
function SetupMissing({app}){return <div className="auth-screen"><div className="auth-card"><img src="/logo.jpg" alt="Chi-nito"/><h1>{app}</h1><p>Faltan <b>VITE_SUPABASE_URL</b> y <b>VITE_SUPABASE_ANON_KEY</b> en Vercel.</p></div></div>}

function DeliveryAdmin(){
 const [zones,setZones]=useState([]),[couriers,setCouriers]=useState([]),[zoneName,setZoneName]=useState(''),[zoneFee,setZoneFee]=useState(''),[courierName,setCourierName]=useState(''),[courierPhone,setCourierPhone]=useState(''),[orders,setOrders]=useState([]),[date,setDate]=useState(()=>new Date().toLocaleDateString('en-CA')),[error,setError]=useState('')
 const refresh=async()=>{const [z,c,o]=await Promise.all([supabase.from('delivery_zones').select('*').order('name'),supabase.from('delivery_couriers').select('*').order('name'),supabase.from('orders').select('id,order_number,delivery_zone,delivery_fee,courier_id,courier_name,routed_at,delivered_at,status').eq('delivery_type','delivery').is('deleted_at',null).not('courier_id','is',null)]);if(z.data)setZones(z.data);if(c.data)setCouriers(c.data);if(o.data)setOrders(o.data)}
 useEffect(()=>{refresh()},[])
 const saveZone=async(z)=>{const {error:e}=await supabase.from('delivery_zones').update({fee:Number(z.fee),active:z.active}).eq('id',z.id);if(e)setError(e.message);else refresh()}
 const addZone=async()=>{if(!zoneName.trim()||Number(zoneFee)<0)return;const {error:e}=await supabase.from('delivery_zones').insert({name:zoneName.trim(),fee:Number(zoneFee)});if(e)setError(e.message);else{setZoneName('');setZoneFee('');refresh()}}
 const addCourier=async()=>{if(!courierName.trim()||!courierPhone.trim())return;const {error:e}=await supabase.from('delivery_couriers').insert({name:courierName.trim(),phone:courierPhone.trim()});if(e)setError(e.message);else{setCourierName('');setCourierPhone('');refresh()}}
 const day=orders.filter(o=>o.routed_at&&new Intl.DateTimeFormat('en-CA',{timeZone:'America/Mexico_City',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(o.routed_at))===date&&o.status!=='Cancelado')
 return <div className="delivery-admin"><section className="card"><h2>Tarifas por colonia</h2>{zones.map(z=><div className="delivery-admin-row" key={z.id}><b>{z.name}</b><input type="number" min="0" value={z.fee} onChange={e=>setZones(prev=>prev.map(x=>x.id===z.id?{...x,fee:e.target.value}:x))}/><label><input type="checkbox" checked={z.active} onChange={e=>setZones(prev=>prev.map(x=>x.id===z.id?{...x,active:e.target.checked}:x))}/> Activa</label><button onClick={()=>saveZone(z)}>Guardar</button></div>)}<h3>Agregar colonia</h3><input placeholder="Colonia" value={zoneName} onChange={e=>setZoneName(e.target.value)}/><input type="number" min="0" placeholder="Envío $" value={zoneFee} onChange={e=>setZoneFee(e.target.value)}/><button className="primary" onClick={addZone}>Agregar</button></section><section className="card"><h2>Repartidores</h2>{couriers.map(c=><div className="delivery-admin-row" key={c.id}><input value={c.name} onChange={e=>setCouriers(prev=>prev.map(x=>x.id===c.id?{...x,name:e.target.value}:x))}/><input value={c.phone} onChange={e=>setCouriers(prev=>prev.map(x=>x.id===c.id?{...x,phone:e.target.value}:x))}/><label><input type="checkbox" checked={c.active} onChange={e=>setCouriers(prev=>prev.map(x=>x.id===c.id?{...x,active:e.target.checked}:x))}/> Activo</label><button onClick={async()=>{const {error:e}=await supabase.from('delivery_couriers').update({name:c.name,phone:c.phone,active:c.active}).eq('id',c.id);if(e)setError(e.message);else refresh()}}>Guardar</button></div>)}<h3>Agregar repartidor</h3><input placeholder="Nombre" value={courierName} onChange={e=>setCourierName(e.target.value)}/><input placeholder="Teléfono" value={courierPhone} onChange={e=>setCourierPhone(e.target.value)}/><button className="primary" onClick={addCourier}>Agregar</button></section><section className="card"><h2>Envíos por repartidor y día</h2><label>Fecha<input type="date" value={date} onChange={e=>setDate(e.target.value)}/></label>{couriers.map(c=>{const records=day.filter(o=>o.courier_id===c.id);return <div key={c.id}><h3>{c.name} · {records.length} envíos · ${records.reduce((n,o)=>n+Number(o.delivery_fee||0),0).toFixed(2)}</h3>{records.map(o=><p key={o.id}>{o.order_number} · {o.delivery_zone} · ${Number(o.delivery_fee||0).toFixed(2)}</p>)}</div>})}<p>Los envíos están separados de ventas y propinas.</p></section>{error&&<p>{error}</p>}</div>
}
