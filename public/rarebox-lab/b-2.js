
'use strict';
const $=s=>document.querySelector(s)
const W={start:'start',binder:'binder',booth:'booth'}
const cards=[
 {id:'ahri',name:'Ahri · Signature',game:'Riftbound',set:'Origins',price:725,stock:1,owned:1,art:0},
 {id:'luffy',name:'Monkey.D.Luffy · Manga',game:'One Piece',set:'Carrying on His Will',price:1420,stock:1,owned:0,art:1},
 {id:'chari',name:'Charizard ex · SIR',game:'Pokémon',set:'151',price:198,stock:2,owned:1,art:2},
 {id:'elsa',name:'Elsa · Enchanted',game:'Lorcana',set:'The First Chapter',price:290,stock:1,owned:0,art:3},
 {id:'lotus',name:'Mox Amber · Retro',game:'Magic',set:'The Brothers’ War',price:38,stock:3,owned:1,art:4},
 {id:'dmg',name:'Dark Magician Girl · QCR',game:'Yu-Gi-Oh!',set:'Quarter Century',price:145,stock:0,owned:1,art:5},
]
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c])
const usd=(n,d=0)=>new Intl.NumberFormat('en-US',{style:'currency',currency:'USD',minimumFractionDigits:d,maximumFractionDigits:d}).format(n)
const byId=id=>cards.find(c=>c.id===id)
const events={local:{title:'Midtown Card Show',detail:'Saturday · Booth B12',place:'Demo event 01'},trade:{title:'Friday Trade Night',detail:'Friday · Table 04',place:'Demo event 02'}}
const cost={ahri:480,luffy:900,chari:130,elsa:210,lotus:25,dmg:95}
const ownedCost={ahri:400,chari:122,lotus:23,dmg:80}
const seed=()=>({collection:Object.fromEntries(cards.map(c=>[c.id,c.owned])),reserves:{local:{},trade:{}},inventory:Object.fromEntries(cards.map(x=>[x.id,x.stock])),wants:['luffy','elsa','dmg'],wishlist:['luffy','elsa','dmg'],journal:[{kind:'sale',at:'09:41 AM',event:'local',id:'lotus',qty:1,amount:38,basis:25,ask:38},{kind:'trade',at:'09:23 AM',event:'local',id:'chari',qty:1,amount:20,incoming:'Trade credit'}],currentEvent:'local',guest:[]})
const data=seed()
let mode='start',tab='overview',search='',filter='',toastTimer
const getReserve=(id,event=data.currentEvent)=>data.reserves[event][id]||0
const reserved=id=>Object.values(data.reserves).reduce((n,r)=>n+(r[id]||0),0)
const free=id=>Math.max(0,data.collection[id]-reserved(id))
const available=id=>(data.inventory[id]||0)+getReserve(id)
const shelfValue=()=>cards.reduce((sum,c)=>sum+c.price*data.collection[c.id],0)
const valueOfStock=()=>cards.reduce((sum,c)=>sum+c.price*available(c.id),0)
const toast=s=>{$('#status').textContent=s;clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('#status').textContent='',3200)}
const record=toast
const btn=(label,action,value='',style='')=>`<button type="button" class="btn ${style}" data-action="${action}"${value?' data-value="'+esc(value)+'"':''}>${label}</button>`
const ico={
  star:'<path d="M45 22 51 41l20 4-17 12 2 20-17-11-18 9 5-20-15-13 20-1z" />',
  wave:'<path d="M10 63c9-28 21-28 32 0 11-28 23-28 34 0M33 45c5-12 10-18 15-15 6 2 9 9 14 15" fill="none" stroke-width="5" stroke-linecap="round"/>',
  fire:'<path d="M46 16c9 17 4 26 17 29 3-7 6-10 7-10 13 30-4 45-27 45-26 0-39-22-21-40 3 10 6 12 10 12 2-17 6-25 14-36z"/>',
  snow:'<path d="M45 22v53M20 36l50 24M20 60l50-24M36 25l9 9 9-9m-18 47 9-9 9 9" fill="none" stroke-width="4" stroke-linecap="round"/>',
  gem:'<path d="m45 20 24 16-12 30-12 11-12-11-12-30z"/><path d="m21 36 24 41 24-41M21 36h48M45 20l-12 16 12 41 12-41z" fill="none"/>',
  moon:'<path d="M65 60A26 26 0 1 1 48 22a23 23 0 0 0 17 38z"/><path d="m61 30 4 8 8 3-8 3-4 8-3-8-8-3 8-3z"/>',
}
const palettes=[['#9f8eff','#e9e0ff'],['#99d7d0','#d7f6ef'],['#ffac80','#fee2c7'],['#a1c9ff','#dfedff'],['#d5d48e','#f6f4ba'],['#f4a6c3','#ffe3f2']]
function art(c){const [a,b]=palettes[c.art];return `<span class="cardface art${c.art}"><svg viewBox="0 0 90 105" aria-hidden="true"><rect x="10" y="8" width="70" height="89" rx="8" fill="${a}" stroke="#211c2e" stroke-width="2.2"/><rect x="15.5" y="13.5" width="59" height="78" rx="6" fill="none" stroke="#211c2e" stroke-dasharray="2 4"/><g fill="${b}" stroke="#211c2e" stroke-width="1.7" stroke-linejoin="round">${Object.values(ico)[c.art]}</g><path d="M32 85h26" stroke="#211c2e" stroke-width="2" stroke-linecap="round"/></svg><span>SAMPLE</span></span>`}
const roomArt=(type)=>type==='binder'? `<svg class="art" viewBox="0 0 300 236" role="presentation"><g stroke="#261f3a" stroke-width="2"><ellipse cx="165" cy="124" rx="119" ry="96" fill="#efeaff" stroke-dasharray="3 6"/><path d="m46 62 5 14 14 5-14 5-5 14-5-14-14-5 14-5zm217 35 4 10 10 4-10 4-4 10-4-10-10-4 10-4z" fill="#e5fb80"/><g transform="rotate(-18 105 120)"><rect x="64" y="33" width="102" height="155" rx="12" fill="#b99eff"/><rect x="72" y="41" width="86" height="139" rx="8" fill="none" stroke-dasharray="3 3"/><path d="M94 106h40m-20-20v40" stroke-width="3"/></g><g transform="rotate(16 177 130)"><rect x="134" y="51" width="102" height="155" rx="12" fill="#4a36b2"/><rect x="142" y="59" width="86" height="139" rx="8" fill="#cab8ff"/><path d="m184 84 8 20 22 7-22 9-8 21-8-21-21-9 21-7z" fill="#e5fb80"/><path d="M166 164h37m-29 8h21" stroke-linecap="round"/></g></g></svg>`:`<svg class="art" viewBox="0 0 300 236" role="presentation"><g stroke="#261f3a" stroke-width="2"><ellipse cx="151" cy="123" rx="118" ry="94" fill="#ffe6a9" stroke-dasharray="3 6"/><path d="m51 73 4 11 12 4-12 4-4 11-4-11-12-4 12-4z" fill="#fff5d8"/><g transform="rotate(10 167 125)"><path d="M89 49h150v29q-22 9 0 22v54H89v-54q22-13 0-22z" fill="#fff1cc"/><path d="M101 117h126" stroke-dasharray="5 5"/><rect x="111" y="62" width="111" height="47" rx="5" fill="#ea945e"/><text x="167" y="91" font-family="monospace" font-weight="bold" font-size="19" fill="#261f3a" stroke="none" text-anchor="middle">BOOTH B12</text><path d="M143 133v10m6-10v10m7-10v10m4-10v10m8-10v10m8-10v10m4-10v10m6-10v10" stroke-width="2"/></g><g transform="rotate(-15 165 171)"><rect x="114" y="145" width="104" height="64" rx="8" fill="#f9a95f"/><path d="M114 166h104m-77 21h49" fill="none"/><circle cx="126" cy="156" r="2.4" fill="#261f3a"/><circle cx="135" cy="156" r="2.4" fill="#261f3a"/></g></g></svg>`
function start(){return `<section class="start-title"><div><div class="eyebrow"><i></i> Rarebox · Two workspaces</div><h1>Binder <i>&amp;</i> Booth.</h1></div><p>Your cards at home. Your table at the show. Two spaces, with a wantlist that can walk between them.</p></section><div class="rooms">
<section class="room collector-room" aria-labelledby="binderHeading"><div class="room-top"><span class="stamp">01 · Collector</span><span class="room-index">✳</span></div>${roomArt('binder')}<div class="room-content"><h2 id="binderHeading">The Binder</h2><p>Keep your collection close. Pick your next chase cards and bring the list to a show.</p>${btn('Open Binder <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><path d="M3 13 13 3M6 3h7v7"/></svg>','mode','binder','primary')}</div></section>
<section class="room booth-room" aria-labelledby="boothHeading"><div class="room-top"><span class="stamp">02 · Vendor</span><span class="room-index">✦</span></div>${roomArt('booth')}<div class="room-content"><h2 id="boothHeading">The Booth</h2><p>Set up for a show, price your stock, and log sales and trades without leaving the table.</p>${btn('Open Booth <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><path d="M3 13 13 3M6 3h7v7"/></svg>','mode','booth','primary')}</div></section></div>`}
function title(eyebrow,heading,description,actions){return `<section class="workspace-title"><div><div class="eyebrow"><i></i> ${eyebrow}</div><h1>${heading}</h1><p>${description}</p></div><div class="top-actions">${actions}</div></section>`}
function stat(label,val,note=''){return `<div class="panel stat"><span class="stat-label">${label}</span><strong>${val}</strong>${note?'<small>'+note+'</small>':''}</div>`}
function heading(title,action=''){return `<div class="panel-header"><h2>${title}</h2>${action}</div>`}
function rail(tabs){return '<nav class="rail" aria-label="Workspace views">'+tabs.map(([v,l])=>`<button type="button" class="btn subtle" data-action="tab" data-value="${v}"${tab===v?' aria-current="page"':''}>${l}</button>`).join('')+'</nav>'}
function chart(title,values,description){
 const max=Math.max(...values)*1.04,min=Math.min(...values)*.9
 const points=values.map((v,i)=>[19+i*69,110-((v-min)/Math.max(1,max-min))*79,v])
 const labels=['Jul','Aug','Sep','Oct','Nov','Dec']
 return `<section class="panel">${heading(title)}<svg class="spark" role="img" aria-label="${esc(description)}" viewBox="0 0 389 142"><path class="grid" d="M19 110H364M19 83H364M19 56H364M19 29H364"/><polyline class="trace" points="${points.map(([x,y])=>x+','+y).join(' ')}"/>${points.map(([x,y,v],i)=>`<circle class="dot" cx="${x}" cy="${y}" r="4"><title>${labels[i]} · ${usd(v)}</title></circle><text x="${x}" y="132" text-anchor="middle">${labels[i]}</text>`).join('')}</svg><p class="note">${description}</p></section>`
}
function binderGrowth(){const v=shelfValue();return chart('Shelf value by month',[551,685,642,817,925,v],'Illustrative July–November estimates. December reflects the demo shelf now: '+usd(v)+'.')}
function shelf(){return `<section class="panel">${heading('Shelf picks')}<div class="artgrid">${cards.filter(c=>data.collection[c.id]>0).map(c=>`<button class="artcard" data-action="detail" data-value="${c.id}">${art(c)}<span class="artmeta"><strong>${esc(c.name)}</strong><em>${data.collection[c.id]} owned${reserved(c.id)?' · '+reserved(c.id)+' reserved':''}</em></span></button>`).join('')}</div></section>`}
function wants(full=false){return `<section class="panel colorbox">${heading('Wantlist',btn(full?'Share selected':'Show QR','qr','','primary'))}<p class="note">Select the cards you’d share at a booth. Your shelf and its value stay private.</p><ul class="mutelist">${cards.filter(c=>full||data.wishlist.includes(c.id)).map(c=>`<li><input type="checkbox" id="pick-${c.id}" data-pick="${c.id}"${data.wants.includes(c.id)?' checked':''}><label for="pick-${c.id}"><strong>${esc(c.name)}</strong><small>${c.game} · ${esc(c.set)}</small></label></li>`).join('')}</ul>${full?'':btn('Edit wantlist','tab','wantlist','sm')}​</section>`}
function binder(){
 const owned=cards.reduce((n,c)=>n+data.collection[c.id],0)
 return title('01 · Collector','The Binder','A home for the cards you keep and the cards you’re chasing.',btn('Share wantlist','qr','','accent'))+rail([['overview','Overview'],['shelf','My shelf'],['wantlist','Wantlist']])+
 (tab==='wantlist'?wants(true):tab==='shelf'?shelf():`<div class="three">${stat('Shelf',owned,'Sample printings')}${stat('Wishlist',data.wishlist.length,'Chases saved')}${stat('Shelf estimate',usd(shelfValue()),'Illustrative USD')}</div><div class="layout"><div>${binderGrowth()}${shelf()}</div><div>${wants()}</div></div>`)
}
function eventBanner(){const e=events[data.currentEvent];return `<div class="event-strip"><div><div class="caption">● &nbsp; Active event · ${e.place}</div><h2>${e.title}</h2><p>${e.detail}</p></div>${btn('Change event','event','','sm')}</div>`}
function invRows(){const q=search.trim().toLowerCase();const found=cards.filter(c=>(!q||[c.name,c.game,c.set].join(' ').toLowerCase().includes(q))&&(!filter||c.game===filter));return found.length?found.map(c=>`<div class="row"><button class="row-click" data-action="stock" data-value="${c.id}"><strong>${esc(c.name)}</strong><small>${c.game} · ${available(c.id)} available${getReserve(c.id)?' ('+getReserve(c.id)+' reserved)':''}</small></button><div class="row-side">${usd(c.price)}<small>Sample guide</small></div></div>`).join(''):'<div class="empty">No matches. Try another title or game.</div>'}
function inv(){return `<section class="panel">${heading('Inventory',btn('Bring from Binder','reserve','','accent sm'))}<div class="tools"><label><span class="visually-hidden">Find an inventory card</span><input id="stockSearch" placeholder="Find a card…" value="${esc(search)}"></label><label><span class="visually-hidden">Filter by game</span><select id="stockFilter"><option value="">All games</option>${cards.map(c=>`<option${c.game===filter?' selected':''}>${c.game}</option>`).join('')}</select></label></div><div id="invRows">${invRows()}</div><div class="section-end">${btn('Adjust vendor stock','stock','','sm')} ${btn('Unlist reserve','unlist','','sm')}</div></section>`}
function log(){const rows=data.journal.filter(x=>x.event===data.currentEvent);return `<section class="panel">${heading('Event activity')}${rows.length?rows.map(x=>`<div class="row"><div><strong>${x.kind==='sale'?'Sale':'Trade'} · ${esc(byId(x.id)?.name)}</strong><small>${esc(x.at)} · Qty ${x.qty}${x.incoming?' · Received '+esc(x.incoming):''}</small>${x.kind==='sale'?'<small>Ask '+usd(x.ask??x.amount,2)+' · Cost '+usd(x.basis??0,2)+' · P/L '+usd(x.amount-(x.basis??0),2)+'</small>':''}</div><span class="row-side">${x.amount>0?'+':''}${usd(x.amount,2)}</span></div>`).join(''):'<p class="empty">No sales or trades for this event yet.</p>'}</section>`}
function guestPanel(){
 const has=data.guest.length
 return `<section class="panel"><div class="panel-header"><h2>Guest wantlist</h2>${btn(has?'Replace':'Open share code','paste','','sm')}</div>${has?data.guest.map(id=>{const c=byId(id);const n=available(id);return `<div class="row"><div><strong>${esc(c.name)}</strong><small>${c.game}</small></div><div class="row-side ${n?'match-status':''}">${n?n+' in stock':'No stock'}</div></div>`}).join(''):'<p class="note">Open a collector’s shared code to see which picks are at your table.</p>'+btn('Try a demo wantlist','demo','','subtle sm')}</section>`
}
function booth(){
 const rows=data.journal.filter(x=>x.event===data.currentEvent)
 const cash=rows.reduce((s,r)=>s+r.amount,0)
 const sale=rows.filter(x=>x.kind==='sale').length
 const trade=rows.filter(x=>x.kind==='trade').length
 const profit=rows.filter(x=>x.kind==='sale').reduce((s,x)=>s+x.amount-(x.basis||0),0)
 return title('02 · Vendor','The Booth','Your event, stock, and deal log in one place.',btn('+ Sale','sale','','primary')+btn('Trade','trade','','accent'))+eventBanner()+rail([['overview','Event desk'],['stock','Inventory'],['journal','Activity']])+`<div class="three finance">${stat('Event cash',usd(cash,cash%1?2:0),'Sales ± trade cash')}${stat('Deals',rows.length,sale+' sale'+(sale===1?'':'s')+' · '+trade+' trade'+(trade===1?'':'s'))}${stat('Inventory ask',usd(valueOfStock()),'Vendor stock + event reserve')}${stat('Realized P/L',usd(profit,2),'Recorded cash sales only')}</div>`+
 (tab==='stock'?inv():tab==='journal'?log():`<div class="layout"><div>${inv()}</div><div>${guestPanel()}${log()}</div></div>`)
}
function render(){document.body.dataset.mode=mode;$('#switcher').hidden=mode==='start';$('#screen').innerHTML=mode==='start'?start():mode==='binder'?binder():booth()}
function go(next){mode=next;tab='overview';render();window.scrollTo(0,0);$('#screen').focus({preventScroll:true})}
let previousFocus=null
const dlg=$('#dialog')
function openDialog(title,markup){
 const already=dlg.open
 if(!already)previousFocus=document.activeElement
 dlg.innerHTML=`<div class="panel-header"><h2 id="dialogTitle">${title}</h2>${btn('Close','close','','subtle sm')}</div>${markup}`
 if(!already)dlg.showModal()
}
dlg.addEventListener('close',()=>{const active=document.activeElement;if(active&&active!==document.body&&!dlg.contains(active))return;if(previousFocus?.isConnected)previousFocus.focus({preventScroll:true});else $('#screen').focus({preventScroll:true})})
function opt(card,label){return `<option value="${card.id}">${esc(card.name)}${label||''}</option>`}
function field(label,control){return `<label class="field"><span>${label}</span>${control}</label>`}
function submit(label){return `<button class="btn primary full" type="submit">${label}</button>`}
function finish(message){dlg.close();render();record(message)}
const codeFor=ids=>'RB1:'+ids.join(',')
function parseCode(raw){
 const q=String(raw).trim()
 if(!q.startsWith('RB1:')||q.length>110)return null
 const picks=q.slice(4).split(',')
 if(!picks.length||!picks.every(byId))return null
 return [...new Set(picks)]
}
function loadGuest(ids){
 data.guest=ids
 if(dlg.open)dlg.close()
 go('booth')
 record(ids.length+' wantlist pick'+(ids.length===1?'':'s')+' matched against your stock.')
}
function share(){
 if(!data.wants.length){toast('Select at least one card on your wantlist.');return}
 const code=codeFor(data.wants)
 const qr=globalThis.makeRareboxQr(code)
 openDialog('Share selected cards',`<p class="note">The code contains only your ${data.wants.length} selected sample card IDs. Show this at a table or copy the code. No name, contact details, or shelf data.</p>${qr}${field('Share code',`<input class="token" id="shareCode" value="${esc(code)}" readonly>`)}<div class="dialog-actions">${btn('Copy code','copy','','accent')}${btn('Preview at Booth','bridge','','primary')}</div>`)
}
function paste(){openDialog('Open a wantlist',`<p class="note">Paste the RB1 share code from a collector, or try the built-in sample. This preview doesn’t use the camera.</p><form id="pasteForm">${field('Collector’s share code','<input name="code" placeholder="RB1:ahri,luffy" required maxlength="110" autocomplete="off" spellcheck="false">')}<p id="formNote" class="note" role="status"></p>${submit('Match against inventory')}</form>`)}
function deal(kind,preselected){
 const list=cards.filter(c=>available(c.id)>0)
 if(!list.length){toast('No stock available for this deal.');return}
 const first=list.find(c=>c.id===preselected)||list[0]
 const trade=kind==='trade'
 openDialog(trade?'Log a trade':'Log a sale',`<p class="note">${events[data.currentEvent].title}. This records the deal locally; it does not take payment.</p><form id="dealForm" data-kind="${kind}">${field(trade?'Outgoing card':'Card',`<select name="cardId">${list.map(c=>opt(c,' · '+available(c.id)+' available')).join('')}</select>`)}${field('Quantity',`<input name="qty" type="number" inputmode="numeric" min="1" step="1" max="${available(first.id)}" value="1" required>`)}
 ${trade?field('Incoming sample card',`<select name="incoming"><option value="">No incoming card (trade credit)</option>${cards.map(c=>opt(c)).join('')}</select>`):''}
 ${field(trade?'Net cash (USD; negative if you paid)':'Total charged (USD)',`<input name="amount" type="number" inputmode="decimal" min="${trade?-1000000:0}" max="1000000" step="0.01" value="${trade?'0':first.price}" required>`)}
 <p id="dealQuote" class="note" role="status"></p><p id="formNote" class="note" role="status"></p>${submit(trade?'Save trade':'Save sale')}</form>`)
 $('#dealForm').elements.cardId.value=first.id
 updateDealQuote($('#dealForm'))
}
function costOfDeal(id,qty){const fromBinder=Math.min(getReserve(id),qty);return fromBinder*(ownedCost[id]||cost[id])+(qty-fromBinder)*cost[id]}
function updateDealQuote(form){
 const {cardId,qty}=form.elements,c=byId(cardId.value),n=Number(qty.value)||0
 const fromBinder=Math.min(getReserve(c.id),n)
 $('#dealQuote').textContent='Asking '+usd(c.price*n,2)+' · Cost '+usd(costOfDeal(c.id,n),2)+' · '+fromBinder+' reserved from Binder, '+Math.max(0,n-fromBinder)+' vendor stock.'
}
function reserveDialog(unlist){
 const list=cards.filter(c=>(unlist?getReserve(c.id):free(c.id))>0)
 if(!list.length){toast(unlist?'No reserves at this event.':'No unreserved Binder cards to bring.');return}
 openDialog(unlist?'Return to Binder':'Bring from Binder',`<p class="note">${unlist?'Unlisting releases the reservation. The owned card never left the Binder.':'Reserve a specific printing for this event. It stays in your Binder until a sale or trade. Other events can’t reserve that same copy.'}</p><form id="reserveForm" data-unlist="${unlist}">${field('Printing',`<select name="cardId">${list.map(c=>opt(c,' · '+(unlist?getReserve(c.id):free(c.id))+' available')).join('')}</select>`)}${field('Quantity',`<input name="qty" type="number" inputmode="numeric" min="1" max="${unlist?getReserve(list[0].id):free(list[0].id)}" required value="1">`)}${submit(unlist?'Unlist quantity':'Reserve for event')}</form>`)
}
function stock(id){
 const first=byId(id)||cards[0]
 openDialog('Adjust inventory',`<form id="stockForm">${field('Printing',`<select name="cardId">${cards.map(c=>opt(c)).join('')}</select>`)}${field('Units in stock',`<input name="qty" type="number" inputmode="numeric" min="0" max="999" required value="${data.inventory[first.id]||0}">`)}${submit('Save stock count')}</form>`)
 $('#stockForm').elements.cardId.value=first.id
}
function eventDialog(){openDialog('Switch event',`<form id="eventForm">${field('Select event',`<select name="event">${Object.entries(events).map(([id,e])=>`<option value="${id}"${id===data.currentEvent?' selected':''}>${e.title}</option>`).join('')}</select>`)}<p class="note">Stock carries across events. Each event has its own deal log and cash totals.</p>${submit('Set active event')}</form>`)}
function detail(id){
 const c=byId(id)
 if(!c)return
 const isSaved=data.wishlist.includes(id)
 openDialog(esc(c.name),`${art(c)}<p class="note">${c.game} · ${esc(c.set)} · Synthetic demo listing</p>${chart('Price history',[.66,.75,.73,.83,.96,1].map(x=>Math.round(c.price*x)),'Demo observations for this exact printing, USD.')}<div class="row"><strong>Demo price guide</strong><span class="row-side">${usd(c.price)}</span></div><div class="dialog-actions">${btn(isSaved?'Remove from wantlist':'Add to wantlist','want',id,isSaved?'subtle':'primary')}</div>`)
}
document.addEventListener('click',async e=>{
 const b=e.target.closest('button[data-action]')
 if(!b)return
 const a=b.dataset.action,v=b.dataset.value
 switch(a){
  case 'start':go('start');break
  case 'mode':if(v==='binder'||v==='booth')go(v);break
  case 'tab':tab=v;render();document.querySelector('button[aria-current=page]')?.focus();break
  case 'close':dlg.close();break
  case 'qr':share();break
  case 'paste':paste();break
  case 'demo':loadGuest(['ahri','luffy','dmg']);break
  case 'copy':{
   const field=$('#shareCode');field.select()
   try{await navigator.clipboard.writeText(field.value);toast('Share code copied.')}
   catch{toast('Code selected. Copy it with your keyboard or press and hold.')}
   break
  }
  case 'bridge':loadGuest([...data.wants]);break
  case 'sale':case 'trade':deal(a,v);break
  case 'stock':stock(v);break
  case 'reserve':reserveDialog(false);break
  case 'unlist':reserveDialog(true);break
  case 'event':eventDialog();break
  case 'detail':detail(v);break
  case 'want':{
   if(data.wishlist.includes(v)){
    data.wishlist=data.wishlist.filter(id=>id!==v)
    data.wants=data.wants.filter(id=>id!==v)
    finish('Removed from wantlist.')
   }else{
    data.wishlist.push(v);data.wants.push(v)
    finish('Added to wantlist.')
   }
   break
  }
 }
})
document.addEventListener('input',e=>{
 if(e.target.id==='stockSearch'){search=e.target.value;$('#invRows').innerHTML=invRows()}
})
document.addEventListener('change',e=>{
 const t=e.target
 if(t.dataset.pick&&byId(t.dataset.pick)){
  const id=t.dataset.pick
  if(t.checked){if(!data.wishlist.includes(id))data.wishlist.push(id);if(!data.wants.includes(id))data.wants.push(id)}
  else data.wants=data.wants.filter(x=>x!==id)
  /* Selection lives only in preview memory. */
 }
 if(t.id==='stockFilter'){filter=t.value;$('#invRows').innerHTML=invRows()}
 if(t.form?.id==='dealForm'&&['cardId','qty'].includes(t.name)){
  const f=t.form.elements
  const c=byId(f.cardId.value)
  f.qty.max=available(c.id)||1
  if(t.name==='cardId')f.qty.value=1
  if(t.form.dataset.kind==='sale')f.amount.value=(c.price*Number(f.qty.value)).toFixed(2)
  updateDealQuote(t.form)
 }
 if(t.form?.id==='reserveForm'&&t.name==='cardId'){const qty=t.form.elements.qty;qty.max=t.form.dataset.unlist==='true'?getReserve(t.value):free(t.value);qty.value=1}
 if(t.form?.id==='stockForm'&&t.name==='cardId')t.form.elements.qty.value=data.inventory[t.value]||0
})
document.addEventListener('submit',e=>{
 const f=e.target,id=f.id,x=f.elements
 if(!['pasteForm','dealForm','stockForm','eventForm','reserveForm'].includes(id))return
 e.preventDefault()
 if(id==='pasteForm'){
  const parsed=parseCode(x.code.value)
  if(!parsed){$('#formNote').textContent='That isn’t a valid RB1 share code.';x.code.focus();return}
  loadGuest(parsed);return
 }
 if(id==='eventForm'){if(events[x.event.value]){data.currentEvent=x.event.value;finish('Active event switched.')};return}
 const c=byId(x.cardId.value),qty=Number(x.qty.value)
 if(!c||!Number.isInteger(qty)||qty<0||qty>999)return
 if(id==='reserveForm'){
  const unlist=f.dataset.unlist==='true',limit=unlist?getReserve(c.id):free(c.id)
  if(qty<1||qty>limit)return
  data.reserves[data.currentEvent][c.id]=getReserve(c.id)+(unlist?-qty:qty)
  finish(unlist?'Reservation released.':'Printing reserved for '+events[data.currentEvent].title+'.');return
 }
 if(id==='stockForm'){data.inventory[c.id]=qty;finish('Stock updated.');return}
 const kind=f.dataset.kind,amount=Number(x.amount.value)
 if(qty<1||qty>available(c.id)||!Number.isFinite(amount)||Math.abs(amount)>1000000||kind==='sale'&&amount<0){
  $('#formNote').textContent='Check the quantity and cash amount.';return
 }
 const incoming=kind==='trade'?byId(x.incoming.value):null
 if(incoming&&incoming.id!==c.id&&(data.inventory[incoming.id]||0)>=999){$('#formNote').textContent='This incoming card’s stock is at the preview limit.';return}
 const ask=c.price*qty,basis=costOfDeal(c.id,qty),fromBinder=Math.min(getReserve(c.id),qty)
 data.reserves[data.currentEvent][c.id]=getReserve(c.id)-fromBinder
 data.collection[c.id]-=fromBinder
 data.inventory[c.id]-=qty-fromBinder
 if(incoming)data.inventory[incoming.id]=(data.inventory[incoming.id]||0)+1
 data.journal.unshift({kind,event:data.currentEvent,at:new Date().toLocaleTimeString('en-US',{hour:'2-digit',minute:'2-digit'}),id:c.id,qty,ask,basis,amount:Math.round(amount*100)/100,incoming:kind==='trade'?(incoming?.name||'Trade credit'):''})
 finish(kind==='trade'?'Trade saved. Stock and event cash updated.':'Sale saved. Stock and event cash updated.')
})
render()
