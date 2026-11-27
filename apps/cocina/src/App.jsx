import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Banknote, Check, ChefHat, Clock3, CloudRain, CreditCard, Eye, Flame, LogOut, Minus, Phone, Plus, Printer, RotateCcw, ShoppingBag, Truck, UtensilsCrossed, UserRound, X } from 'lucide-react'
import { supabase, supabaseConfigured } from './supabase'

const orderSelect='delivery_type,delivery_address,delivery_zone,delivery_fee,requested_payment,courier_id,courier_name,courier_phone,routed_at,id,order_number,customer_name,customer_phone,pickup_label,payment_method,payment_status,settlement_method,total,status,cashback_used,first_order_discount,rain_delivery_fee,tip_amount,cash_received,change_due,card_folio,paid_at,kitchen_acknowledged_at,delivered_at,order_source,created_at,order_items(id,item_type,name,quantity,unit_price,base_name,guisados,extras,variant)'
const tableItemSelect='id,batch_id,item_type,catalog_slug,name,quantity,unit_price,base_name,guisados,extras,variant,created_at'
const tableTabSelect=`id,table_number,status,total,tip_amount,payment_method,cash_received,change_due,card_folio,opened_at,closed_at,updated_at,table_tab_items(${tableItemSelect})`
const activeStatuses=['Nuevo','Preparando','Listo','En camino']
const isAppOrder=order=>order?.order_source!=='staff'
const orderKind=order=>order?.delivery_type==='delivery'?'delivery':isAppOrder(order)?'pickup':'counter'
const orderKindLabel=order=>orderKind(order)==='delivery'?(order.order_source==='staff'?'DOMICILIO · MOSTRADOR':'A DOMICILIO'):orderKind(order)==='pickup'?'PICKUP · APP':'MOSTRADOR · RÁPIDO'
const elapsedSeconds=(from,to)=>from?Math.max(0,Math.floor((new Date(to).getTime()-new Date(from).getTime())/1000)):0
const elapsedLabel=seconds=>{
 const hours=Math.floor(seconds/3600),minutes=Math.floor(seconds%3600/60),secs=seconds%60
 return `${hours?`${String(hours).padStart(2,'0')}:`:''}${String(minutes).padStart(2,'0')}:${String(secs).padStart(2,'0')}`
}

const PICKUP_DAY_INDEX={domingo:0,lunes:1,martes:2,'miércoles':3,miercoles:3,jueves:4,viernes:5,'sábado':6,sabado:6}
const isScheduledPickup=(label='')=>/^(?:(?:Mañana|Domingo|Lunes|Martes|Miércoles|Miercoles|Jueves|Viernes|Sábado|Sabado)\s*·\s*)?\d{2}:\d{2}$/i.test(String(label||'').trim())
const displayPickupLabel=(label='')=>String(label||'').replace(/Lo antes posible\s*·\s*20[–-]30 min/i,'Lo antes posible · 10–15 min')
const scheduledPickupAt=(order)=>{
  if(!isScheduledPickup(order?.pickup_label))return null
  const raw=String(order.pickup_label||'').trim()
  const prefixMatch=raw.match(/^([^·]+)\s*·\s*/i)
  const prefix=prefixMatch?.[1]?.trim().toLocaleLowerCase('es-MX')||''
  const time=prefixMatch?raw.slice(prefixMatch[0].length):raw
  const [hours,minutes]=time.split(':').map(Number)
  const scheduled=new Date(order.created_at)
  scheduled.setHours(hours,minutes,0,0)

  if(prefix==='mañana'){
    scheduled.setDate(scheduled.getDate()+1)
  }else if(prefix&&Object.prototype.hasOwnProperty.call(PICKUP_DAY_INDEX,prefix)){
    const target=PICKUP_DAY_INDEX[prefix]
    const current=scheduled.getDay()
    let daysAhead=(target-current+7)%7
    if(daysAhead===0&&scheduled.getTime()<=new Date(order.created_at).getTime())daysAhead=7
    scheduled.setDate(scheduled.getDate()+daysAhead)
  }
  return scheduled
}
const minutesUntilPickup=(order,now=Date.now())=>{
  const scheduled=scheduledPickupAt(order)
  return scheduled?Math.ceil((scheduled.getTime()-now)/60000):null
}
const isWaitingScheduledOrder=(order,now=Date.now())=>{
  if(order?.status==='Listo'||!isScheduledPickup(order?.pickup_label))return false
  const scheduled=scheduledPickupAt(order)
  return Boolean(scheduled&&scheduled.getTime()-now>(order?.delivery_type==='delivery'?25:15)*60*1000)
}


const RECEIPT_COLS=36
const thermalPlain=value=>String(value??'')
  .normalize('NFD')
  .replace(/[\u0300-\u036f]/g,'')
  .replace(/[“”]/g,'"')
  .replace(/[‘’]/g,"'")
  .replace(/·/g,'-')
  .replace(/…/g,'...')
  .replace(/[^\x20-\x7E\n]/g,'')
const escapeHtml=value=>String(value??'').replace(/[&<>\"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','\"':'&quot;',"'":'&#039;'}[c]))
const thermalWrap=(value,width=RECEIPT_COLS)=>{
  const text=thermalPlain(value).replace(/\s+/g,' ').trim()
  if(!text)return []
  const words=text.split(' '),lines=[]
  let line=''
  for(const word of words){
    if(word.length>width){
      if(line){lines.push(line);line=''}
      for(let i=0;i<word.length;i+=width)lines.push(word.slice(i,i+width))
    }else if(!line)line=word
    else if(line.length+1+word.length<=width)line+=` ${word}`
    else{lines.push(line);line=word}
  }
  if(line)lines.push(line)
  return lines
}
const thermalCenter=value=>{
  const text=thermalPlain(value).trim().slice(0,RECEIPT_COLS)
  return `${' '.repeat(Math.max(0,Math.floor((RECEIPT_COLS-text.length)/2)))}${text}`
}
const thermalRule=(char='-')=>char.repeat(RECEIPT_COLS)
const thermalPair=(left,right)=>{
  const l=thermalPlain(left).trim(),r=thermalPlain(right).trim()
  if(!r)return thermalWrap(l)
  if(l.length+r.length+1<=RECEIPT_COLS)return [`${l}${' '.repeat(RECEIPT_COLS-l.length-r.length)}${r}`]
  return [...thermalWrap(l),...thermalWrap(r).map(x=>x.padStart(RECEIPT_COLS))]
}
const thermalMoney=value=>`$${Number(value||0).toLocaleString('es-MX',{minimumFractionDigits:2,maximumFractionDigits:2})}`
const thermalDate=value=>new Date(value).toLocaleString('es-MX',{day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit'})
const paymentLabel=order=>{
  const settled=String(order?.settlement_method||'').toLowerCase()
  if(settled==='cash')return 'Efectivo'
  if(settled==='card')return 'Tarjeta'
  if(settled==='online')return 'Tarjeta en linea'
  if(order?.requested_payment==='cash')return 'Efectivo al recibir'
  if(order?.requested_payment==='terminal')return 'Terminal al recibir'
  const method=String(order?.payment_method||'').toLowerCase()
  if(['card','stripe','online','online_card'].includes(method))return 'Tarjeta en linea'
  if(['cash','efectivo'].includes(method))return 'Efectivo'
  if(['terminal','pos'].includes(method))return 'Terminal'
  if(method==='pickup')return 'Pago al recoger'
  return method?method:'No especificado'
}
const paymentStatusLabel=order=>order?.payment_status==='paid'?'PAGADO':'PENDIENTE'
const orderSubtotal=order=>Math.max(0,Number(order?.total||0)+Number(order?.cashback_used||0)+Number(order?.first_order_discount||0)-Number(order?.rain_delivery_fee||0))

function kitchenProductLines(order){
  const lines=[]
  for(const item of (order.order_items||[])){
    const qty=Math.max(1,Number(item.quantity||1))
    lines.push(...thermalWrap(`${qty}x ${item.name||'Producto'}`))
    if(item.base_name)lines.push(...thermalWrap(`  BASE: ${item.base_name}`))
    if(item.variant)lines.push(...thermalWrap(`  ${item.variant}`))
    if(Array.isArray(item.guisados)&&item.guisados.length){
      lines.push(...thermalWrap('  GUISADOS:'))
      item.guisados.forEach(g=>lines.push(...thermalWrap(`    - ${g}`)))
    }
    if(Array.isArray(item.extras)&&item.extras.length){
      lines.push(...thermalWrap('  EXTRAS:'))
      item.extras.forEach(extra=>{
        const extraQty=Math.max(1,Number(extra?.quantity||1))
        lines.push(...thermalWrap(`    - ${extraQty>1?`${extraQty}x `:''}${extra?.name||'Extra'}`))
      })
    }
    lines.push(thermalRule('-'))
  }
  return lines
}

function saleProductLines(order){
  const lines=[]
  for(const item of (order.order_items||[])){
    const qty=Math.max(1,Number(item.quantity||1))
    const unit=Number(item.unit_price||0)
    lines.push(...thermalPair(`${qty}x ${item.name||'Producto'}`,thermalMoney(unit*qty)))
    if(item.base_name)lines.push(...thermalWrap(`  Base: ${item.base_name}`))
    if(item.variant)lines.push(...thermalWrap(`  ${item.variant}`))
    if(Array.isArray(item.guisados)&&item.guisados.length)lines.push(...thermalWrap(`  Guisados: ${item.guisados.join(', ')}`))
    if(Array.isArray(item.extras)&&item.extras.length){
      const extras=item.extras.map(extra=>`${Number(extra?.quantity||1)>1?`${extra.quantity}x `:''}${extra?.name||'Extra'}`).join(', ')
      lines.push(...thermalWrap(`  Extras: ${extras}`))
    }
  }
  return lines
}

const thermalStyles=`
  @page{margin:2mm 3mm 5mm}
  html,body{margin:0!important;padding:0!important;background:#fff!important;color:#000!important}
  body{font-family:"Courier New",Courier,monospace!important}
  .receipt{box-sizing:border-box!important;width:70mm!important;max-width:70mm!important;margin:0!important;padding:0!important}
  .ticket-line{display:block!important;box-sizing:border-box!important;width:100%!important;min-height:3.3mm!important;margin:0!important;padding:0!important;white-space:pre-wrap!important;word-break:normal!important;overflow-wrap:break-word!important;font-family:"Courier New",Courier,monospace!important;font-size:8.2pt!important;line-height:1.25!important;font-weight:600!important;letter-spacing:0!important;color:#000!important;clear:both!important;break-inside:avoid!important}
  .ticket-line.blank{height:3.3mm!important;min-height:3.3mm!important}
  @media print{
    html,body{width:auto!important;max-width:none!important}
    .receipt{width:70mm!important;max-width:70mm!important}
    body{-webkit-print-color-adjust:exact!important;print-color-adjust:exact!important}
  }
`

function reserveThermalPrint(){
  return window.open('','_blank','width=480,height=820')
}

function openThermalPrint(order,lines,title,options={}){
  const popup=Object.prototype.hasOwnProperty.call(options,'popup')?options.popup:window.open('','_blank','width=480,height=820')
  if(!popup){window.alert('La cuenta se guardó, pero el navegador bloqueó la ventana de impresión. Permite ventanas emergentes para Cocina.');return}
  const htmlLines=lines.map(line=>line.length?`<div class="ticket-line">${escapeHtml(line)}</div>`:'<div class="ticket-line blank">&nbsp;</div>').join('')
  popup.document.open()
  popup.document.write(`<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(title)} ${escapeHtml(order.order_number||'')}</title><style>${thermalStyles}</style></head><body><main class="receipt">${htmlLines}</main><script>window.onload=()=>setTimeout(()=>{window.print();window.onafterprint=()=>window.close()},350)<\/script></body></html>`)
  popup.document.close()
}

function printKitchenTicket(order){
  const lines=[
    thermalCenter('CHI-NITO'),
    thermalCenter('TICKET COCINA'),
    thermalRule('='),
    ...thermalWrap(`PEDIDO: ${order.order_number||''}`),
    ...thermalWrap(order.delivery_type==='delivery'?`DOMICILIO: ${formatDeliveryAddress(order.delivery_address)}`:`PICKUP: ${displayPickupLabel(order.pickup_label)||'Lo antes posible'}`),
    ...(order.delivery_type==='delivery'?thermalWrap(`ZONA: ${order.delivery_zone||''}`):[]),
    ...thermalWrap(`HORA PEDIDO: ${new Date(order.created_at).toLocaleTimeString('es-MX',{hour:'2-digit',minute:'2-digit'})}`),
    thermalRule('='),
    ...kitchenProductLines(order),
    '', '', ''
  ]
  openThermalPrint(order,lines,'Ticket cocina')
}

function printSaleTicket(order,popup=null){
  const lines=[
    thermalCenter('CHI-NITO'),
    thermalCenter('TICKET DE VENTA'),
    thermalRule('='),
    ...thermalWrap(`PEDIDO: ${order.order_number||''}`),
    ...thermalWrap(`FECHA: ${thermalDate(order.paid_at||order.created_at)}`),
    ...thermalWrap(`CLIENTE: ${order.customer_name||'Mostrador'}`)
  ]
  if(order.customer_phone)lines.push(...thermalWrap(`TEL: ${order.customer_phone}`))
  if(order.delivery_type==='delivery'&&order.order_source==='staff')lines.push(...thermalWrap('ORIGEN: MOSTRADOR'))
  lines.push(
    ...thermalWrap(order.delivery_type==='delivery'?`DOMICILIO: ${formatDeliveryAddress(order.delivery_address)}`:`PICKUP: ${displayPickupLabel(order.pickup_label)||'Lo antes posible'}`),
    ...thermalWrap(`PAGO: ${paymentLabel(order)} - ${paymentStatusLabel(order)}`),
    thermalRule('='),
    ...saleProductLines(order),
    thermalRule('='),
    ...thermalPair('SUBTOTAL',thermalMoney(orderSubtotal(order)))
  )
  if(order.delivery_type==='delivery'){lines.push(...thermalWrap(`ZONA: ${order.delivery_zone||''}`));lines.push(...thermalPair('ENVIO',thermalMoney(order.delivery_fee)));if(order.courier_name)lines.push(...thermalWrap(`REPARTIDOR: ${order.courier_name}`))}
  if(Number(order.rain_delivery_fee||0)>0)lines.push(...thermalPair('ENVIO CON LLUVIA',`+${thermalMoney(order.rain_delivery_fee)}`))
  if(Number(order.first_order_discount||0)>0)lines.push(...thermalPair('REGALO PRIMER PEDIDO',`-${thermalMoney(order.first_order_discount)}`))
  if(Number(order.cashback_used||0)>0)lines.push(...thermalPair('CASHBACK',`-${thermalMoney(order.cashback_used)}`))
  lines.push(...thermalPair('TOTAL CONSUMO',thermalMoney(order.total)))
   if(Number(order.tip_amount||0)>0)lines.push(...thermalPair('PROPINA',`+${thermalMoney(order.tip_amount)}`))
   lines.push(...thermalPair('TOTAL PAGADO',thermalMoney(Number(order.total||0)+Number(order.tip_amount||0)+Number(order.delivery_fee||0))))
  if(order.settlement_method==='cash'){
    lines.push(...thermalPair('RECIBIDO',thermalMoney(order.cash_received)))
    lines.push(...thermalPair('CAMBIO',thermalMoney(order.change_due)))
  }else if(order.settlement_method==='card'&&order.card_folio){
    lines.push(...thermalWrap(`FOLIO TARJETA: ${order.card_folio}`))
  }
  lines.push(
    thermalRule('='),
    '',
    thermalCenter('GRACIAS POR SU COMPRA'),
    thermalCenter('ESTE TICKET NO ES COMPROBANTE FISCAL'),
    '', '', ''
  )
  openThermalPrint(order,lines,'Ticket de venta',popup?{popup}:{})
}

function printOrderPreBill(order){
  const lines=[
    thermalCenter('CHI-NITO'),
    thermalCenter('TICKET POR COBRAR'),
    thermalRule('='),
    ...thermalWrap(`PEDIDO: ${order.order_number||''}`),
    ...thermalWrap(`FECHA: ${thermalDate(order.created_at)}`),
    ...thermalWrap(`CLIENTE: ${order.customer_name||'Mostrador'}`)
  ]
  if(order.customer_phone)lines.push(...thermalWrap(`TEL: ${order.customer_phone}`))
  if(order.delivery_type==='delivery'&&order.order_source==='staff')lines.push(...thermalWrap('ORIGEN: MOSTRADOR'))
  lines.push(
    ...thermalWrap(order.delivery_type==='delivery'?`DOMICILIO: ${formatDeliveryAddress(order.delivery_address)}`:`PICKUP: ${displayPickupLabel(order.pickup_label)||'Lo antes posible'}`),
    thermalRule('='),
    ...saleProductLines(order),
    thermalRule('='),
    ...thermalPair('SUBTOTAL',thermalMoney(orderSubtotal(order)))
  )
  if(order.delivery_type==='delivery'){lines.push(...thermalWrap(`ZONA: ${order.delivery_zone||''}`));lines.push(...thermalPair('ENVIO',thermalMoney(order.delivery_fee)));if(order.courier_name)lines.push(...thermalWrap(`REPARTIDOR: ${order.courier_name}`))}
  if(Number(order.rain_delivery_fee||0)>0)lines.push(...thermalPair('ENVIO CON LLUVIA',`+${thermalMoney(order.rain_delivery_fee)}`))
  if(Number(order.first_order_discount||0)>0)lines.push(...thermalPair('REGALO PRIMER PEDIDO',`-${thermalMoney(order.first_order_discount)}`))
  if(Number(order.cashback_used||0)>0)lines.push(...thermalPair('CASHBACK',`-${thermalMoney(order.cashback_used)}`))
  lines.push(
    ...(Number(order.tip_amount||0)>0?thermalPair('PROPINA',thermalMoney(order.tip_amount)):[]),
    ...thermalPair('TOTAL A PAGAR',thermalMoney(Number(order.total||0)+Number(order.tip_amount||0)+Number(order.delivery_fee||0))),
    thermalRule('='),
    '', '', ''
  )
  openThermalPrint(order,lines,'Ticket por cobrar')
}



function printTableDraftKitchenTicket(tableNumber,cart,openedAt){
  const lines=[
    thermalCenter('CHI-NITO'),
    thermalCenter('COMANDA MESA'),
    thermalRule('='),
    ...thermalWrap(`MESA: ${tableNumber}`),
    ...thermalWrap(`HORA: ${new Date().toLocaleTimeString('es-MX',{hour:'2-digit',minute:'2-digit'})}`),
    ...(openedAt?thermalWrap(`CUENTA ABIERTA: ${thermalDate(openedAt)}`):[]),
    thermalRule('=')
  ]
  for(const row of cart){
    const qty=Math.max(1,Number(row?.payload?.quantity||1))
    lines.push(...thermalWrap(`${qty}x ${row.label||'Producto'}`))
    if(row.detail)lines.push(...thermalWrap(`  ${row.detail}`))
    lines.push(thermalRule('-'))
  }
  lines.push('','','')
  openThermalPrint({order_number:`Mesa ${tableNumber}`},lines,'Comanda mesa')
}

function printTableKitchenTicket(tableNumber,items,openedAt,popup){
  const lines=[
    thermalCenter('CHI-NITO'),
    thermalCenter('COMANDA MESA'),
    thermalRule('='),
    ...thermalWrap(`MESA: ${tableNumber}`),
    ...thermalWrap(`HORA: ${new Date().toLocaleTimeString('es-MX',{hour:'2-digit',minute:'2-digit'})}`),
    ...(openedAt?thermalWrap(`CUENTA ABIERTA: ${thermalDate(openedAt)}`):[]),
    thermalRule('='),
    ...kitchenProductLines({order_items:items}),
    '', '', ''
  ]
  openThermalPrint({order_number:`Mesa ${tableNumber}`},lines,'Comanda mesa',{popup})
}

function printTablePreBill(tab){
  const lines=[
    thermalCenter('CHI-NITO'),
    thermalCenter('CUENTA MESA'),
    thermalCenter('POR PAGAR'),
    thermalRule('='),
    ...thermalWrap(`MESA: ${tab.table_number}`),
    ...thermalWrap(`APERTURA: ${thermalDate(tab.opened_at)}`),
    ...thermalWrap(`IMPRESO: ${thermalDate(new Date().toISOString())}`),
    thermalRule('='),
    ...saleProductLines({order_items:tab.table_tab_items||[]}),
    thermalRule('='),
    ...thermalPair('TOTAL A PAGAR',thermalMoney(tab.total)),
    thermalRule('='),
    '',
    thermalCenter('GRACIAS'),
    '', '', ''
  ]
  openThermalPrint({order_number:`Mesa ${tab.table_number}`},lines,'Cuenta mesa')
}

function printTableSaleTicket(tab,popup){
  const method=tab.payment_method==='cash'?'Efectivo':'Tarjeta'
  const lines=[
    thermalCenter('CHI-NITO'),
    thermalCenter('TICKET DE VENTA'),
    thermalRule('='),
    ...thermalWrap(`MESA: ${tab.table_number}`),
    ...thermalWrap(`APERTURA: ${thermalDate(tab.opened_at)}`),
    ...thermalWrap(`COBRO: ${thermalDate(tab.closed_at||new Date().toISOString())}`),
    ...thermalWrap(`PAGO: ${method}`),
    thermalRule('='),
    ...saleProductLines({order_items:tab.table_tab_items||[]}),
    thermalRule('='),
    ...thermalPair('TOTAL CONSUMO',thermalMoney(tab.total))
  ]
  if(Number(tab.tip_amount||0)>0)lines.push(...thermalPair('PROPINA',`+${thermalMoney(tab.tip_amount)}`))
  lines.push(...thermalPair('TOTAL PAGADO',thermalMoney(Number(tab.total||0)+Number(tab.tip_amount||0))))
  if(tab.payment_method==='cash'){
    lines.push(...thermalPair('RECIBIDO',thermalMoney(tab.cash_received)))
    lines.push(...thermalPair('CAMBIO',thermalMoney(tab.change_due)))
  }else if(tab.card_folio){
    lines.push(...thermalWrap(`FOLIO TARJETA: ${tab.card_folio}`))
  }
  lines.push(thermalRule('='),'',thermalCenter('GRACIAS POR SU COMPRA'),thermalCenter('ESTE TICKET NO ES COMPROBANTE FISCAL'),'','','')
  openThermalPrint({order_number:`Mesa ${tab.table_number}`},lines,'Ticket de venta',{popup})
}

export default function App(){
 const [orders,setOrders]=useState([])
 const [menu,setMenu]=useState([])
 const [session,setSession]=useState(null)
 const [authReady,setAuthReady]=useState(false)
 const [authError,setAuthError]=useState('')
 const [loading,setLoading]=useState(false)
 const [newOrderOpen,setNewOrderOpen]=useState(false)
 const [scheduledOpen,setScheduledOpen]=useState(false)
 const [tablesVisible,setTablesVisible]=useState(false)
 const [tableTabs,setTableTabs]=useState([])
 const [tablesError,setTablesError]=useState('')
 const [selectedTable,setSelectedTable]=useState(null)
 const [detailOrder,setDetailOrder]=useState(null)
 const [paymentOrder,setPaymentOrder]=useState(null)
 const [routeOrder,setRouteOrder]=useState(null)
 const [deliveryComplete,setDeliveryComplete]=useState(null)
 const [couriers,setCouriers]=useState([])
 const [clock,setClock]=useState(()=>Date.now())
 const [realtimeState,setRealtimeState]=useState(typeof navigator!=='undefined'&&!navigator.onLine?'offline':'connecting')
 const [lastSyncAt,setLastSyncAt]=useState(null)
 const [syncError,setSyncError]=useState('')
 const loadRequestRef=useRef(0)
 const [soundChoice,setSoundChoice]=useState(null)
 const audioContextRef=useRef(null)

 const validateSession=useCallback(async(nextSession)=>{
   if(!nextSession || !supabase){setSession(null);setAuthReady(true);return}
   const {data,error}=await supabase.from('staff_users').select('role,active').eq('user_id',nextSession.user.id).maybeSingle()
   if(error || !data?.active || !['admin','kitchen'].includes(data.role)){
     setAuthError('Esta cuenta no tiene acceso a Cocina.')
     await supabase.auth.signOut()
     setSession(null)
   }else{
     setAuthError('')
     setSession(nextSession)
   }
   setAuthReady(true)
 },[])

 useEffect(()=>{
   if(!supabaseConfigured){setAuthReady(true);return}
   supabase.auth.getSession().then(({data})=>validateSession(data.session))
   const {data:{subscription}}=supabase.auth.onAuthStateChange((_event,next)=>{setTimeout(()=>validateSession(next),0)})
   return ()=>subscription.unsubscribe()
 },[validateSession])

 const loadOrders=useCallback(async({silent=false}={})=>{
   if(!supabase || !session)return false
   const requestId=++loadRequestRef.current
   if(!silent)setLoading(true)
   try{
     const {data,error}=await supabase.from('orders').select(orderSelect).in('status',activeStatuses).or('payment_method.eq.pickup,payment_status.eq.paid').order('created_at',{ascending:true})
     if(error)throw error
     if(requestId!==loadRequestRef.current)return false
     const nextOrders=data||[]
     setOrders(nextOrders)
     setDetailOrder(current=>current?nextOrders.find(o=>String(o.id)===String(current.id))||current:current)
     setLastSyncAt(new Date())
     setSyncError('')
     return true
   }catch(error){
     if(requestId===loadRequestRef.current){
       console.error('Kitchen orders load error',error)
       setSyncError('No se pudo actualizar la lista de pedidos. Se reintentará automáticamente.')
     }
     return false
   }finally{
     if(requestId===loadRequestRef.current&&!silent)setLoading(false)
   }
 },[session])

 const loadCouriers=useCallback(async()=>{if(!supabase||!session)return;const {data}=await supabase.from('delivery_couriers').select('*').eq('active',true).order('name');setCouriers(data||[])},[session])
 useEffect(()=>{loadCouriers()},[loadCouriers])
 const loadMenu=useCallback(async()=>{
   if(!supabase || !session)return
   const {data,error}=await supabase.from('menu_items').select('*').eq('active',true).order('sort_order',{ascending:true})
   if(!error&&data)setMenu(data)
 },[session])


 const loadTables=useCallback(async()=>{
   if(!supabase || !session)return false
   const {data,error}=await supabase.from('table_tabs').select(tableTabSelect).eq('status','open').order('table_number',{ascending:true})
   if(error){
     console.error('Kitchen tables load error',error)
     setTablesError(error.message||'No se pudieron cargar las mesas.')
     return false
   }
   const normalized=(data||[]).map(tab=>({...tab,table_tab_items:[...(tab.table_tab_items||[])].sort((a,b)=>new Date(a.created_at)-new Date(b.created_at))}))
   setTableTabs(normalized)
   setTablesError('')
   return true
 },[session])

 useEffect(()=>{
   const timer=window.setInterval(()=>setClock(Date.now()),1000)
   return ()=>window.clearInterval(timer)
 },[])

 useEffect(()=>{
   if(!supabase || !session)return
   let disposed=false
   let channel=null
   let reconnectTimer=null
   let channelAttempt=0

   setSyncError('')
   setRealtimeState(typeof navigator!=='undefined'&&!navigator.onLine?'offline':'connecting')

   const scheduleReconnect=()=>{
     if(disposed||typeof navigator!=='undefined'&&!navigator.onLine)return
     if(reconnectTimer)window.clearTimeout(reconnectTimer)
     reconnectTimer=window.setTimeout(()=>{
       if(disposed)return
       setRealtimeState('connecting')
       connectRealtime()
     },2500)
   }

   const connectRealtime=()=>{
     if(disposed||!supabase)return
     if(typeof navigator!=='undefined'&&!navigator.onLine){setRealtimeState('offline');return}
     if(channel){
       const oldChannel=channel
       channel=null
       supabase.removeChannel(oldChannel).catch(()=>{})
     }
     const nextChannel=supabase
       .channel(`chinito-kitchen-live-${++channelAttempt}`)
       .on('postgres_changes',{event:'*',schema:'public',table:'orders'},()=>loadOrders({silent:true}))
       .on('postgres_changes',{event:'*',schema:'public',table:'order_items'},()=>loadOrders({silent:true}))
       .on('postgres_changes',{event:'*',schema:'public',table:'menu_items'},()=>loadMenu())
       .on('postgres_changes',{event:'*',schema:'public',table:'table_tabs'},()=>loadTables())
       .on('postgres_changes',{event:'*',schema:'public',table:'table_tab_items'},()=>loadTables())
     channel=nextChannel
     nextChannel.subscribe(status=>{
       if(disposed||channel!==nextChannel)return
       if(status==='SUBSCRIBED'){
         if(reconnectTimer){window.clearTimeout(reconnectTimer);reconnectTimer=null}
         setRealtimeState('live')
         loadOrders({silent:true})
         return
       }
       if(['TIMED_OUT','CHANNEL_ERROR','CLOSED'].includes(status)){
         setRealtimeState(typeof navigator!=='undefined'&&!navigator.onLine?'offline':'degraded')
         scheduleReconnect()
       }
     })
   }

   const online=()=>{
     if(disposed)return
     setRealtimeState('connecting')
     loadOrders({silent:true})
     loadMenu()
     loadTables()
     connectRealtime()
   }
   const offline=()=>{if(!disposed)setRealtimeState('offline')}
   const refreshWhenVisible=()=>{
     if(disposed)return
     if(document.visibilityState==='visible'&&(typeof navigator==='undefined'||navigator.onLine)){loadOrders({silent:true});loadTables()}
   }
   const refreshOnFocus=()=>{
     if(disposed)return
     if(typeof navigator==='undefined'||navigator.onLine){loadOrders({silent:true});loadTables()}
   }

   connectRealtime()
   loadOrders()
   loadMenu()
   loadTables()

   const safetyPoll=window.setInterval(()=>{
     if(disposed)return
     const visible=document.visibilityState==='visible'
     const onlineNow=typeof navigator==='undefined'||navigator.onLine
     if(visible&&onlineNow){loadOrders({silent:true});loadTables()}
   },10000)

   window.addEventListener('online',online)
   window.addEventListener('offline',offline)
   window.addEventListener('focus',refreshOnFocus)
   document.addEventListener('visibilitychange',refreshWhenVisible)

   return()=>{
     disposed=true
     loadRequestRef.current+=1
     window.clearInterval(safetyPoll)
     if(reconnectTimer)window.clearTimeout(reconnectTimer)
     window.removeEventListener('online',online)
     window.removeEventListener('offline',offline)
     window.removeEventListener('focus',refreshOnFocus)
     document.removeEventListener('visibilitychange',refreshWhenVisible)
     if(channel){
       const oldChannel=channel
       channel=null
       supabase.removeChannel(oldChannel).catch(()=>{})
     }
   }
 },[session,loadOrders,loadMenu,loadTables])

 const scheduled=useMemo(()=>orders.filter(o=>isWaitingScheduledOrder(o,clock)).sort((a,b)=>scheduledPickupAt(a)-scheduledPickupAt(b)),[orders,clock])
 const scheduledIds=useMemo(()=>new Set(scheduled.map(o=>o.id)),[scheduled])
 const preparing=useMemo(()=>orders.filter(o=>(o.status==='Nuevo'||o.status==='Preparando')&&!scheduledIds.has(o.id)),[orders,scheduledIds])
 const ready=useMemo(()=>orders.filter(o=>o.status==='Listo'),[orders])
 const inRoute=useMemo(()=>orders.filter(o=>o.status==='En camino'),[orders])
 const tableTabsByNumber=useMemo(()=>new Map(tableTabs.map(tab=>[Number(tab.table_number),tab])),[tableTabs])
 const pendingAppOrders=useMemo(()=>orders.filter(o=>isAppOrder(o)&&!o.kitchen_acknowledged_at&&!isWaitingScheduledOrder(o,clock)),[orders,clock])
 const alertCount=pendingAppOrders.length
 // Alarma audible para bocinas pequeñas: dos ráfagas de tonos medios con armónicos.
 // El compresor controla los picos; el volumen final depende de la bocina y del sistema.
 const playOrderAlert=useCallback(()=>{
   const ctx=audioContextRef.current
   if(!ctx||ctx.state!=='running')return
   try{
     const startAt=ctx.currentTime+0.015
     const compressor=ctx.createDynamicsCompressor()
     compressor.threshold.value=-16
     compressor.knee.value=4
     compressor.ratio.value=8
     compressor.attack.value=0.003
     compressor.release.value=0.12
     compressor.connect(ctx.destination)
     // Patrón tipo alarma: frecuencias en la zona de mayor audibilidad de altavoces viejos.
     // Osciladores de onda cuadrada con una envolvente corta evitan clics y destacan mejor.
     const notes=[
       [0.00,880,0.20],[0.25,1175,0.20],[0.50,880,0.20],
       [0.82,1175,0.24],[1.12,880,0.30],
     ]
     for(const [offset,freq,duration] of notes){
       const at=startAt+offset
       const osc=ctx.createOscillator()
       const gain=ctx.createGain()
       osc.type='square'
       osc.frequency.setValueAtTime(freq,at)
       gain.gain.setValueAtTime(0,at)
       gain.gain.linearRampToValueAtTime(0.72,at+0.012)
       gain.gain.setValueAtTime(0.72,at+duration-0.025)
       gain.gain.linearRampToValueAtTime(0,at+duration)
       osc.connect(gain)
       gain.connect(compressor)
       osc.start(at)
       osc.stop(at+duration+0.005)
     }
     // Desconectar los nodos al terminar para no acumular conexiones entre alarmas.
     const lastStop=startAt+1.46
     const cleanup=()=>{try{compressor.disconnect()}catch(_){}}
     const tail=ctx.createOscillator()
     const silent=ctx.createGain()
     silent.gain.value=0
     tail.connect(silent)
     silent.connect(compressor)
     tail.onended=()=>{tail.disconnect();silent.disconnect();cleanup()}
     tail.start(lastStop)
     tail.stop(lastStop+0.01)
   }catch(error){console.warn('No se pudo reproducir el aviso de Cocina',error)}
 },[])
 const enableSound=async()=>{
   try{
     const AudioCtor=window.AudioContext||window.webkitAudioContext
     if(!AudioCtor)throw new Error('Este navegador no admite audio web.')
     if(!audioContextRef.current)audioContextRef.current=new AudioCtor()
     await audioContextRef.current.resume()
     setSoundChoice(true)
   }catch(error){window.alert(error.message||'No fue posible activar el sonido.');setSoundChoice(false)}
 }
 useEffect(()=>{
   if(!soundChoice||!alertCount)return
   playOrderAlert()
   const timer=window.setInterval(playOrderAlert,1900)
   return ()=>window.clearInterval(timer)
 },[soundChoice,alertCount,playOrderAlert])
 useEffect(()=>()=>{if(audioContextRef.current)audioContextRef.current.close().catch(()=>{})},[])


 const acknowledge=async(order)=>{
   if(!order?.id||order.kitchen_acknowledged_at)return true
   const acknowledgedAt=new Date().toISOString()
   const nextStatus=order.status==='Nuevo'?'Preparando':order.status
   const {error}=await supabase.from('orders').update({kitchen_acknowledged_at:acknowledgedAt,status:nextStatus}).eq('id',order.id)
   if(error){
     console.error('Kitchen acknowledge error',error)
     window.alert('No pudimos marcar el pedido como enterado. Revisa la conexión e intenta nuevamente.')
     return false
   }
   setOrders(prev=>prev.map(o=>o.id===order.id?{...o,kitchen_acknowledged_at:acknowledgedAt,status:nextStatus}:o))
   setDetailOrder(current=>current?.id===order.id?{...current,kitchen_acknowledged_at:acknowledgedAt,status:nextStatus}:current)
   return true
 }

 const advance=async(order)=>{
   if(order.status!=='Listo'&&isAppOrder(order)&&!order.kitchen_acknowledged_at){
     window.alert('Primero toca “Enterado” para confirmar que Cocina ya vio este pedido.')
     return
   }
   if(order.status==='Listo'&&order.delivery_type==='delivery'){setRouteOrder(order);return}
   if(order.status==='Listo'&&order.payment_status==='paid'&&['online','stripe','online_card'].includes(String(order.payment_method||'').toLowerCase())){
     if(!window.confirm(`¿Confirmas que el pedido ${order.order_number} ya fue entregado?\n\nEste pedido fue pagado con tarjeta en línea. No debes cobrarlo nuevamente. Al confirmar, se imprimirá su ticket de venta.`))return
     const popup=reserveThermalPrint()
     const deliveredAt=new Date().toISOString()
     const {data,error}=await supabase.from('orders').update({status:'Entregado',delivered_at:deliveredAt}).eq('id',order.id).eq('payment_status','paid').eq('status','Listo').select('id').maybeSingle()
     if(error||!data){popup?.close();window.alert(error?.message||'El pedido ya cambió de estado. Actualiza Cocina.');return}
     printSaleTicket({...order,status:'Entregado',delivered_at:deliveredAt},popup)
     setOrders(prev=>prev.filter(o=>o.id!==order.id))
     setDetailOrder(null)
     return
   }
   if(order.status==='Listo'&&order.payment_method==='pickup'&&order.payment_status!=='paid'){
     setPaymentOrder(order)
     return
   }
   const next=order.status==='Listo'?'Entregado':'Listo'
   const deliveredAt=next==='Entregado'?new Date().toISOString():null
   const {error}=await supabase.from('orders').update(next==='Entregado'?{status:next,delivered_at:deliveredAt}:{status:next}).eq('id',order.id)
   if(!error){
     if(next==='Entregado'){setOrders(prev=>prev.filter(o=>o.id!==order.id));setDetailOrder(null)}
     else{
       setOrders(prev=>prev.map(o=>o.id===order.id?{...o,status:next}:o))
       setDetailOrder(current=>current?.id===order.id?{...current,status:next}:current)
     }
   }
 }

 if(!supabaseConfigured)return <SetupMissing/>
 if(!authReady)return <div className="k-auth"><div className="k-auth-card">Conectando con Supabase…</div></div>
 if(!session)return <KitchenLogin error={authError}/>

 return <div className="kitchen">
  <header><div className="brand"><img src="/logo.jpg" alt="Chi-nito"/><div><span>KITCHEN MODE</span><b>CHI-NITO</b></div></div><div className="header-right"><div className="online" title={syncError||`Última sincronización: ${lastSyncAt?lastSyncAt.toLocaleTimeString('es-MX'):'pendiente'}`}><i style={{background:realtimeState==='live'?'#22c55e':realtimeState==='offline'?'#ef4444':'#f59e0b'}}/> {loading?'Actualizando…':realtimeState==='live'?'En tiempo real':realtimeState==='offline'?'Sin conexión':realtimeState==='degraded'?'Reconectando…':'Conectando…'}</div><div className="online"><Clock3 size={15}/> {new Date(clock).toLocaleTimeString('es-MX',{hour:'2-digit',minute:'2-digit',second:'2-digit'})}</div><button onClick={()=>soundChoice?setSoundChoice(false):enableSound()} title={soundChoice?'Desactivar sonido':'Activar sonido'} aria-label={soundChoice?'Desactivar sonido':'Activar sonido'}>{soundChoice?<span aria-hidden="true">🔊</span>:<span aria-hidden="true">🔇</span>}</button><button onClick={()=>loadOrders()} aria-label="Actualizar"><RotateCcw size={17}/></button><button onClick={()=>supabase.auth.signOut()} aria-label="Cerrar sesión"><LogOut size={17}/></button></div></header>
  <main>
    <section className="k-head"><div><span className="eyebrow">PEDIDOS EN TIEMPO REAL</span><h1>Kitchen Mode</h1><p>Prepara, libera y entrega pedidos desde una sola vista.</p></div><div className="k-head-actions"><div className="counters"><Counter label="Preparando" n={preparing.length}/><Counter label="Listos" n={ready.length}/></div><button className="scheduled-orders-button" onClick={()=>setScheduledOpen(true)}><Clock3 size={18}/> Pedidos programados <b>{scheduled.length}</b></button><button className="new-order-button" onClick={()=>setNewOrderOpen(true)}><Plus size={19}/> Nuevo pedido rápido</button><button className={`tables-button ${tablesVisible?'active':''}`} onClick={()=>setTablesVisible(v=>!v)}><UtensilsCrossed size={18}/> Mesas <b>{tableTabs.length}</b></button></div></section>

    {tablesVisible&&<TableStrip tabsByNumber={tableTabsByNumber} error={tablesError} onSelect={setSelectedTable}/>}

    <section className="k-board">
      <OrderLane title="Preparando" subtitle="Todos los pedidos activos en preparación" count={preparing.length} tone="prep">
        {preparing.length?preparing.map(o=><Ticket key={o.id} now={clock} order={o} onAcknowledge={()=>acknowledge(o)} onDetails={()=>setDetailOrder(o)} onAdvance={()=>advance(o)}/>):<LaneEmpty icon={<Flame size={34}/>} title="Sin pedidos preparando" text="Los pedidos activos aparecerán aquí automáticamente, aunque sean de días anteriores."/>}
      </OrderLane>
      <OrderLane title="Listos" subtitle="Esperando al cliente" count={ready.length} tone="ready">
        {ready.length?ready.map(o=><Ticket key={o.id} now={clock} order={o} onAcknowledge={()=>acknowledge(o)} onDetails={()=>setDetailOrder(o)} onAdvance={()=>advance(o)}/>):<LaneEmpty icon={<Check size={34}/>} title="Nada listo todavía" text="Cuando marques un pedido como listo aparecerá en esta columna."/>}
      </OrderLane>
    </section>
    {inRoute.length>0&&<section className="in-route-board"><h2>En camino · {inRoute.length}</h2><div className="in-route-grid">{inRoute.map(o=><article key={o.id} className="route-card"><h3>{o.order_number} · {o.customer_name}</h3><p>{o.delivery_zone} · {formatDeliveryAddress(o.delivery_address)}</p><p>Repartidor: {o.courier_name}</p><div><a target="_blank" rel="noreferrer" href={`https://wa.me/${String(o.courier_phone||'').replace(/\D/g,'')}?text=${encodeURIComponent(`Entrega Chi-nito ${o.order_number}\nCliente: ${o.customer_name}\nTel: ${o.customer_phone}\nDirección: ${formatDeliveryAddress(o.delivery_address)}\nColonia: ${o.delivery_zone}`)}`}>Enviar por WhatsApp</a><button onClick={()=>setDeliveryComplete(o)}>Pedido entregado</button></div></article>)}</div></section>}
  </main>
  {detailOrder&&<OrderDetailsModal now={clock} order={detailOrder} onClose={()=>setDetailOrder(null)} onAcknowledge={()=>acknowledge(detailOrder)} onAdvance={()=>advance(detailOrder)}/>}
  {scheduledOpen&&<ScheduledOrdersModal orders={scheduled} now={clock} onClose={()=>setScheduledOpen(false)}/>}
  {newOrderOpen&&<NewOrderModal menu={menu} onClose={()=>setNewOrderOpen(false)} onCreated={()=>{setNewOrderOpen(false);loadOrders()}}/>}
  {selectedTable&&<TableOrderModal tableNumber={selectedTable} tab={tableTabsByNumber.get(Number(selectedTable))||null} menu={menu} onClose={()=>setSelectedTable(null)} onUpdated={()=>loadTables()} onPaid={()=>{setSelectedTable(null);loadTables()}}/>}
  {soundChoice===null&&<div className="k-sound-overlay"><section className="k-sound-modal"><div className="k-sound-icon">🔔</div><h2>¿Activar sonido de pedidos?</h2><p>Los pedidos que lleguen desde la app harán sonar una alerta repetida hasta tocar <b>Enterado</b>. Los pedidos rápidos no generan esa alerta.</p><div><button onClick={()=>setSoundChoice(false)}>Ahora no</button><button className="k-sound-yes" onClick={enableSound}>Activar sonido</button></div></section></div>}
  {routeOrder&&<RouteModal order={routeOrder} couriers={couriers} onClose={()=>setRouteOrder(null)} onDone={()=>{setRouteOrder(null);setDetailOrder(null);loadOrders({silent:true})}}/>}
  {deliveryComplete&&<DeliveryCompleteModal order={deliveryComplete} onClose={()=>setDeliveryComplete(null)} onDone={()=>{setDeliveryComplete(null);loadOrders({silent:true})}}/>}
  {paymentOrder&&<OrderPaymentModal order={paymentOrder} onClose={()=>setPaymentOrder(null)} onConfirmed={receipt=>{setPaymentOrder(null);setDetailOrder(null);setOrders(prev=>prev.filter(o=>o.id!==receipt.id));loadOrders({silent:true})}}/>}
 </div>
}


function TableStrip({tabsByNumber,error,onSelect}){
 return <section className="tables-strip-shell">
   <div className="tables-strip-head"><div><span>MESAS</span><b>Cuentas abiertas</b></div><small>Desliza horizontalmente para ver las 15 mesas.</small></div>
   {error&&<div className="tables-strip-error">{error}. Ejecuta la migración de mesas si todavía no la has instalado.</div>}
   <div className="tables-strip-scroll">
     {Array.from({length:15},(_,i)=>i+1).map(number=>{
       const tab=tabsByNumber.get(number)
       return <button key={number} className={`table-chip ${tab?'occupied':'available'}`} onClick={()=>onSelect(number)}>
         <span>Mesa</span><strong>{number}</strong>{tab?<small>${money(tab.total)}</small>:<small>Disponible</small>}
       </button>
     })}
   </div>
 </section>
}

function TipSelector({total,mode,setMode,custom,setCustom,tip}){
 return <section className="tip-selector">
  <div className="tip-selector-title"><div><b>Propina</b><small>Opcional · elige un porcentaje o captura otra cantidad</small></div><strong>{thermalMoney(tip)}</strong></div>
  <div className="tip-selector-options">
   {[0,10,15,20].map(percent=><button type="button" key={percent} className={mode===String(percent)?'selected':''} onClick={()=>setMode(String(percent))}>{percent===0?'Sin propina':`${percent}%`}</button>)}
   <button type="button" className={mode==='custom'?'selected':''} onClick={()=>setMode('custom')}>Otra cantidad</button>
  </div>
  {mode==='custom'&&<label className="tip-custom-field"><span>Propina en pesos</span><div><b>$</b><input type="number" min="0" step="0.01" inputMode="decimal" value={custom} onChange={e=>setCustom(e.target.value)} placeholder="0.00"/></div></label>}
 </section>
}

function TablePaymentModal({tab,onClose,onConfirmed}){
 const [method,setMethod]=useState('cash')
 const [cashReceived,setCashReceived]=useState('')
 const [folio,setFolio]=useState('')
 const [tipMode,setTipMode]=useState('0')
 const [customTip,setCustomTip]=useState('')
 const [busy,setBusy]=useState(false)
 const [error,setError]=useState('')
 const total=Number(tab?.total||0)
 const tip=tipMode==='custom'?Math.round(Number(customTip||0)*100)/100:Math.round(total*Number(tipMode)/100*100)/100
 const payable=total+tip
 const cash=Number(cashReceived||0)
 const change=Math.max(0,cash-payable)

 const submit=async()=>{
   setError('')
   if(!Number.isFinite(tip)||tip<0||tip>100000){setError('Captura una propina válida.');return}
   if(method==='cash'&&(!cashReceived||cash<payable)){setError('El efectivo recibido debe ser igual o mayor al total.');return}
   if(method==='card'&&!folio.trim()){setError('Captura el folio de la terminal.');return}
   const printWindow=reserveThermalPrint()
   setBusy(true)
   const {data,error:rpcError}=await supabase.rpc('close_table_tab_with_tip',{
     p_table_number:Number(tab.table_number),
     p_payment_method:method,
     p_cash_received:method==='cash'?cash:null,
     p_tip_amount:tip,
     p_card_folio:method==='card'?folio.trim():null,
   })
   setBusy(false)
   if(rpcError){if(printWindow)printWindow.close();setError(rpcError.message||'No se pudo cerrar la cuenta.');return}
   const result=Array.isArray(data)?data[0]:data
   const receipt={...tab,status:'closed',payment_method:method,tip_amount:tip,cash_received:method==='cash'?cash:null,change_due:method==='cash'?Number(result?.change_due??change):null,card_folio:method==='card'?folio.trim():null,closed_at:new Date().toISOString()}
   printTableSaleTicket(receipt,printWindow)
   onConfirmed()
 }

 return <div className="table-payment-overlay" onMouseDown={e=>{e.stopPropagation();onClose()}}>
   <section className="table-payment-modal" onMouseDown={e=>e.stopPropagation()}>
     <header><div><span>COBRAR CUENTA</span><h2>Mesa {tab.table_number}</h2><p>Confirma el total y selecciona cómo pagó el cliente.</p></div><button onClick={onClose}><X size={20}/></button></header>
     <div className="table-payment-body">
       <div className="payment-total-card"><span>TOTAL A COBRAR</span><strong>{thermalMoney(total)}</strong><small>Cuenta completa · Mesa {tab.table_number}</small></div>
       <div className="payment-methods">
         <button className={method==='cash'?'active':''} onClick={()=>setMethod('cash')}><Banknote size={24}/><b>Efectivo</b><span>Captura cuánto recibes y calcula el cambio.</span></button>
         <button className={method==='card'?'active':''} onClick={()=>setMethod('card')}><CreditCard size={24}/><b>Tarjeta</b><span>Registra el folio de la terminal.</span></button>
       </div>
       <TipSelector total={total} mode={tipMode} setMode={setTipMode} custom={customTip} setCustom={setCustomTip} tip={tip}/>
       <div className="tip-payable-row"><span>Total con propina</span><b>{thermalMoney(payable)}</b></div>
       {method==='cash'?<>
         <label className="payment-field payment-field-large"><span>¿Con cuánto paga?</span><div><b>$</b><input type="number" min={payable} step="0.01" inputMode="decimal" value={cashReceived} onChange={e=>setCashReceived(e.target.value)} autoFocus placeholder={money(payable)}/></div></label>
         <div className={`payment-change-highlight ${cashReceived&&cash>=payable?'ready':''}`}><span>CAMBIO A ENTREGAR</span><strong>{thermalMoney(cashReceived?change:0)}</strong><small>{!cashReceived?'Captura el efectivo recibido.':cash<payable?`Faltan ${thermalMoney(payable-cash)} para completar la cuenta.`:'Verifica el cambio antes de confirmar.'}</small></div>
       </>:<label className="payment-field payment-field-large"><span>Folio de la terminal</span><input value={folio} onChange={e=>setFolio(e.target.value)} placeholder="Ej. 008421" autoFocus/><small>Este folio quedará guardado con el cierre de la mesa.</small></label>}
       {error&&<p className="manual-order-error">{error}</p>}
       <button className="payment-confirm" disabled={busy} onClick={submit}>{busy?'Cobrando…':<>Confirmar cobro · {thermalMoney(payable)} <Printer size={17}/></>}</button>
     </div>
   </section>
 </div>
}

function OrderPaymentModal({order,onClose,onConfirmed}){
 const [method,setMethod]=useState('cash')
 const [cashReceived,setCashReceived]=useState('')
 const [folio,setFolio]=useState('')
 const [tipMode,setTipMode]=useState(Number(order?.tip_amount||0)>0?'custom':'0')
 const [customTip,setCustomTip]=useState(Number(order?.tip_amount||0)>0?String(order.tip_amount):'')
 const [busy,setBusy]=useState(false)
 const [error,setError]=useState('')
 const total=Number(order?.total||0)
 const tip=tipMode==='custom'?Math.round(Number(customTip||0)*100)/100:Math.round(total*Number(tipMode)/100*100)/100
 const payable=total+tip
 const cash=Number(cashReceived||0)
 const change=Math.max(0,cash-payable)

 const submit=async()=>{
   setError('')
   if(!Number.isFinite(tip)||tip<0||tip>100000){setError('Captura una propina válida.');return}
   if(method==='cash'&&(!cashReceived||cash<payable)){setError('El efectivo recibido debe ser igual o mayor al total.');return}
   if(method==='card'&&!folio.trim()){setError('Captura el folio de la terminal.');return}
   const printWindow=reserveThermalPrint()
   setBusy(true)
   const {data,error:rpcError}=await supabase.rpc('complete_pickup_order_with_tip',{
     p_order_id:order.id,
     p_settlement_method:method,
     p_cash_received:method==='cash'?cash:null,
     p_tip_amount:tip,
     p_card_folio:method==='card'?folio.trim():null,
   })
   setBusy(false)
   if(rpcError){if(printWindow)printWindow.close();setError(rpcError.message||'No se pudo confirmar el cobro.');return}
   const result=Array.isArray(data)?data[0]:data
   const receipt={...order,status:'Entregado',payment_status:'paid',settlement_method:method,tip_amount:tip,cash_received:method==='cash'?cash:null,change_due:method==='cash'?Number(result?.change_due??change):null,card_folio:method==='card'?folio.trim():null,paid_at:new Date().toISOString()}
   printSaleTicket(receipt,printWindow)
   onConfirmed(receipt)
 }

 return <div className="table-payment-overlay" onMouseDown={e=>{e.stopPropagation();onClose()}}>
   <section className="table-payment-modal" onMouseDown={e=>e.stopPropagation()}>
     <header><div><span>ENTREGAR Y COBRAR</span><h2>{order.order_number}</h2><p>Confirma el pago antes de entregar el pedido.</p></div><button onClick={onClose}><X size={20}/></button></header>
     <div className="table-payment-body">
       <div className="payment-total-card"><span>TOTAL A COBRAR</span><strong>{thermalMoney(total)}</strong><small>{order.customer_name||'Mostrador'}</small></div>
       <div className="payment-methods">
         <button className={method==='cash'?'active':''} onClick={()=>setMethod('cash')}><Banknote size={24}/><b>Efectivo</b><span>Captura cuánto recibes y calcula el cambio.</span></button>
         <button className={method==='card'?'active':''} onClick={()=>setMethod('card')}><CreditCard size={24}/><b>Tarjeta</b><span>Registra el folio de la terminal.</span></button>
       </div>
       <TipSelector total={total} mode={tipMode} setMode={setTipMode} custom={customTip} setCustom={setCustomTip} tip={tip}/>
       <div className="tip-payable-row"><span>Total con propina</span><b>{thermalMoney(payable)}</b></div>
       {method==='cash'?<>
         <label className="payment-field payment-field-large"><span>¿Con cuánto paga?</span><div><b>$</b><input type="number" min={payable} step="0.01" inputMode="decimal" value={cashReceived} onChange={e=>setCashReceived(e.target.value)} autoFocus placeholder={money(payable)}/></div></label>
         <div className={`payment-change-highlight ${cashReceived&&cash>=payable?'ready':''}`}><span>CAMBIO A ENTREGAR</span><strong>{thermalMoney(cashReceived?change:0)}</strong><small>{!cashReceived?'Captura el efectivo recibido.':cash<payable?`Faltan ${thermalMoney(payable-cash)} para completar el pedido.`:'Verifica el cambio antes de confirmar.'}</small></div>
       </>:<label className="payment-field payment-field-large"><span>Folio de la terminal</span><input value={folio} onChange={e=>setFolio(e.target.value)} placeholder="Ej. 008421" autoFocus/><small>El folio quedará guardado en el pedido y visible en Panel.</small></label>}
       {error&&<p className="manual-order-error">{error}</p>}
       <button className="payment-confirm" disabled={busy} onClick={submit}>{busy?'Cobrando…':<>Confirmar cobro y entregar · {thermalMoney(payable)} <Printer size={17}/></>}</button>
     </div>
   </section>
 </div>
}

function ProductConfiguratorModal({product,bases,guisados,extras,onClose,onAdd,contextLabel='pedido'}){
 const [base,setBase]=useState(bases[0]||null)
 const [selectedGuisados,setSelectedGuisados]=useState([])
 const [extraQty,setExtraQty]=useState({})
 const [extrasOpen,setExtrasOpen]=useState(false)
 const [drinksOpen,setDrinksOpen]=useState(false)
 const configuredExtras=useMemo(()=>extras.filter(item=>item.category!=='Bebida'),[extras])
 const configuredDrinks=useMemo(()=>extras.filter(item=>item.category==='Bebida'),[extras])
 const [error,setError]=useState('')
 const max=maxGuisadosFor(product)
 const toggleGuisado=(g)=>setSelectedGuisados(prev=>prev.some(x=>x.slug===g.slug)?prev.filter(x=>x.slug!==g.slug):prev.length<max?[...prev,g]:prev)
 const changeExtra=(item,delta)=>setExtraQty(prev=>{
   const next=Math.max(0,Math.min(20,Number(prev[item.slug]||0)+delta))
   const clone={...prev};if(next)clone[item.slug]=next;else delete clone[item.slug];return clone
 })
 const total=Number(product?.price||0)+Number(base?.price||0)+selectedGuisados.reduce((sum,g)=>sum+Number(g.price||0),0)+Object.entries(extraQty).reduce((sum,[slug,qty])=>sum+(Number(extras.find(x=>x.slug===slug)?.price||0)*qty),0)
 const add=()=>{
   setError('')
   if(!base||!selectedGuisados.length){setError(`Selecciona una base y ${max===1?'1 guisado':`hasta ${max} guisados`} para continuar.`);return}
   const chosenExtras=Object.entries(extraQty).map(([slug,quantity])=>({item:extras.find(x=>x.slug===slug),quantity})).filter(x=>x.item)
   onAdd({
     key:`cfg-${Date.now()}-${Math.random()}`,
     label:product.name,
     detail:`${base.name} · ${selectedGuisados.map(g=>g.name).join(', ')}${chosenExtras.length?` · Extras: ${chosenExtras.map(x=>`${x.quantity>1?`${x.quantity}× `:''}${x.item.name}`).join(', ')}`:''}`,
     unit:total,
     payload:{kind:'configured',catalog_slug:product.slug,quantity:1,base_slug:base.slug,guisado_slugs:selectedGuisados.map(g=>g.slug),extras:chosenExtras.map(x=>({catalog_slug:x.item.slug,quantity:x.quantity}))},
   })
   onClose()
 }
 return <div className="product-config-overlay" onMouseDown={e=>{e.stopPropagation();onClose()}}>
   <section className="product-config-modal" onMouseDown={e=>e.stopPropagation()}>
     <header className="product-config-head">
       <div className="product-config-product"><KitchenProductImage src={product.image}/><div><span>PERSONALIZAR</span><h2>{product.name}</h2><p>Configura este producto antes de agregarlo al {contextLabel}.</p></div></div>
       <button onClick={onClose} aria-label="Cerrar"><X size={21}/></button>
     </header>
     <div className="product-config-content">
       <section className="product-config-section"><div className="product-config-section-title"><span>1</span><div><h3>Elige la base</h3><p>Selecciona una opción.</p></div></div><div className="manual-choice-grid compact">{bases.map(b=><button key={b.slug} className={base?.slug===b.slug?'selected':''} onClick={()=>setBase(b)}><b>{b.name}</b>{Number(b.price)>0&&<span>+${money(b.price)}</span>}</button>)}</div></section>
       <section className="product-config-section"><div className="product-config-section-title"><span>2</span><div><h3>Elige los guisados</h3><p>{selectedGuisados.length} de {max} seleccionados</p></div></div><div className="manual-choice-grid">{guisados.map(g=><button key={g.slug} className={selectedGuisados.some(x=>x.slug===g.slug)?'selected':''} onClick={()=>toggleGuisado(g)}><b>{g.name}</b>{Number(g.price)>0&&<span>+${money(g.price)}</span>}</button>)}</div></section>
       {[[configuredExtras,extrasOpen,setExtrasOpen,'Extras','3'],[configuredDrinks,drinksOpen,setDrinksOpen,'Bebidas','4']].map(([items,isOpen,setOpen,title,number])=>items.length>0&&<section key={title} className="product-config-section collapsible-config-section">
         <button type="button" className="config-fold-trigger" aria-expanded={isOpen} onClick={()=>setOpen(previous=>!previous)}><span className="config-fold-number">{number}</span><span className="config-fold-title"><b>{title}</b><small>{items.reduce((qty,item)=>qty+Number(extraQty[item.slug]||0),0)>0?`${items.reduce((qty,item)=>qty+Number(extraQty[item.slug]||0),0)} seleccionados`:'Opcional · Toca para desplegar'}</small></span><span className={`config-fold-icon ${isOpen?'expanded':''}`}>⌄</span></button>
         {isOpen&&<div className="manual-extra-grid config-fold-body">{items.map(item=>{const qty=Number(extraQty[item.slug]||0);return <div key={item.slug}><div><b>{item.name}</b><span>${money(item.price)}</span></div><div className="manual-qty"><button onClick={()=>changeExtra(item,-1)} disabled={!qty}><Minus size={13}/></button><strong>{qty}</strong><button onClick={()=>changeExtra(item,1)}><Plus size={13}/></button></div></div>})}</div>}
       </section>)}
       {error&&<p className="manual-order-error product-config-error">{error}</p>}
     </div>
     <footer className="product-config-footer"><div><span>TOTAL DE {product.name.toUpperCase()}</span><strong>${money(total)}</strong></div><button onClick={add}><Plus size={18}/> Agregar al {contextLabel}</button></footer>
   </section>
 </div>
}

function TableOrderModal({tableNumber,tab,menu,onClose,onUpdated,onPaid}){
 const active=useMemo(()=>menu.filter(x=>x.active!==false),[menu])
 const products=useMemo(()=>active.filter(x=>x.category==='Chi-nito'),[active])
 const bases=useMemo(()=>active.filter(x=>x.category==='Base'),[active])
 const guisados=useMemo(()=>active.filter(x=>x.category==='Guisado'),[active])
 const extras=useMemo(()=>active.filter(x=>['Bebida','Complemento','Extra'].includes(x.category)),[active])
 const complements=useMemo(()=>active.filter(x=>x.category==='Complemento'),[active])
 const drinks=useMemo(()=>active.filter(x=>x.category==='Bebida'),[active])
 const standaloneExtras=useMemo(()=>active.filter(x=>x.category==='Extra'),[active])
 const takeaway=useMemo(()=>guisados.filter(x=>x.metadata?.sell_by_volume!==false&&(Number(x.metadata?.half_price)>0||Number(x.metadata?.liter_price)>0)),[guisados])
 const [configProduct,setConfigProduct]=useState(null)
 const [cart,setCart]=useState([])
 const [busy,setBusy]=useState(false)
 const [error,setError]=useState('')
 const [paymentOpen,setPaymentOpen]=useState(false)
 const existingItems=tab?.table_tab_items||[]
 const currentTotal=Number(tab?.total||0)

 const addSimple=(item,kind,variant=null,priceOverride=null)=>{
   const unit=Number((priceOverride??item.price)||0)
   setCart(prev=>[...prev,{key:`simple-${Date.now()}-${Math.random()}`,label:item.name,detail:variant||item.category,unit,payload:{kind,catalog_slug:item.slug,quantity:1,variant}}])
 }
 const changeCartQty=(key,delta)=>setCart(prev=>prev.flatMap(row=>{
   if(row.key!==key)return [row]
   const quantity=Math.max(0,Math.min(20,Number(row.payload.quantity||1)+delta))
   return quantity?[{...row,payload:{...row.payload,quantity}}]:[]
 }))
 const total=cart.reduce((sum,row)=>sum+row.unit*Number(row.payload.quantity||1),0)
 const newCount=cart.reduce((sum,row)=>sum+Number(row.payload.quantity||1),0)

 const printDraft=()=>{
   setError('')
   if(!cart.length){setError('Agrega al menos un producto para imprimir cocina.');return}
   printTableDraftKitchenTicket(tableNumber,cart,tab?.opened_at||null)
 }

 const addToAccount=async()=>{
   setError('')
   if(!cart.length){setError('Agrega al menos un producto a la cuenta.');return}
   setBusy(true)
   const {error:rpcError}=await supabase.rpc('add_table_items',{p_table_number:Number(tableNumber),p_items:cart.map(row=>row.payload)})
   setBusy(false)
   if(rpcError){setError(rpcError.message||'No se pudieron agregar los productos a la mesa.');return}
   setCart([])
   setConfigProduct(null)
   await onUpdated()
 }

 return <div className="manual-order-overlay table-order-overlay" onMouseDown={onClose}>
   <section className="manual-order-modal table-order-modal" onMouseDown={e=>e.stopPropagation()}>
     <header className="manual-order-head"><div><span>{tab?'CUENTA ABIERTA':'MESA DISPONIBLE'}</span><h2>Mesa {tableNumber}</h2><p>{tab?'Agrega nuevos productos; imprime cocina y agrega a la cuenta por separado.':'La cuenta se abrirá al agregar los primeros productos.'}</p></div><button onClick={onClose} aria-label="Cerrar"><X size={22}/></button></header>
     <div className="manual-order-body table-order-body">
       <div className="manual-order-builder table-menu-builder">
         <section className="manual-section table-menu-intro"><div className="manual-section-title"><span>1</span><div><h3>Elige un Chi-nito</h3><p>Toca un producto para abrir su ventana de personalización.</p></div></div><div className="manual-product-grid">{products.map(p=><button key={p.slug} onClick={()=>setConfigProduct(p)}><KitchenProductImage src={p.image}/><b>{p.name}</b><span>${money(p.price)}</span></button>)}</div></section>
         <QuickMenuSection index="2" title="Complementos" description="Agrégalos directamente a la cuenta." items={complements} onChoose={item=>addSimple(item,'addon')}/>
         <QuickMenuSection index="3" title="Bebidas" description="Selecciona las bebidas que necesites." items={drinks} onChoose={item=>addSimple(item,'drink')}/>
         <QuickMenuSection index="4" title="Extras" description="Se pueden pedir solos, sin armar un Chi-nito." items={standaloneExtras} onChoose={item=>addSimple(item,'addon')}/>
         {takeaway.length>0&&<section className="manual-section"><div className="manual-section-title"><span>5</span><div><h3>Guisados para llevar</h3><p>Agrega medio litro o un litro.</p></div></div><div className="manual-takeaway-grid">{takeaway.map(item=><div key={item.slug}><b>{item.name}</b><div>{Number(item.metadata?.half_price)>0&&<button onClick={()=>addSimple(item,'takeaway','1/2 litro',item.metadata.half_price)}>1/2 L · ${money(item.metadata.half_price)}</button>}{Number(item.metadata?.liter_price)>0&&<button onClick={()=>addSimple(item,'takeaway','1 litro',item.metadata.liter_price)}>1 L · ${money(item.metadata.liter_price)}</button>}</div></div>)}</div></section>}
       </div>

       <aside className="table-side-panel">
         <section className="table-new-block">
           <div className="table-side-heading"><div><span>NUEVA COMANDA</span><h3>Productos nuevos</h3><p>Imprime cocina cuando quieras; agregar a la cuenta no imprime.</p></div><b>{newCount}</b></div>
           <div className="manual-cart-items table-new-items">{cart.length===0?<div className="manual-cart-empty table-cart-empty"><ShoppingBag size={30}/><p>Selecciona productos del menú para comenzar una nueva comanda.</p></div>:cart.map(row=><div className="manual-cart-row" key={row.key}><div><b>{row.label}</b><span>{row.detail}</span><strong>${money(row.unit*Number(row.payload.quantity||1))}</strong></div><div className="manual-cart-qty"><button onClick={()=>changeCartQty(row.key,-1)}><Minus size={13}/></button><b>{row.payload.quantity||1}</b><button onClick={()=>changeCartQty(row.key,1)}><Plus size={13}/></button></div></div>)}</div>
           <div className="table-new-total"><span>Total nuevo</span><strong>${money(total)}</strong></div>
           {error&&<p className="manual-order-error">{error}</p>}
           <div className="table-new-actions"><button className="table-print-kitchen" disabled={busy||!cart.length} onClick={printDraft}><Printer size={17}/> Imprimir cocina</button><button className="manual-submit table-add-submit" disabled={busy||!cart.length} onClick={addToAccount}>{busy?'Guardando…':<>Agregar a la cuenta <Plus size={17}/></>}</button></div>
         </section>

         <section className={`table-account-block ${tab?'open':'empty'}`}>
           <div className="table-account-block-head"><div><span>YA COMANDADO</span><h3>{tab?'Cuenta abierta':'Sin cuenta abierta'}</h3><p>{tab?`Abierta ${new Date(tab.opened_at).toLocaleString('es-MX',{day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'})}`:'Aparecerá aquí después de enviar la primera comanda.'}</p></div><div><small>TOTAL CUENTA</small><strong>${money(currentTotal)}</strong></div></div>
           <div className="table-existing-items table-existing-items-side">{existingItems.length?existingItems.map(item=><KitchenItem key={item.id} item={item}/>):<div className="table-existing-empty"><Check size={20}/><span>Todavía no hay productos comandados.</span></div>}</div>
           {tab&&currentTotal>0&&<div className="table-account-actions">
             <button className="table-charge-button" disabled={cart.length>0} title={cart.length?'Primero agrega los productos nuevos a la cuenta.':'Cobrar cuenta'} onClick={()=>setPaymentOpen(true)}><Banknote size={19}/> Cobrar cuenta · ${money(currentTotal)}</button>
             <button className="table-prebill-button" disabled={cart.length>0} title={cart.length?'Primero agrega los productos nuevos a la cuenta.':'Imprimir cuenta para cobrar'} aria-label="Imprimir cuenta para cobrar" onClick={()=>printTablePreBill(tab)}><Printer size={20}/></button>
           </div>}
         </section>
       </aside>
     </div>
   </section>
   {configProduct&&<ProductConfiguratorModal product={configProduct} bases={bases} guisados={guisados} extras={extras} onClose={()=>setConfigProduct(null)} onAdd={row=>setCart(prev=>[...prev,row])} contextLabel="nueva comanda"/>}
   {paymentOpen&&tab&&<TablePaymentModal tab={tab} onClose={()=>setPaymentOpen(false)} onConfirmed={()=>{setPaymentOpen(false);onPaid()}}/>}
 </div>
}

function Counter({label,n}){return <div><span>{label}</span><b>{n}</b></div>}

function OrderLane({title,subtitle,count,tone,children}){
 return <section className={`order-lane ${tone}`}><div className="lane-head"><div><span>{title}</span><small>{subtitle}</small></div><b>{count}</b></div><div className="lane-list">{children}</div></section>
}

function LaneEmpty({icon,title,text}){return <div className="lane-empty">{icon}<h3>{title}</h3><p>{text}</p></div>}

function Ticket({order,now,onAcknowledge,onDetails,onAdvance}){
 const acknowledged=Boolean(order.kitchen_acknowledged_at)||!isAppOrder(order)
 const isReady=order.status==='Listo'
 return <article className={`ticket compact-ticket ${order.status.toLowerCase()} ${acknowledged?'acknowledged':'unacknowledged'} order-kind-${orderKind(order)}`}>
   <div className="ticket-top compact-ticket-top"><div><span>{order.order_number}</span><b>{order.customer_name}</b></div><span className={`k-order-kind kind-${orderKind(order)}`}>{orderKindLabel(order)}</span></div>
   <div className="k-order-destination">{orderKind(order)==='delivery'?<>Destino: <strong>{order.delivery_zone||'Domicilio'}</strong></>:orderKind(order)==='pickup'?<>Recoger: <strong>{displayPickupLabel(order.pickup_label)||'En sucursal'}</strong></>:<>Pedido creado en <strong>mostrador</strong></>}</div>

   {isAppOrder(order)&&<div className="k-elapsed-timer"><Clock3 size={15}/><span>Tiempo desde pedido</span><b>{elapsedLabel(elapsedSeconds(order.created_at,order.delivered_at||now))}</b></div>}
   <div className="compact-ticket-actions">
     {isAppOrder(order)&&<button className={`acknowledge ${acknowledged?'done':''}`} disabled={acknowledged} onClick={onAcknowledge}><Check size={17}/> Enterado</button>}
     <button className="details-button" onClick={onDetails}><Eye size={17}/> Ver detalles</button>
   </div>

   <div className="compact-ticket-print-actions">
     <button onClick={()=>printOrderPreBill(order)}><Printer size={17}/> Ticket por cobrar</button>
     <button onClick={()=>printKitchenTicket(order)}><Printer size={17}/> Ticket cocina</button>
   </div>

   <button className={`compact-ticket-advance ${isReady?'deliver':''}`} onClick={onAdvance}>
     {isReady?<Check size={18}/>:<Flame size={18}/>} {isReady?(order.delivery_type==='delivery'?'Sale a ruta':'Entregar pedido'):'Marcar listo'}
   </button>
 </article>
}

function OrderDetailsModal({order,now,onClose,onAcknowledge,onAdvance}){
 const acknowledged=Boolean(order.kitchen_acknowledged_at)||!isAppOrder(order)
 const subtotal=orderSubtotal(order)
 return <div className="order-detail-overlay" onMouseDown={onClose}>
   <section className="order-detail-modal" onMouseDown={e=>e.stopPropagation()}>
     <header><div><span>PEDIDO {order.order_number} · {orderKindLabel(order)}</span><h2>{order.customer_name}</h2><p>{orderKind(order)==='delivery'?`Entrega a domicilio · ${order.delivery_zone||'Zona sin especificar'}`:orderKind(order)==='pickup'?`Recoger en sucursal · ${displayPickupLabel(order.pickup_label)}`:'Pedido de mostrador'}</p></div><button onClick={onClose} aria-label="Cerrar"><X size={21}/></button></header>
     <div className="order-detail-body">
       <div className="order-detail-meta"><div><span>Estado</span><b>{order.status}</b></div><div><span>Pago</span><b>{paymentLabel(order)} · {paymentStatusLabel(order)}</b></div><div><span>Recibido</span><b>{thermalDate(order.created_at)}</b></div></div>
       <section className="k-customer-detail"><h3>Datos del cliente y entrega</h3><div className="k-customer-detail-grid"><div><span>Cliente</span><strong>{order.customer_name||'Sin nombre'}</strong></div><div><span>Teléfono</span>{order.customer_phone?<a href={`tel:${String(order.customer_phone).replace(/[^+\d]/g,'')}`}>{order.customer_phone}</a>:<strong>Sin teléfono</strong>}</div><div><span>Tipo de pedido</span><strong>{orderKindLabel(order)}</strong></div>{orderKind(order)==='pickup'&&<div><span>Horario de recogida</span><strong>{displayPickupLabel(order.pickup_label)||'Lo antes posible'}</strong></div>}</div>{orderKind(order)==='delivery'&&<div className="k-detail-address"><span>Dirección de entrega</span><strong>{formatDeliveryAddress(order.delivery_address)}</strong><p><b>Colonia:</b> {order.delivery_zone||'Sin colonia'}</p>{order.delivery_address?.name&&<p><b>Guardada como:</b> {order.delivery_address.name}</p>}{order.delivery_address?.references&&<p><b>Referencias:</b> {order.delivery_address.references}</p>}</div>}</section>
       {isAppOrder(order)&&<section className="k-detail-timing"><h3>Tiempo del pedido</h3><div><Clock3 size={17}/><span>Transcurrido desde que llegó</span><strong>{elapsedLabel(elapsedSeconds(order.created_at,order.delivered_at||now))}</strong></div><small>{order.kitchen_acknowledged_at?'Cocina confirmó que recibió el pedido.':'Pendiente de Enterado · la alerta seguirá sonando si está activada.'}</small></section>}
       <section><h3>Productos</h3><div className="detail-items">{(order.order_items||[]).map(i=><KitchenItem item={i} key={i.id}/>)}</div></section>
       <section className="order-financial-detail"><h3>Desglose</h3><div><span>Subtotal</span><b>{thermalMoney(subtotal)}</b></div>{Number(order.rain_delivery_fee||0)>0&&<div><span>Envío con lluvia</span><b>+{thermalMoney(order.rain_delivery_fee)}</b></div>}{Number(order.first_order_discount||0)>0&&<div className="discount"><span>Regalo primer pedido</span><b>−{thermalMoney(order.first_order_discount)}</b></div>}{Number(order.cashback_used||0)>0&&<div className="discount"><span>Cashback</span><b>−{thermalMoney(order.cashback_used)}</b></div>}<div className="total"><span>Total</span><b>{thermalMoney(order.total)}</b></div></section>
     </div>
     <footer>
       {!acknowledged&&<button className="acknowledge-detail" onClick={onAcknowledge}><Check size={17}/> Enterado</button>}
       <button onClick={()=>printKitchenTicket(order)}><Printer size={17}/> Ticket cocina</button>
       <button onClick={()=>printOrderPreBill(order)}><Printer size={17}/> Ticket por cobrar</button>
       <button className="advance-detail" onClick={onAdvance}>{order.status==='Listo'?<Check size={17}/>:<Flame size={17}/>} {order.status==='Listo'?(order.delivery_type==='delivery'?'Sale a ruta':'Entregar pedido'):'Marcar como listo'}</button>
     </footer>
   </section>
 </div>
}

function ScheduledOrdersModal({orders,now,onClose}){
 return <div className="scheduled-orders-overlay" onMouseDown={onClose}>
   <section className="scheduled-orders-modal" onMouseDown={e=>e.stopPropagation()}>
     <header><div><span>PEDIDOS PROGRAMADOS</span><h2>Próximos pedidos</h2><p>Se moverán automáticamente a Preparando 15 minutos antes de la hora elegida.</p></div><button onClick={onClose} aria-label="Cerrar"><X size={21}/></button></header>
     <div className="scheduled-orders-list">
       {orders.length===0?<div className="scheduled-orders-empty"><Clock3 size={34}/><h3>No hay pedidos programados</h3><p>Los pedidos con horario futuro aparecerán aquí hasta 15 minutos antes de su pickup.</p></div>:orders.map(order=>{
         const minutes=minutesUntilPickup(order,now)
         return <article className="scheduled-order-card" key={order.id}>
           <div className="scheduled-order-time"><Clock3 size={18}/><strong>{order.pickup_label}</strong><span>{minutes>60?`en ${Math.floor(minutes/60)} h ${minutes%60} min`:`en ${Math.max(0,minutes)} min`}</span></div>
           <div className="scheduled-order-main"><div className="scheduled-order-title"><span>{order.order_number}</span><b>{order.customer_name}</b></div><p>{(order.order_items||[]).map(i=>`${i.quantity>1?`${i.quantity}× `:''}${i.name}`).join(' · ')}</p><small>{order.customer_phone||'Sin teléfono'} · ${Number(order.total||0).toFixed(2)}</small></div>
         </article>
       })}
     </div>
   </section>
 </div>
}

function KitchenItem({item}){
 const extras=(item.extras||[]).map(e=>`${e.quantity>1?`${e.quantity}× `:''}${e.name}`).join(', ')
 const guisados=Array.isArray(item.guisados)?item.guisados.join(' · '):''
 return <div className="item"><strong>{item.quantity>1?`${item.quantity} × `:''}{item.name}</strong>{item.base_name&&<span>BASE · {item.base_name}</span>}{item.variant&&<span>{item.variant}</span>}{guisados&&<p>{guisados}</p>}{extras&&<p><b>Extras:</b> {extras}</p>}</div>
}

const maxGuisadosFor=(product)=>Math.max(1,Math.min(10,Number(product?.metadata?.max_guisados||({'chi-nito-1':1,'chi-nito-2':2,'chi-nito-3':3}[product?.slug])||1)))
const money=(n)=>Number(n||0).toFixed(2)
// Miniaturas locales livianas para equipos de Cocina con recursos limitados.
// Si Panel carga una imagen personalizada/remota, se utiliza su URL original.
const kitchenThumb=(src)=>{
 const value=String(src||'/logo.jpg')
 const match=value.match(/^\/img\/product\/([a-z0-9-]+)\.(?:jpg|jpeg|png|webp)$/i)
 return match?`/img/kitchen-thumb/${match[1]}.webp`:value
}
function KitchenProductImage({src,alt='',className=''}){
 const original=src||'/logo.jpg'
 const thumb=kitchenThumb(original)
 return <img className={className} src={thumb} alt={alt} loading="lazy" decoding="async" onError={e=>{if(e.currentTarget.src.endsWith(thumb)&&thumb!==original)e.currentTarget.src=original}}/>
}
function QuickMenuSection({index,title,description,items,onChoose}){
 if(!items.length)return null
 return <section className="manual-section quick-menu-section">
   <div className="manual-section-title"><span>{index}</span><div><h3>{title}</h3><p>{description}</p></div></div>
   <div className="manual-simple-grid">{items.map(item=><button key={item.slug} type="button" onClick={()=>onChoose(item)}><KitchenProductImage src={item.image}/><div><b>{item.name}</b><span>${money(item.price)}</span></div><Plus size={16}/></button>)}</div>
 </section>
}


function NewOrderModal({menu,onClose,onCreated}){
 const active=useMemo(()=>menu.filter(x=>x.active!==false),[menu])
 const products=useMemo(()=>active.filter(x=>x.category==='Chi-nito'),[active])
 const bases=useMemo(()=>active.filter(x=>x.category==='Base'),[active])
 const guisados=useMemo(()=>active.filter(x=>x.category==='Guisado'),[active])
 const extras=useMemo(()=>active.filter(x=>['Bebida','Complemento','Extra'].includes(x.category)),[active])
 const complements=useMemo(()=>active.filter(x=>x.category==='Complemento'),[active])
 const drinks=useMemo(()=>active.filter(x=>x.category==='Bebida'),[active])
 const standaloneExtras=useMemo(()=>active.filter(x=>x.category==='Extra'),[active])
 const takeaway=useMemo(()=>guisados.filter(x=>x.metadata?.sell_by_volume!==false&&(Number(x.metadata?.half_price)>0||Number(x.metadata?.liter_price)>0)),[guisados])
 const [customerName,setCustomerName]=useState('')
 const [customerPhone,setCustomerPhone]=useState('')
 const [pickup,setPickup]=useState('Lo antes posible · 10–15 min')
 const [rainDelivery,setRainDelivery]=useState(false)
 const [sendDelivery,setSendDelivery]=useState(false)
 const [deliveryZones,setDeliveryZones]=useState([])
 const [deliveryStreet,setDeliveryStreet]=useState('')
 const [deliveryNumber,setDeliveryNumber]=useState('')
 const [deliveryInterior,setDeliveryInterior]=useState('')
 const [deliveryZoneId,setDeliveryZoneId]=useState('')
 const [deliveryReferences,setDeliveryReferences]=useState('')
 useEffect(()=>{
   let live=true
   supabase.from('delivery_zones').select('id,name,fee').eq('active',true).order('name').then(({data,error})=>{
     if(!live)return
     if(error)setError('No se pudieron cargar las colonias: '+error.message)
     else setDeliveryZones(data||[])
   })
   return ()=>{live=false}
 },[])
 const chosenZone=deliveryZones.find(z=>z.id===deliveryZoneId)
 const deliveryCost=sendDelivery?Number(chosenZone?.fee||0):0
 const [configProduct,setConfigProduct]=useState(null)
 const [cart,setCart]=useState([])
 const [busy,setBusy]=useState(false)
 const [error,setError]=useState('')

 const addSimple=(item,kind,variant=null,priceOverride=null)=>{
   const unit=Number((priceOverride ?? item.price) || 0)
   setCart(prev=>[...prev,{key:`simple-${Date.now()}-${Math.random()}`,label:item.name,detail:variant||item.category,unit,payload:{kind,catalog_slug:item.slug,quantity:1,variant}}])
 }
 const changeCartQty=(key,delta)=>setCart(prev=>prev.flatMap(row=>{
   if(row.key!==key)return [row]
   const quantity=Math.max(0,Math.min(20,Number(row.payload.quantity||1)+delta))
   return quantity?[{...row,payload:{...row.payload,quantity}}]:[]
 }))
 const productsTotal=cart.reduce((s,row)=>s+row.unit*Number(row.payload.quantity||1),0)
 const total=productsTotal+deliveryCost+(rainDelivery?30:0)
 const submit=async()=>{
   setError('')
   if(!cart.length){setError('Agrega al menos un producto al pedido.');return}
   if(sendDelivery&&(!deliveryStreet.trim()||!deliveryNumber.trim()||!chosenZone)){
     setError('Para envío a domicilio, captura la calle, número exterior y colonia.');return
   }
   setBusy(true)
   const rpcName=sendDelivery?'create_staff_delivery_order':'create_staff_order'
   const params={p_customer_name:customerName,p_customer_phone:customerPhone,p_pickup_label:pickup,p_items:cart.map(row=>row.payload),p_rain_delivery:rainDelivery}
   if(sendDelivery){
     params.p_zone_id=deliveryZoneId
     params.p_delivery_address={street:deliveryStreet.trim(),exterior_number:deliveryNumber.trim(),interior_number:deliveryInterior.trim(),references:deliveryReferences.trim()}
   }
   const {error:rpcError}=await supabase.rpc(rpcName,params)
   setBusy(false)
   if(rpcError){setError(rpcError.message||'No se pudo crear el pedido.');return}
   onCreated()
 }

 return <div className="manual-order-overlay" onMouseDown={onClose}>
   <section className="manual-order-modal" onMouseDown={e=>e.stopPropagation()}>
     <header className="manual-order-head"><div><span>NUEVO PEDIDO RÁPIDO</span><h2>Captura desde cocina</h2><p>Selecciona un Chi-nito y personalízalo en una ventana independiente.</p></div><button onClick={onClose} aria-label="Cerrar"><X size={22}/></button></header>
     <div className="manual-order-body">
       <div className="manual-order-builder">
         <section className="manual-customer">
           <label><UserRound size={16}/><span>Nombre del cliente</span><input value={customerName} onChange={e=>setCustomerName(e.target.value)} placeholder="Mostrador"/></label>
           <label><Phone size={16}/><span>Teléfono</span><input value={customerPhone} onChange={e=>setCustomerPhone(e.target.value)} placeholder="Opcional"/></label>
           <label className="wide"><Clock3 size={16}/><span>{sendDelivery?'Hora de entrega':'Pickup'}</span><select value={pickup} onChange={e=>setPickup(e.target.value)}><option>Lo antes posible · 10–15 min</option><option>En 15 minutos</option><option>En 30 minutos</option><option>En 45 minutos</option></select></label>
           <label className={`rain-fee-toggle wide ${sendDelivery?'active':''}`}><Truck size={18}/><span><b>Envío a domicilio</b><small>Marca para capturar la dirección y elegir una colonia.</small></span><input type="checkbox" checked={sendDelivery} onChange={e=>setSendDelivery(e.target.checked)}/></label>
           {sendDelivery&&<div className="quick-delivery-fields">
             <div className="quick-delivery-heading"><Truck size={17}/><b>Datos de entrega</b></div>
             <label className="quick-delivery-street"><span>Calle *</span><input value={deliveryStreet} onChange={e=>setDeliveryStreet(e.target.value)} placeholder="Nombre de la calle"/></label>
             <label><span>Número exterior *</span><input value={deliveryNumber} onChange={e=>setDeliveryNumber(e.target.value)} placeholder="Número exterior"/></label>
             <label><span>Interior (opcional)</span><input value={deliveryInterior} onChange={e=>setDeliveryInterior(e.target.value)} placeholder="Depto. / local"/></label>
             <label className="quick-delivery-street"><span>Colonia *</span><select value={deliveryZoneId} onChange={e=>setDeliveryZoneId(e.target.value)}><option value="">Selecciona una colonia</option>{deliveryZones.map(z=><option key={z.id} value={z.id}>{z.name} · ${money(z.fee)}</option>)}</select></label>
             <label className="quick-delivery-street"><span>Referencias (opcional)</span><textarea rows={2} value={deliveryReferences} onChange={e=>setDeliveryReferences(e.target.value)} placeholder="Color de casa, portón, indicaciones para llegar…"/></label>
           </div>}
           <label className={`rain-fee-toggle wide ${rainDelivery?'active':''}`}><CloudRain size={18}/><span><b>Envío con lluvia +$30</b><small>Se cobra por separado del envío normal y aparece en el ticket.</small></span><input type="checkbox" checked={rainDelivery} onChange={e=>setRainDelivery(e.target.checked)}/></label>
         </section>
         <section className="manual-section"><div className="manual-section-title"><span>1</span><div><h3>Elige un Chi-nito</h3><p>Toca uno para abrir su personalizador.</p></div></div><div className="manual-product-grid">{products.map(p=><button key={p.slug} onClick={()=>setConfigProduct(p)}><KitchenProductImage src={p.image}/><b>{p.name}</b><span>${money(p.price)}</span></button>)}</div></section>
         <QuickMenuSection index="2" title="Complementos" description="Agrégalos directamente al pedido." items={complements} onChoose={item=>addSimple(item,'addon')}/>
         <QuickMenuSection index="3" title="Bebidas" description="Selecciona las bebidas que necesites." items={drinks} onChoose={item=>addSimple(item,'drink')}/>
         <QuickMenuSection index="4" title="Extras" description="Se pueden pedir solos, sin armar un Chi-nito." items={standaloneExtras} onChoose={item=>addSimple(item,'addon')}/>
         {takeaway.length>0&&<section className="manual-section"><div className="manual-section-title"><span>5</span><div><h3>Guisados para llevar</h3><p>Agrega medio litro o un litro.</p></div></div><div className="manual-takeaway-grid">{takeaway.map(item=><div key={item.slug}><b>{item.name}</b><div>{Number(item.metadata?.half_price)>0&&<button onClick={()=>addSimple(item,'takeaway','1/2 litro',item.metadata.half_price)}>1/2 L · ${money(item.metadata.half_price)}</button>}{Number(item.metadata?.liter_price)>0&&<button onClick={()=>addSimple(item,'takeaway','1 litro',item.metadata.liter_price)}>1 L · ${money(item.metadata.liter_price)}</button>}</div></div>)}</div></section>}
       </div>
       <aside className="manual-cart"><div className="manual-cart-head"><div><span>PEDIDO</span><h3>Resumen</h3></div><b>{cart.reduce((s,r)=>s+Number(r.payload.quantity||1),0)}</b></div><div className="manual-cart-items">{cart.length===0?<div className="manual-cart-empty"><ShoppingBag size={30}/><p>Agrega productos para comenzar.</p></div>:cart.map(row=><div className="manual-cart-row" key={row.key}><div><b>{row.label}</b><span>{row.detail}</span><strong>${money(row.unit*Number(row.payload.quantity||1))}</strong></div><div className="manual-cart-qty"><button onClick={()=>changeCartQty(row.key,-1)}><Minus size={13}/></button><b>{row.payload.quantity||1}</b><button onClick={()=>changeCartQty(row.key,1)}><Plus size={13}/></button></div></div>)}</div><div className="quick-order-fees">{sendDelivery&&<div><span>Envío {chosenZone?.name||'(elige colonia)'}</span><b>+${money(deliveryCost)}</b></div>}{rainDelivery&&<div><span>Envío con lluvia</span><b>+$30.00</b></div>}</div><div className="manual-cart-total"><span>Total</span><strong>${money(total)}</strong></div>{error&&<p className="manual-order-error">{error}</p>}<button className="manual-submit" disabled={busy||!cart.length} onClick={submit}>{busy?'Creando pedido…':<>Enviar a Preparando <Flame size={17}/></>}</button></aside>
     </div>
   </section>
   {configProduct&&<ProductConfiguratorModal product={configProduct} bases={bases} guisados={guisados} extras={extras} onClose={()=>setConfigProduct(null)} onAdd={row=>setCart(prev=>[...prev,row])} contextLabel="pedido"/>}
 </div>
}

function KitchenLogin({error}){
 const [email,setEmail]=useState('');const [password,setPassword]=useState('');const [busy,setBusy]=useState(false);const [message,setMessage]=useState(error||'')
 useEffect(()=>setMessage(error||''),[error])
 const login=async(e)=>{e.preventDefault();setBusy(true);setMessage('');const {error:loginError}=await supabase.auth.signInWithPassword({email,password});if(loginError)setMessage(loginError.message);setBusy(false)}
 return <div className="k-auth"><form className="k-auth-card" onSubmit={login}><img src="/logo.jpg" alt="Chi-nito"/><span className="eyebrow">ACCESO DE PERSONAL</span><h1>Kitchen Mode</h1><label>Correo<input type="email" required value={email} onChange={e=>setEmail(e.target.value)}/></label><label>Contraseña<input type="password" required value={password} onChange={e=>setPassword(e.target.value)}/></label>{message&&<p className="k-auth-error">{message}</p>}<button disabled={busy}>{busy?'Entrando…':'Entrar a cocina'}</button></form></div>
}
function SetupMissing(){return <div className="k-auth"><div className="k-auth-card"><img src="/logo.jpg" alt="Chi-nito"/><h1>Kitchen Mode</h1><p>Faltan <b>VITE_SUPABASE_URL</b> y <b>VITE_SUPABASE_ANON_KEY</b> en Vercel.</p></div></div>}

const formatDeliveryAddress=a=>a?`${a.street||''} ${a.exterior_number||''}${a.interior_number?`, Int. ${a.interior_number}`:''}, ${a.postal_code||''}${a.references?` · ${a.references}`:''}`:'Sin dirección'
function RouteModal({order,couriers,onClose,onDone}){
 const [courierId,setCourierId]=useState(''),[error,setError]=useState(''),[busy,setBusy]=useState(false)
 const send=async()=>{if(!courierId){setError('Selecciona un repartidor.');return}const courier=couriers.find(c=>c.id===courierId);const popup=reserveThermalPrint();setBusy(true);const {error:err}=await supabase.rpc('dispatch_delivery_order',{p_order_id:order.id,p_courier_id:courierId});setBusy(false);if(err){popup?.close();setError(err.message);return}printSaleTicket({...order,courier_name:courier.name,courier_phone:courier.phone,status:'En camino'},popup);onDone()}
 return <div className="table-payment-overlay"><section className="table-payment-modal"><header><h2>Sale a ruta · {order.order_number}</h2><button onClick={onClose}><X/></button></header><div className="table-payment-body"><p>{formatDeliveryAddress(order.delivery_address)} · {order.delivery_zone}</p><label>Repartidor<select value={courierId} onChange={e=>setCourierId(e.target.value)}><option value="">Seleccionar</option>{couriers.map(c=><option key={c.id} value={c.id}>{c.name} · {c.phone}</option>)}</select></label>{error&&<p>{error}</p>}<button className="advance" disabled={busy} onClick={send}>Confirmar salida e imprimir ticket</button></div></section></div>
}
function DeliveryCompleteModal({order,onClose,onDone}){
 const method=order.requested_payment||'cash';const [folio,setFolio]=useState(''),[cash,setCash]=useState(''),[error,setError]=useState(''),[busy,setBusy]=useState(false)
 const amount=Number(order.total||0)+Number(order.tip_amount||0)+Number(order.delivery_fee||0)
 const done=async()=>{setError('');if(method==='terminal'&&!folio.trim()){setError('Captura el folio de la terminal.');return}if(method==='cash'&&Number(cash)<amount){setError('El efectivo recibido es menor al total.');return}setBusy(true);const {error:err}=await supabase.rpc('complete_delivery_order',{p_order_id:order.id,p_folio:method==='terminal'?folio:null,p_cash_received:method==='cash'?Number(cash):null});setBusy(false);if(err){setError(err.message);return}onDone()}
 return <div className="table-payment-overlay"><section className="table-payment-modal"><header><h2>Pedido entregado · {order.order_number}</h2><button onClick={onClose}><X/></button></header><div className="table-payment-body"><p>Total con envío y propina: <b>{thermalMoney(amount)}</b></p>{method==='terminal'&&<label>Folio terminal<input value={folio} onChange={e=>setFolio(e.target.value)}/></label>}{method==='cash'&&<><label>Efectivo recibido<input type="number" min={amount} value={cash} onChange={e=>setCash(e.target.value)}/></label><p>Cambio: {thermalMoney(Math.max(0,Number(cash||0)-amount))}</p></>}{method==='online'&&<p>Pagado en línea. Solo confirma la entrega.</p>}{error&&<p>{error}</p>}<button className="advance" disabled={busy} onClick={done}>Confirmar entrega</button></div></section></div>
}
