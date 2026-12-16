
'use strict'
const $ = (q, root = document) => root.querySelector(q)
const glyph = (name, cls = '') => '<svg class="glyph '+cls+'" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><use href="#i-'+name+'"/></svg>'
const e = x => String(x ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
const cash = x => new Intl.NumberFormat('en-US',{style:'currency',currency:'USD',maximumFractionDigits:2,minimumFractionDigits:x % 100 ? 2 : 0}).format(x/100)
const sign = x => (x >= 0 ? '+' : '−') + cash(Math.abs(x))
const tag = (s,c = '') => '<span class="chip '+c+'">'+e(s)+'</span>'
const snap = {
  ahri:{id:'RIFT.OGN.303.SIG.EN.F',name:'Ahri – Nine-Tailed Fox',game:'Riftbound',variant:'Signature',code:'OGN 303*',finish:'Foil',art:'ahri',guide:415000,series:[338000,354000,346000,380000,398000,415000]},
  alt:{id:'RIFT.OGN.303.OVR.EN.F',name:'Ahri – Nine-Tailed Fox',game:'Riftbound',variant:'Overnumbered',code:'OGN 303',finish:'Foil',art:'alt',guide:20500,series:[16600,17100,18900,18100,19300,20500]},
  luffy:{id:'OP.OP05.119.MANGA.EN.F',name:'Monkey D. Luffy',game:'One Piece',variant:'Manga Rare',code:'OP05-119',finish:'Foil',art:'luffy',guide:295000,series:[233000,255000,248000,273000,282000,295000]},
  greninja:{id:'PKM.TWM.214.SIR.EN.F',name:'Greninja ex',game:'Pokémon',variant:'Special Illustration Rare',code:'TWM 214/167',finish:'Holo',art:'greninja',guide:35800,series:[29100,30200,30800,32700,33900,35800]}
}
const cards = Object.keys(snap)
const initial = () => ({
  role:'',checked:true,share:true,wanted:['ahri','luffy','greninja'],found:[],
  lots:{ahri:{owned:1,reserved:1,ask:420000,cost:310000,shared:true},alt:{owned:2,reserved:1,ask:21000,cost:14400,shared:true},luffy:{owned:2,reserved:0,ask:300000,cost:245000,shared:false},greninja:{owned:1,reserved:0,ask:36500,cost:27000,shared:false}},
  sales:[{card:'greninja',paid:35000,cost:26700}],trades:[{out:'alt',into:'greninja',cash:-9000,net:1900}]
})
// Preview data lives only in this page, never in Rarebox's saved collection.
let state=initial()
let route='floor', tab='listings', lastCode='', scanMessage='', toastTimer
function store(){}
function tell(s){const node=$('#toast');node.textContent=s;node.hidden=false;clearTimeout(toastTimer);toastTimer=setTimeout(()=>node.hidden=true,3150)}
function available(k){const l=state.lots[k];return state.checked && state.share && l.shared && l.reserved > 0}
const visible = () => cards.filter(available)
const reserves = () => cards.reduce((n,k)=>n+state.lots[k].reserved,0)
const salesGross = () => state.sales.reduce((n,s)=>n+s.paid,0)
const cashTaken = () => salesGross() + state.trades.reduce((n,t)=>n+t.cash,0)
const profit = () => state.sales.reduce((n,s)=>n+s.paid-s.cost,0)
const invValue = () => cards.reduce((n,k)=>n+state.lots[k].reserved*snap[k].guide,0)
const collection = () => cards.reduce((n,k)=>n+state.lots[k].owned*snap[k].guide,0)
function code(k){return 'RB1:B14:'+snap[k].id}
function meta(k){const c=snap[k];return c.game+' · '+c.code+' · '+c.variant+' · EN '+c.finish}
function mini(k){return '<span aria-hidden="true" class="mini '+snap[k].art+'"></span>'}
function button(label, key, val, cls = '', icon = ''){return '<button type="button" class="btn '+cls+'" data-'+key+'="'+e(val)+'">'+(icon?glyph(icon):'')+e(label)+'</button>'}
const nav = [['floor','Show pass','floor'],['hunt','My wantlist','hunt'],['scan','Scan','scan'],['booth','Booth B14','booth'],['trade','Trade desk','trade']]
function drawNav(){
  const roleNav=state.role==='vendor'?nav.filter(n=>['booth','trade'].includes(n[0])):nav.filter(n=>['floor','hunt','scan'].includes(n[0]))
  for(const container of ['railnav','dock']){
    $('#'+container).innerHTML=roleNav.filter(n=>container==='dock'||n[0]!=='scan').map(([id,label,icon])=>'<button '+(id==='scan'?'data-action="scan"':'data-go="'+id+'"')+' class="'+(route===id?'active ':'')+(id==='scan'?'scan-nav':'')+'"'+(route===id?' aria-current="page"':'')+'>'+glyph(icon)+'<span>'+label+'</span>'+(container==='railnav'&&id==='hunt'?'<span class="counter">'+state.wanted.length+'</span>':'')+'</button>').join('')
  }
  let roleBtn=$('#role-switch')
  if(!roleBtn){
    roleBtn=document.createElement('button')
    roleBtn.id='role-switch'
    roleBtn.className='btn smallbtn'
    roleBtn.dataset.action='roles'
    $('.top-right').prepend(roleBtn)
  }
  roleBtn.textContent = state.role ? (state.role==='vendor'?'Vendor ▾':'Collector ▾') : 'Choose role'
}
function selectRoute(next){
  route=next
  if(next==='hunt') state.role='collector'
  if(next==='booth'||next==='trade') state.role='vendor'
  store();draw();window.scrollTo(0,0)
  $('#page-title')?.focus({preventScroll:true})
}
function roleChoice(role){
  state.role=role
  selectRoute(role==='collector'?'floor':'booth')
  tell(role==='collector'?'Collector view active.':'Vendor station open.')
}
function head(kicker,title,line,action=''){return '<div class="page-head"><div><div class="eyebrow">'+kicker+'</div><h1 id="page-title" tabindex="-1">'+title+'</h1><p>'+line+'</p></div>'+action+'</div>'}
function boxHead(kicker,title,action=''){return '<div class="box-top"><div>'+(kicker?'<div class="eyebrow">'+kicker+'</div>':'')+'<h2>'+title+'</h2></div>'+action+'</div>'}
function floor(){
  const topWanted=state.wanted.slice(0,3).map(k=>'<div class="cardrow">'+mini(k)+'<div><strong>'+snap[k].name+'</strong><small>'+meta(k)+'</small></div>'+(state.found.includes(k)?tag('FOUND','green'):available(k)?tag('B14','green'):tag('HUNTING'))+'</div>').join('')
  return $('#hero').innerHTML+
  '<div class="event-strip"><span>'+glyph('pin')+' Mérida Card Show · Hall B</span><span>'+glyph('clock')+' Sat, Jan 23 · 10–18 h</span><span>Fictional event</span></div>'+
  (!state.role?'<section class="offer" style="margin-top:14px"><div><b>How are you visiting?</b><p>Open your collector show pass or your vendor station. You can switch any time.</p></div><div class="row-actions">'+button('Collector','role','collector','smallbtn strong','hunt')+button('Vendor','role','vendor','smallbtn','booth')+'</div></section>':'')+
  '<div class="floor-grid"><section class="box">'+boxHead('01 / Your hunt','On the wantlist',button('Open list','go','hunt','smallbtn ghost','arrow'))+
    '<div class="hunt-peek">'+(topWanted || '<p class="empty">No cards on your show list yet.</p>')+'</div></section>'+
  '<section class="box station"><div class="station-header"><div><div class="eyebrow">02 / Shop at the show</div><h2>Mint Friday</h2></div><span class="boothcode">B14</span></div><p>'+(!state.checked?'Not checked in':visible().length+' visible '+(visible().length===1?'listing':'listings'))+' · see the seller’s public listings without sharing your wantlist.</p>'+button('View public booth','action','public','strong','arrow')+'</section></div>'+
  '<p class="fine">'+glyph('lock')+' On-device demo · No trackers · All prices and activity here are examples.</p>'
}
function spark(data, title){
  const lo=Math.min(...data), hi=Math.max(...data), range=hi-lo||1
  const w=410,h=120, x=i=>12+i*(w-24)/(data.length-1), y=v=>h-13-(v-lo)/range*(h-29)
  const line = data.map((v,i)=>x(i).toFixed(1)+','+y(v).toFixed(1)).join(' ')
  return '<svg viewBox="0 0 '+w+' '+h+'" style="width:100%;height:auto;max-height:145px" role="img" aria-label="'+e(title+' '+data.map(cash).join(', '))+'"><path d="M12 17h386M12 62h386M12 107h386" fill="none" stroke="#d2dacd" stroke-dasharray="4 5"/><polygon points="12,108 '+line+' 398,108" fill="#dceabd"/><polyline points="'+line+'" fill="none" stroke="#285244" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>'+data.map((v,i)=>'<circle cx="'+x(i)+'" cy="'+y(v)+'" r="3.5" fill="#285244"/>').join('')+'</svg>'
}
function ticks(labels){return '<div class="mono" aria-hidden="true" style="display:flex;justify-content:space-between;font-size:10px;margin:0 5px;color:var(--muted)">'+labels.map(s=>'<span>'+s+'</span>').join('')+'</div>'}
function market(){
  const total=collection(), samples=[651000,698000,707000,844000,986700,total], growth=((total-samples[4])/samples[4]*100)
  return '<section class="box section-pad"><div style="display:flex;justify-content:space-between;gap:10px;align-items:start"><div><div class="eyebrow dim">Collector / Monthly value</div><h2 style="margin-top:6px">'+cash(total)+'</h2></div>'+tag((growth>=0?'+':'')+growth.toFixed(1)+'% this month',growth>=0?'green':'amber')+'</div>'+
    spark(samples,'Monthly portfolio value: Aug to Jan.')+ticks(['Aug','Sep','Oct','Nov','Dec','Jan'])+'<p class="smallnote" style="margin-top:8px">Illustrative guide values; January reflects currently owned copies. This isn’t realized profit.</p></section>'
}
function hunt(){
  const rows=state.wanted.map(k=>'<article class="hunt-row">'+mini(k)+'<div><h3>'+snap[k].name+'</h3><p>'+meta(k)+'</p></div><div class="row-actions">'+button('History','history',k,'smallbtn')+button(state.found.includes(k)?'Found ✓':'Mark found','found',k,'smallbtn '+(state.found.includes(k)?'dark':''))+button('Remove','remove',k,'smallbtn ghost')+'</div></article>').join('')
  const matches=state.wanted.filter(available).filter(k=>!state.found.includes(k))
  const extra=cards.filter(k=>!state.wanted.includes(k))
  return head('01 / Collector','My wantlist','Save specific printings. Rarebox matches across the show without giving sellers your list.',button('Scan sticker','action','scan','dark','scan'))+
    '<div class="stack">'+(matches.length?'<div class="offer" id="hunt-match"><div><b>'+matches.length+' exact booth '+(matches.length===1?'match':'matches')+'</b><p>'+matches.map(k=>snap[k].name+' ('+snap[k].variant+')').join(' · ')+' · B14</p></div>'+button('Check sticker','sample',matches[0],'smallbtn')+'</div>':'')+
    '<section class="box">'+boxHead('Hunt list',state.wanted.length+' '+(state.wanted.length===1?'printing':'printings'),tag(state.found.length+' found','green'))+(rows||'<p class="empty">Your hunt list is empty.</p>')+'</section>'+
    (extra.length?'<section class="box section-pad"><h3>Add a printing</h3><div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:8px">'+extra.map(k=>button(snap[k].name+' · '+snap[k].variant,'want',k,'smallbtn','plus')).join('')+'</div></section>':'')+
    market()+'</div>'
}
function metrics(){return '<div class="metrics">'+[['Inventory guide',cash(invValue()),reserves()+' reserved copies'],['Cash collected',cash(cashTaken()),'Sales + trade cash'],['Realized sale P/L',sign(profit()),'Paid minus recorded cost']].map(([a,b,c])=>'<div class="box section-pad"><div class="eyebrow dim">'+a+'</div><h2 style="margin:6px 0 3px">'+b+'</h2><p class="smallnote">'+c+'</p></div>').join('')+'</div>'}
function inventory(){
  const row=cards.filter(k=>state.lots[k].reserved).map(k=>{
    const l=state.lots[k]
    return '<article class="hunt-row">'+mini(k)+'<div><h3>'+snap[k].name+'</h3><p>'+meta(k)+'</p><p><b>'+cash(l.ask)+' ask</b> · '+cash(l.cost)+' private cost · '+l.reserved+' reserved</p></div><div class="row-actions">'+
      button(l.shared?'Make private':'Share row','share-row',k,'smallbtn')+button('QR sticker','sticker',k,'smallbtn')+button('Edit ask','edit',k,'smallbtn')+button('Record sale','sell',k,'smallbtn dark')+button('Unlist','unlist',k,'smallbtn ghost')+'</div></article>'
  }).join('')
  return '<section class="box">'+boxHead('Booth B14','Reserved inventory',tag(visible().length+' public','green'))+(row||'<p class="empty">No cards reserved. Pick an owned lot from the Collection tab.</p>')+'</section>'
}
function lots(){
  return '<section class="box">'+boxHead('Private collection','Owned lots')+cards.map(k=>{
    const l=state.lots[k]
    return '<article class="hunt-row">'+mini(k)+'<div><h3>'+snap[k].name+'</h3><p>'+meta(k)+'</p><p><b>'+l.owned+' owned</b> · '+l.reserved+' reserved · '+(l.owned-l.reserved)+' free to reserve</p></div><div class="row-actions"><button class="btn smallbtn" data-reserve="'+k+'"'+(l.owned===l.reserved?' disabled':'')+'>Reserve for show</button></div></article>'
  }).join('')+'<p class="empty">Reserving a lot locks copies for this booth. It never creates new copies.</p></section>'
}
function ledger(){
  return '<section class="box">'+boxHead('Booth B14','Sales & trades')+
    state.sales.slice().reverse().map(s=>'<article class="hunt-row">'+mini(s.card)+'<div><h3>'+snap[s.card].name+' · sale</h3><p>'+snap[s.card].variant+' · '+cash(s.paid)+' paid · '+cash(s.cost)+' private cost</p></div><div class="row-actions">'+tag(sign(s.paid-s.cost),s.paid>=s.cost?'green':'amber')+'</div></article>').join('')+
    state.trades.slice().reverse().map(t=>'<article class="hunt-row">'+mini(t.out)+'<div><h3>'+snap[t.out].name+' → '+snap[t.into].name+'</h3><p>Trade · '+sign(t.cash)+' cash · '+sign(t.net)+' guide difference</p></div><div class="row-actions">'+tag('TRADE','purple')+'</div></article>').join('')+
    '<p class="empty">Trade guide differences are estimates and aren’t included in realized sale P/L.</p></section>'
}
function booth(){
  return head('02 / Vendor / Hall B','Booth B14','Your station for this show. Manage the table without leaving your collection.',button('See public view','action','public','dark'))+
    '<div class="stack"><div class="stationstatus"><div><h3>Mint Friday · '+(state.checked?'Checked in':'Checked out')+'</h3><p>'+(!state.share?'Sharing paused.':state.checked?'Tagged rows are visible to collectors.':'All listings are hidden until you check in.')+'</p></div><div class="row-actions">'+button(state.checked?'Check out':'Check in','action','check-in','smallbtn')+button(state.share?'Pause sharing':'Resume sharing','action','share-all','smallbtn')+'</div></div>'+
    metrics()+'<div class="tabs" aria-label="Booth sections">'+[['listings','Inventory'],['lots','Collection lots'],['ledger','Sales & trades']].map(([k,l])=>'<button class="btn smallbtn" data-tab="'+k+'" aria-pressed="'+(tab===k)+'">'+l+'</button>').join('')+'</div>'+
    ({listings:inventory,lots,ledger}[tab]())+'</div>'
}
function trade(){
  const active=cards.filter(k=>state.lots[k].reserved)
  const options=xs=>xs.map(k=>'<option value="'+k+'">'+snap[k].name+' · '+snap[k].variant+'</option>').join('')
  return head('03 / Vendor / On the floor','Trade desk','Compare exact printings and cash before completing a trade. Guide values are illustrative.')+'<div class="stack">'+
    (active.length?'<section class="box section-pad"><form id="trade-form" class="form"><div class="grid-trade"><div class="field"><label for="out-card">You give · reserved copy</label><select name="out" id="out-card">'+options(active)+'</select></div><div class="field"><label for="in-card">You get · incoming copy</label><select name="into" id="in-card">'+options(cards)+'</select></div></div><div class="field"><label for="boot">Cash you receive (USD; negative if you pay)</label><input id="boot" name="boot" type="number" value="0" step="0.01" min="-100000" max="100000" required></div><div id="trade-summary" class="receipt"></div><button class="btn dark" type="submit">Review trade</button></form></section>':'<section class="box empty">Reserve an owned lot at Booth B14 to start a trade.</section>')+
    '<section class="box section-pad"><h3>Past trades</h3><p class="smallnote" style="padding-top:4px">'+state.trades.length+' logged at this show</p><ul>'+state.trades.slice().reverse().map(t=>'<li>'+snap[t.out].name+' ('+snap[t.out].variant+') → '+snap[t.into].name+' ('+snap[t.into].variant+') · '+sign(t.cash)+' cash</li>').join('')+'</ul></section></div>'
}
function draw(){
  drawNav()
  $('#stage').innerHTML = ({floor,hunt,booth,trade}[route])()
  if(route==='trade') updateTrade()
}
const qr = {"ahri":"<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 31 31\" shape-rendering=\"crispEdges\"><path fill=\"#fffdf8\" d=\"M0 0h31v31H0z\"/><path stroke=\"#1d2d21\" d=\"M3 3.5h7m1 0h1m5 0h1m1 0h1m1 0h7M3 4.5h1m5 0h1m1 0h2m4 0h1m1 0h1m1 0h1m5 0h1M3 5.5h1m1 0h3m1 0h1m2 0h1m5 0h1m2 0h1m1 0h3m1 0h1M3 6.5h1m1 0h3m1 0h1m1 0h1m6 0h2m1 0h1m1 0h3m1 0h1M3 7.5h1m1 0h3m1 0h1m2 0h1m1 0h1m2 0h1m1 0h1m1 0h1m1 0h3m1 0h1M3 8.5h1m5 0h1m4 0h1m2 0h2m2 0h1m5 0h1M3 9.5h7m1 0h1m1 0h1m1 0h1m1 0h1m1 0h1m1 0h7M11 10.5h2m2 0h3M3 11.5h1m1 0h2m1 0h3m2 0h3m2 0h1m2 0h1m2 0h1m1 0h2M3 12.5h2m5 0h2m2 0h2m2 0h1m3 0h3m1 0h1M3 13.5h1m3 0h3m1 0h1m2 0h1m1 0h1m1 0h6m1 0h3M3 14.5h2m1 0h1m1 0h1m1 0h6m1 0h2m1 0h1m2 0h3M4 15.5h2m3 0h3m2 0h2m3 0h4m2 0h1m1 0h1M4 16.5h1m1 0h1m6 0h3m1 0h1m1 0h1m1 0h1m1 0h5M4 17.5h2m1 0h3m1 0h1m2 0h1m1 0h1m1 0h1m3 0h1m2 0h1m1 0h1M3 18.5h1m1 0h4m4 0h2m4 0h2m2 0h2m2 0h1M6 19.5h1m1 0h2m2 0h1m2 0h1m1 0h1m1 0h5m3 0h1M11 20.5h3m5 0h1m3 0h3M3 21.5h7m1 0h3m2 0h4m1 0h1m1 0h1m1 0h2M3 22.5h1m5 0h1m1 0h1m1 0h2m1 0h2m1 0h1m3 0h1m2 0h2M3 23.5h1m1 0h3m1 0h1m2 0h2m2 0h2m1 0h5m1 0h3M3 24.5h1m1 0h3m1 0h1m1 0h2m5 0h1m1 0h1m1 0h1m4 0h1M3 25.5h1m1 0h3m1 0h1m1 0h1m1 0h1m3 0h1m3 0h3m2 0h1M3 26.5h1m5 0h1m2 0h9m3 0h1m2 0h1M3 27.5h7m1 0h2m1 0h1m12 0h1\"/></svg>","alt":"<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 31 31\" shape-rendering=\"crispEdges\"><path fill=\"#fffdf8\" d=\"M0 0h31v31H0z\"/><path stroke=\"#1d2d21\" d=\"M3 3.5h7m1 0h1m4 0h1m4 0h7M3 4.5h1m5 0h1m1 0h7m1 0h1m1 0h1m5 0h1M3 5.5h1m1 0h3m1 0h1m1 0h1m3 0h1m5 0h1m1 0h3m1 0h1M3 6.5h1m1 0h3m1 0h1m2 0h2m1 0h1m1 0h1m3 0h1m1 0h3m1 0h1M3 7.5h1m1 0h3m1 0h1m1 0h1m1 0h1m1 0h1m1 0h1m1 0h1m1 0h1m1 0h3m1 0h1M3 8.5h1m5 0h1m3 0h2m1 0h2m1 0h1m1 0h1m5 0h1M3 9.5h7m1 0h1m1 0h1m1 0h1m1 0h1m1 0h1m1 0h7M13 10.5h2m2 0h1m1 0h1M3 11.5h1m2 0h6m1 0h2m4 0h2m2 0h1m1 0h3M3 12.5h2m1 0h1m1 0h1m1 0h2m2 0h1m2 0h3m2 0h1m2 0h2M5 13.5h1m1 0h1m1 0h3m3 0h2m3 0h1m1 0h5M3 14.5h6m3 0h3m1 0h3m2 0h7M3 15.5h2m2 0h1m1 0h1m5 0h3m3 0h1m1 0h1m2 0h2M3 16.5h1m1 0h2m1 0h1m3 0h1m3 0h2m1 0h2m1 0h4M3 17.5h2m1 0h1m2 0h4m1 0h3m4 0h2m1 0h2M3 18.5h1m1 0h1m1 0h1m2 0h2m1 0h2m2 0h2m1 0h1m4 0h1m1 0h1M3 19.5h1m2 0h1m2 0h1m3 0h1m3 0h8M11 20.5h1m2 0h3m2 0h1m3 0h5M3 21.5h7m1 0h1m2 0h1m3 0h2m1 0h1m1 0h1M3 22.5h1m5 0h1m1 0h1m1 0h1m1 0h1m1 0h1m1 0h1m3 0h1M3 23.5h1m1 0h3m1 0h1m1 0h1m3 0h12M3 24.5h1m1 0h3m1 0h1m1 0h1m5 0h1m1 0h2m1 0h4m1 0h1M3 25.5h1m1 0h3m1 0h1m3 0h1m1 0h1m1 0h2m3 0h3m1 0h2M3 26.5h1m5 0h1m2 0h1m4 0h3m1 0h2m1 0h1m1 0h1M3 27.5h7m1 0h1m1 0h1m2 0h2m1 0h2m1 0h2m1 0h3\"/></svg>","luffy":"<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 31 31\" shape-rendering=\"crispEdges\"><path fill=\"#fffdf8\" d=\"M0 0h31v31H0z\"/><path stroke=\"#1d2d21\" d=\"M3 3.5h7m2 0h2m2 0h1m2 0h1m1 0h7M3 4.5h1m5 0h1m3 0h2m2 0h1m1 0h1m1 0h1m5 0h1M3 5.5h1m1 0h3m1 0h1m1 0h1m6 0h1m2 0h1m1 0h3m1 0h1M3 6.5h1m1 0h3m1 0h1m1 0h5m1 0h1m1 0h1m1 0h1m1 0h3m1 0h1M3 7.5h1m1 0h3m1 0h1m1 0h1m1 0h1m1 0h1m1 0h3m1 0h1m1 0h3m1 0h1M3 8.5h1m5 0h1m1 0h1m1 0h1m1 0h1m5 0h1m5 0h1M3 9.5h7m1 0h1m1 0h1m1 0h1m1 0h1m1 0h1m1 0h7M11 10.5h1m1 0h2m1 0h3M3 11.5h1m1 0h5m3 0h2m1 0h1m1 0h1m2 0h5M3 12.5h1m2 0h2m3 0h1m1 0h1m2 0h2m2 0h2m1 0h2m1 0h1M5 13.5h2m1 0h3m1 0h1m4 0h2m1 0h3m1 0h2M3 14.5h1m1 0h1m1 0h2m1 0h2m2 0h4m3 0h1m5 0h1M7 15.5h1m1 0h1m3 0h3m1 0h1m1 0h1m2 0h1m2 0h1m1 0h1M3 16.5h1m3 0h2m3 0h1m6 0h1m1 0h2m2 0h1M3 17.5h1m2 0h2m1 0h2m1 0h4m1 0h1m2 0h5M3 18.5h1m6 0h2m2 0h1m4 0h6m2 0h1M3 19.5h1m1 0h1m1 0h4m2 0h2m4 0h6m1 0h1M11 20.5h3m1 0h2m2 0h1m3 0h1m3 0h1M3 21.5h7m2 0h1m3 0h2m1 0h1m1 0h1m1 0h1m1 0h3M3 22.5h1m5 0h1m1 0h1m1 0h1m1 0h2m2 0h1m3 0h2m1 0h1M3 23.5h1m1 0h3m1 0h1m1 0h1m3 0h1m1 0h8m1 0h1M3 24.5h1m1 0h3m1 0h1m1 0h1m7 0h1m3 0h1m3 0h1M3 25.5h1m1 0h3m1 0h1m1 0h1m1 0h3m2 0h1m2 0h4m2 0h1M3 26.5h1m5 0h1m3 0h2m2 0h3m1 0h2M3 27.5h7m1 0h1m2 0h1m4 0h1m7 0h1\"/></svg>","greninja":"<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 31 31\" shape-rendering=\"crispEdges\"><path fill=\"#fffdf8\" d=\"M0 0h31v31H0z\"/><path stroke=\"#1d2d21\" d=\"M3 3.5h7m1 0h1m2 0h1m1 0h1m1 0h1m2 0h7M3 4.5h1m5 0h1m1 0h2m1 0h1m3 0h1m2 0h1m5 0h1M3 5.5h1m1 0h3m1 0h1m2 0h3m2 0h3m1 0h1m1 0h3m1 0h1M3 6.5h1m1 0h3m1 0h1m1 0h1m1 0h2m1 0h2m3 0h1m1 0h3m1 0h1M3 7.5h1m1 0h3m1 0h1m2 0h3m1 0h2m1 0h1m1 0h1m1 0h3m1 0h1M3 8.5h1m5 0h1m5 0h1m1 0h1m3 0h1m5 0h1M3 9.5h7m1 0h1m1 0h1m1 0h1m1 0h1m1 0h1m1 0h7M11 10.5h1m1 0h1m3 0h3M3 11.5h1m1 0h2m1 0h3m1 0h2m5 0h1m1 0h1m2 0h1m1 0h2M3 12.5h1m1 0h1m2 0h1m1 0h5m7 0h3m1 0h1M3 13.5h4m2 0h3m1 0h1m3 0h3m3 0h1m1 0h3M3 14.5h2m2 0h1m2 0h2m2 0h3m1 0h1m2 0h1m2 0h2M4 15.5h4m1 0h1m1 0h4m4 0h1m1 0h2m2 0h1m1 0h1M8 16.5h1m3 0h3m1 0h3m1 0h1m2 0h5M4 17.5h2m1 0h1m1 0h1m1 0h3m1 0h1m1 0h1m2 0h1m4 0h1m1 0h1M3 18.5h1m1 0h2m6 0h1m1 0h2m1 0h2m1 0h1m2 0h1m2 0h1M6 19.5h9m3 0h6m3 0h1M11 20.5h1m1 0h1m1 0h2m1 0h2m3 0h3M3 21.5h7m1 0h5m3 0h1m1 0h1m1 0h1m1 0h3M3 22.5h1m5 0h1m1 0h1m3 0h1m3 0h1m3 0h1m2 0h2M3 23.5h1m1 0h3m1 0h1m2 0h1m1 0h3m1 0h6m1 0h3M3 24.5h1m1 0h3m1 0h1m1 0h3m1 0h3m3 0h1m5 0h1M3 25.5h1m1 0h3m1 0h1m1 0h2m1 0h3m3 0h1m5 0h1M3 26.5h1m5 0h1m2 0h2m4 0h1m1 0h1m3 0h2m1 0h1M3 27.5h7m1 0h1m1 0h1m1 0h1m1 0h5m1 0h1m1 0h1m1 0h1\"/></svg>"}
function openOverlay(title, content){
  $('#overlay-title').textContent=title
  $('#overlay-content').innerHTML=content
  if (!$('#overlay').open) $('#overlay').showModal()
}
function scanner(k){
  if (!$('#scanner').open) {
    $('#samples').innerHTML=[['ahri','Exact match'],['alt','Same card, different printing']].map(([name,txt])=>
      '<button class="sample" data-sample="'+name+'"><span class="qr" aria-hidden="true">'+qr[name]+'</span><strong>'+txt+'</strong><small>'+snap[name].variant+' · B14</small></button>').join('')
    $('#scanner').showModal()
  }
  if(k) showScan(code(k))
  else {
    $('#qr-code').value=''
    $('#verdict').innerHTML=''
    $('#qr-code').focus()
  }
}
function showScan(token){
  lastCode=token
  $('#qr-code').value=token
  const k=cards.find(k=>code(k)===token)
  let heading, details, highlight=false
  if (!k) {
    heading='Sticker not recognized'
    details='<p>Only exact Rarebox codes from the sample booth can be checked here.</p>'
  } else if(!available(k)){
    heading='Listing not visible'
    details='<p>This exact listing is not public. Booth prices aren’t shown unless the seller shares them.</p>'
  } else {
    highlight=state.wanted.includes(k)
    heading=highlight?'Exact wantlist match':'Not on your wantlist'
    const l=state.lots[k]
    details='<article class="cardrow">'+mini(k)+'<div><strong>'+snap[k].name+'</strong><small>'+meta(k)+' · Mint Friday / B14</small></div>'+tag(cash(l.ask)+' ASK',highlight?'green':'amber')+'</article>'+
    (highlight?'<p>Set, card number, printing, language and finish all match.</p>':'<p>This is a different printing from the copy you want, or it isn’t saved.</p>')+
    '<div class="row-actions">'+(highlight?button(state.found.includes(k)?'Undo found':'Mark found','found',k,'smallbtn dark','check'):button('Add exact printing','want',k,'smallbtn','plus'))+'</div>'
  }
  $('#verdict').innerHTML='<section class="verdict '+(highlight?'':'warn')+'"><div class="eyebrow">'+(scanMessage||'Sticker result')+'</div><h3>'+heading+'</h3>'+details+'</section>'
  scanMessage=''
}
function history(k){
  const c=snap[k]
  openOverlay(c.name,'<div class="confirmbody"><p>'+meta(k)+'</p><div class="receipt"><span>Latest example price</span><strong>'+cash(c.guide)+'</strong></div>'+spark(c.series,c.name+' historical example prices Aug to Jan.')+ticks(['Aug','Sep','Oct','Nov','Dec','Jan'])+'<p class="smallnote">Illustrative monthly history for this exact printing. No live data.</p></div>')
}
function publicView(){
  const rows=visible()
  openOverlay('What collectors see','<div class="info-list"><p>Mint Friday shares the booth, exact printing, condition and asking price only. Costs, sales, owned counts and wantlists stay private.</p><div class="public-list">'+(rows.length?rows.map(k=>'<div><b>'+snap[k].name+' · '+snap[k].variant+'</b><p>'+meta(k)+' · Near Mint · B14</p><p>'+cash(state.lots[k].ask)+' asking price</p><button class="textbtn" data-sample="'+k+'">Try exact QR sticker</button></div>').join(''):'<p>No listings are published right now.</p>')+'</div></div>')
}
const numberField=(name,label,initial,min,max,step='0.01')=>'<div class="field"><label for="dlg-'+name+'">'+label+'</label><input id="dlg-'+name+'" name="'+name+'" type="number" min="'+min+'" max="'+max+'" step="'+step+'" value="'+initial+'" required></div>'
function editLot(k, op){
  const l=state.lots[k], c=snap[k]
  let title, fields='', description, label
  if(op==='sell'){
    if(!l.reserved)return
    title='Record a sale'
    fields=numberField('paid','Actual amount paid (USD)',l.ask/100,0,100000)
    description='Your ask was '+cash(l.ask)+'. Private cost is '+cash(l.cost)+'. This records one sale and deducts one copy from both the booth and your collection.'
    label='Finalize sale'
  }else if(op==='reserve'){
    const cap=l.owned-l.reserved
    if(!cap)return
    title='Reserve owned copies'
    fields=numberField('qty','Quantity from this lot',1,1,cap,1)+numberField('ask','Ask per copy (USD)',l.ask/100,0,100000)
    description=cap+' copies can be reserved. Owned quantity stays '+l.owned+'. New listings start private. Extra copies keep the existing listing’s sharing setting.'
    label='Reserve copies'
  }else if(op==='edit'){
    title='Edit asking price'
    fields=numberField('ask','Ask per copy (USD)',l.ask/100,0,100000)
    description='This updates the asking price, not a sale or purchase cost.'
    label='Save ask'
  }else if(op==='unlist'){
    title='Release this reservation?'
    description=l.reserved+' reserved '+(l.reserved===1?'copy returns':'copies return')+' to the available lot. You still own '+l.owned+'.'
    label='Unlist and release'
  }
  openOverlay(title,'<form class="confirmbody" data-lot-form="'+op+'" data-card="'+k+'"><div><h3>'+c.name+'</h3><p class="smallnote">'+meta(k)+'</p></div><p>'+description+'</p>'+fields+'<footer>'+button('Cancel','close','overlay')+'<button class="btn dark" type="submit">'+label+'</button></footer></form>')
}
function tradeValue(){
  const f=$('#trade-form')
  if(!f)return null
  const v=new FormData(f)
  const out=v.get('out'), into=v.get('into'), boot=Math.round(Number(v.get('boot'))*100)
  if(!cards.includes(out)||!cards.includes(into)||!Number.isFinite(boot))return null
  return {out,into,cash:boot,net:snap[into].guide+boot-snap[out].guide}
}
function updateTrade(){
  const t=tradeValue()
  if(t)$('#trade-summary').innerHTML='<div><b>Guide difference</b><p class="smallnote">Incoming + cash − outgoing</p></div><strong>'+sign(t.net)+'</strong>'
}
function doTrade(){
  const t=tradeValue()
  if(!t)return
  if(t.out===t.into){tell('Choose different printings for this trade.');return}
  openOverlay('Review this trade','<div class="confirmbody"><dl><dt>You give</dt><dd>'+snap[t.out].name+' · '+snap[t.out].variant+'</dd><dt>You get</dt><dd>'+snap[t.into].name+' · '+snap[t.into].variant+'</dd><dt>Cash received</dt><dd>'+sign(t.cash)+'</dd></dl><p>Logs a trade, reduces one reserved and owned outgoing copy, and adds one incoming copy. The example trade does not change cash outside this demo.</p><footer>'+button('Cancel','close','overlay')+button('Complete trade','action','finalize-trade','dark')+'</footer></div>')
}
function change(message){
  store();draw();if(message)tell(message)
}
function resetDemo(){
  openOverlay('Reset the demo?','<div class="confirmbody"><p>This clears your demo edits and restores the original sample show data. It doesn’t touch the Rarebox app.</p><footer>'+button('Cancel','close','overlay')+button('Reset demo','action','reset','dark')+'</footer></div>')
}
document.addEventListener('click',ev=>{
  const b=ev.target.closest('button')
  if(!b||b.disabled)return
  const d=b.dataset
  if(d.close){$('#'+d.close).close();return}
  if(d.go){selectRoute(d.go);return}
  if(d.role){if($('#overlay').open)$('#overlay').close();roleChoice(d.role);return}
  if(d.tab){tab=d.tab;draw();$('[data-tab="'+tab+'"]')?.focus();return}
  if(d.sample){
    if($('#overlay').open)$('#overlay').close()
    scanner(d.sample);return
  }
  if(d.history){history(d.history);return}
  if(d.sticker){
    const k=d.sticker
    openOverlay('Booth QR sticker','<div class="confirmbody"><h3>'+snap[k].name+' · '+snap[k].variant+'</h3><div class="qr" style="width:140px;height:140px;float:none">'+qr[k]+'</div><p class="mono">'+code(k)+'</p><p class="smallnote">The sticker encodes the exact printing only, never cost. If the listing is hidden, the scan shows no price.</p>'+button('Try this sticker','sample',k,'dark')+'</div>')
    return
  }
  if(d.want){
    if(!state.wanted.includes(d.want))state.wanted.push(d.want)
    change('Exact printing added to your wantlist.')
    if($('#scanner').open){scanMessage='Printing added';showScan(lastCode)}
    return
  }
  if(d.remove){
    state.wanted=state.wanted.filter(k=>k!==d.remove)
    state.found=state.found.filter(k=>k!==d.remove)
    change('Removed from your wantlist.');return
  }
  if(d.found){
    const mark=!state.found.includes(d.found)
    state.found=mark?[...state.found,d.found]:state.found.filter(k=>k!==d.found)
    change(mark?'Marked found.':'Found mark cleared.')
    if($('#scanner').open){scanMessage=mark?'Marked found':'Found mark cleared';showScan(lastCode);$('#verdict button')?.focus()}
    return
  }
  if(d.shareRow){
    const l=state.lots[d.shareRow]; l.shared=!l.shared
    change(l.shared?'Row marked shareable.':'Row is now private.');return
  }
  for(const op of ['sell','reserve','edit','unlist']) if(d[op]){editLot(d[op],op);return}
  if(!d.action)return
  if(d.action==='scan')scanner()
  if(d.action==='roles')openOverlay('Pick your role','<div class="confirmbody"><p>Same show pass, same local collection. Switch to the part of the show you’re working on now.</p><div class="row-actions" style="justify-content:flex-start">'+button('Collector','role','collector','strong','hunt')+button('Vendor','role','vendor','','booth')+'</div></div>')
  if(d.action==='about')openOverlay('Field Trip / Concept C','<div class="info-list"><p>Rarebox Field Trip is a fictional show-day prototype. Pick a role, try both stickers, then switch to Vendor and reserve a lot or record a sample sale.</p><p>Examples only. No live market prices, camera, network requests, payments or trackers. Demo changes stay in this browser.</p>'+button('Reset sample data','action','reset-question','smallbtn')+'</div>')
  if(d.action==='public')publicView()
  if(d.action==='check-in'){state.checked=!state.checked;change(state.checked?'Booth B14 checked in.':'Checked out. Listings are hidden.')}
  if(d.action==='share-all'){state.share=!state.share;change(state.share?'Sharing resumed.':'Sharing paused. Listings are hidden.')}
  if(d.action==='reset-question')resetDemo()
  if(d.action==='reset'){state=initial();tab='listings';$('#overlay').close();selectRoute('floor');tell('Sample data restored.')}
  if(d.action==='finalize-trade'){
    const t=tradeValue()
    if(!t||t.out===t.into)return
    const l=state.lots[t.out]
    if(l.reserved<1||l.owned<1)return
    l.reserved--;l.owned--
    if(!l.reserved) l.shared=false
    // Weighted lot cost is for this demonstration only, not tax accounting.
    const incoming=state.lots[t.into], existing=incoming.owned
    const consideration=Math.max(0,snap[t.out].guide-t.cash)
    incoming.cost=Math.round((incoming.cost*existing+consideration)/(existing+1))
    incoming.owned++
    state.trades.push(t)
    $('#overlay').close()
    change('Trade recorded. Ownership updated.')
  }
})
document.addEventListener('submit',ev=>{
  ev.preventDefault()
  const f=ev.target
  if(!f.reportValidity())return
  if(f.id==='scan-form'){showScan($('#qr-code').value.trim());return}
  if(f.id==='trade-form'){doTrade();return}
  const k=f.dataset.card, l=state.lots[k], op=f.dataset.lotForm
  if(!l||!op)return
  const fields=new FormData(f)
  if(op==='sell'){
    if(l.reserved<1||l.owned<1)return
    state.sales.push({card:k,paid:Math.round(Number(fields.get('paid'))*100),cost:l.cost})
    l.owned--;l.reserved--
    if(!l.reserved)l.shared=false
  }
  if(op==='reserve'){
    const qty=Number(fields.get('qty'))
    if(!Number.isInteger(qty)||qty<1||qty>l.owned-l.reserved)return
    if(!l.reserved)l.shared=false
    l.reserved+=qty
  }
  if(op==='edit'||op==='reserve')l.ask=Math.round(Number(fields.get('ask'))*100)
  if(op==='unlist'){l.reserved=0;l.shared=false}
  if(op==='reserve')tab='listings'
  $('#overlay').close()
  change({sell:'Sale recorded. One copy removed from your collection.',reserve:'Lot reserved. Owned quantity unchanged.',edit:'Ask updated.',unlist:'Unlisted. Reservation released.'}[op])
})
document.addEventListener('input',ev=>{if(ev.target.closest('#trade-form'))updateTrade()})
draw()
