(() => {
  'use strict';
  const THEME = 'rarebox_case_rail_theme';
  const LOCAL = 'rarebox_case_rail_collector_v1';
  const SHARED = 'rarebox_case_rail_demo_v1';
  const LOT = 'lot-ahri-origins-signature-en';
  const LISTING = 'listing-ahri-origins-signature-en';
  const SAMPLE_TABLE = 'rarebox-demo:park-table';
  const USD = new Intl.NumberFormat('en-US', {style:'currency', currency:'USD'});
  const memory = {};
  const $ = (s) => document.querySelector(s);
  const safe = (s) => String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
  const money = (cents) => cents === null || cents === undefined ? 'Not recorded' : USD.format(cents / 100);
  const toCents = (s) => Math.round(Number(s) * 100);
  const echo = (id, message) => { const target = document.getElementById(id); if (target) target.textContent = message; };
  function read(key, fallback) {
    try { const raw = localStorage.getItem(key); return raw ? JSON.parse(raw) : (memory[key] || fallback()); }
    catch { return memory[key] || fallback(); }
  }
  function write(key, value) {
    memory[key] = value;
    try { localStorage.setItem(key, JSON.stringify(value)); return true; } catch { return false; }
  }
  const systemTheme = matchMedia('(prefers-color-scheme: dark)');
  const actualTheme = () => document.documentElement.dataset.theme || (systemTheme.matches ? 'dark' : 'light');
  function syncTheme() {
    const old = actualTheme();
    $('#theme').textContent = old === 'dark' ? 'Light' : 'Dark';
    $('#theme').setAttribute('aria-label', 'Switch to ' + (old === 'dark' ? 'light' : 'dark') + ' theme');
  }
  $('#theme').addEventListener('click', () => {
    const next = actualTheme() === 'dark' ? 'light' : 'dark';
    document.documentElement.dataset.theme = next;
    try { localStorage.setItem(THEME,next); } catch {}
    syncTheme();
  });
  addEventListener('storage', e => {
    if (e.key === THEME) {
      if (e.newValue === 'light' || e.newValue === 'dark') document.documentElement.dataset.theme = e.newValue;
      else delete document.documentElement.dataset.theme;
      syncTheme();
    }
    if (e.key === SHARED && document.body.dataset.view === 'collector') renderCollection();
  });
  systemTheme.addEventListener('change', syncTheme);
  syncTheme();
  const catalog = [
    {id:'ahri-sig-en',name:'Ahri, Inquisitive',set:'Origins',num:'RB–008',print:'Signature',lang:'EN',game:'Riftbound',price:2500,hues:['#dabad8','#714667','#2f2141']},
    {id:'ahri-std-en',name:'Ahri, Inquisitive',set:'Origins',num:'RB–008',print:'Standard',lang:'EN',game:'Riftbound',price:600,hues:['#c7cadc','#57628f','#212a52']},
    {id:'eevee-first-en',name:'Eevee',set:'Meadow Studies',num:'MS–024',print:'First print',lang:'EN',game:'Pokémon',price:1450,hues:['#edce96','#936238','#483223']},
    {id:'eevee-mirror-en',name:'Eevee',set:'Meadow Studies',num:'MS–024',print:'Mirror foil',lang:'EN',game:'Pokémon',price:1950,hues:['#edd4a5','#b36b50','#492f48']},
    {id:'luffy-wave-en',name:'Monkey D. Luffy',set:'Open Seas',num:'OS–015',print:'Wave foil',lang:'EN',game:'One Piece',price:1200,hues:['#f3c7a4','#a14e45','#522949']},
    {id:'joltik-first-en',name:'Joltik',set:'Meadow Studies',num:'MS–062',print:'First print',lang:'EN',game:'Pokémon',price:625,hues:['#e3d481','#9a742f','#393e26']},
    {id:'gwen-std-en',name:'Gwen',set:'Sunday Scrims',num:'SS–047',print:'Standard',lang:'EN',game:'Riftbound',price:900,hues:['#bacfdc','#578294','#1f3a55']},
    {id:'nami-first-en',name:'Nami',set:'Open Seas',num:'OS–031',print:'First print',lang:'EN',game:'One Piece',price:null,hues:['#f8c288','#a95f3e','#5a3e40']}
  ];
  const byId = Object.fromEntries(catalog.map(c=>[c.id,c]));
  const identity = (c) => [c.set,c.num,c.print,c.lang].join(' · ');
  const seed = () => ({extra:[{id:'seed-luffy',card:'luffy-wave-en',quantity:1,costCents:850},{id:'seed-eevee',card:'eevee-first-en',quantity:1,costCents:900},{id:'seed-gwen',card:'gwen-std-en',quantity:1,costCents:null},{id:'seed-joltik',card:'joltik-first-en',quantity:2,costCents:500},{id:'seed-nami',card:'nami-first-en',quantity:1,costCents:null}],showDate:'2026-12-19',showZone:'',dismissedShow:'',layout:'grid',range:30});
  const seedShared = () => ({lots:[{id:LOT,quantity:3,costCents:1200}],stages:[],entries:[]});
  const local = () => read(LOCAL, seed);
  const ledger = () => read(SHARED, seedShared);
  const staged = (s) => (Array.isArray(s.stages)?s.stages:[]).reduce((n,l) => n + (l.lotId === LOT ? Number(l.quantity)||0 : 0), 0);
  function getHoldings() {
    const s = ledger();
    const lv = Array.isArray(s.lots) ? s.lots.find(l=>l.id===LOT) : null;
    const ahri = lv && lv.quantity > 0 ? [{...lv,card:'ahri-sig-en',reserved:staged(s)}] : [];
    const extra = local().extra;
    const copies=Array.isArray(extra)?extra:[];
    return [...copies.filter(x=>x.id.startsWith('added-')),...ahri,...copies.filter(x=>!x.id.startsWith('added-'))].filter(x=>byId[x.card] && Number.isInteger(x.quantity) && x.quantity > 0);
  }
  function art(c) {
    const [a,b,d] = c.hues;
    return '<svg class="art" aria-hidden="true" viewBox="0 0 160 108" preserveAspectRatio="xMidYMid slice" xmlns="http://www.w3.org/2000/svg"><rect width="160" height="108" fill="'+a+'"/><circle cx="116" cy="24" r="36" fill="'+b+'" opacity=".44"/><path d="M-8 94 54 15 74 46 97 31 185 108Z" fill="'+b+'"/><path d="M-11 106 42 58 75 85 95 51 174 100 174 120Z" fill="'+d+'"/><path d="M129 57v17m-8-8.5h16M21 22v10m-5-5h10M144 18v10m-5-5h10" stroke="'+d+'" stroke-width="2"/><circle cx="55" cy="52" r="3" fill="'+a+'"/></svg>';
  }
  const trend = {
    7:[.96,.97,.958,.973,.976,.971,1],
    30:[.895,.901,.899,.921,.946,.926,.943,.961,.955,.966,.963,.983,1],
    90:[.82,.817,.851,.864,.853,.892,.921,.910,.932,.938,.952,.963,.982,1]
  };
  function linePoints(values) {
    return values.map((v,i) => [i * 400 / (values.length-1), 79-(v-.8)*255].map(n=>n.toFixed(1)).join(',')).join(' ');
  }
  function renderTrend(total) {
    const range = trend[local().range] ? local().range : 30;
    const values = trend[range];
    const first = Math.round(total * values[0]);
    const points = linePoints(values);
    $('#trend-fill').setAttribute('points', '0,92 ' + points + ' 400,92');
    $('#trend-line').setAttribute('points',points);
    echo('collection-total',money(total));
    echo('collection-change','+'+money(total-first)+' in '+range+' days');
    echo('chart-start',range+' days ago');
    $('#trend-chart').setAttribute('aria-label','Illustrative '+range+' day repricing of the cards you hold today: '+money(first)+' to '+money(total));
    document.querySelectorAll('[data-range]').forEach(b=>b.setAttribute('aria-pressed',Number(b.dataset.range)===range?'true':'false'));
  }
  const findText = (c,q) => (c.name+' '+identity(c)+' '+c.game).toLowerCase().includes(q);
  function renderCollection() {
    const all = getHoldings();
    const priced = all.filter(l => byId[l.card].price !== null);
    renderTrend(priced.reduce((n,l)=>n + l.quantity * byId[l.card].price,0));
    echo('price-coverage',priced.length+' of '+all.length+' holdings priced'+(priced.length < all.length?' · Missing quotes excluded':'')+'.');
    if (!priced.length) { echo('collection-total','—'); echo('collection-change','No comparable prices'); }
    const q = $('#filter-search').value.trim().toLowerCase();
    const game = $('#filter-game').value;
    const sort = $('#sort-cards').value;
    const found = all.filter(l => (!game || byId[l.card].game === game) && findText(byId[l.card],q));
    if(sort==='name') found.sort((a,b)=>byId[a.card].name.localeCompare(byId[b.card].name));
    if(sort==='value') found.sort((a,b)=>(byId[a.card].price === null)-(byId[b.card].price === null)||b.quantity*byId[b.card].price-a.quantity*byId[a.card].price);
    const view = $('#layout-view').value;
    $('#holdings').classList.toggle('list', view==='list');
    echo('holdings-count',found.reduce((n,l)=>n+l.quantity,0)+' copies');
    $('#holdings').innerHTML = found.length ? found.map(l=>{
      const c = byId[l.card];
      return '<button type="button" class="card" data-lot="'+safe(l.id)+'" aria-label="'+safe(c.name+', '+identity(c)+', '+l.quantity+' copies')+'">'+art(c)+'<span class="cardmeta"><strong>'+safe(c.name)+'</strong><small>'+safe(c.print)+' · '+safe(c.lang)+' · ×'+l.quantity+(l.reserved?' ('+l.reserved+' staged)':'')+'</small><b>'+(c.price===null?'No quote':money(l.quantity*c.price))+'</b></span></button>';
    }).join('') : '<p class="empty">No cards match. Try another name or switch to All games.</p>';
  }
  function detail(lotId, reopen=false) {
    const l = getHoldings().find(x=>x.id===lotId);
    if(!l) return;
    const c=byId[l.card];
    echo('detail-title',c.name);
    const available=l.quantity-(Number(l.reserved)||0);
    const range = local().range || 30;
    const cHistory = trend[range] || trend[30];
    let stageUI = '';
    if(l.id===LOT) {
      stageUI='<div class="divider"></div><h3>Prepare for December Card Show</h3><p class="muted">'+available+' free to stage · '+(Number(l.reserved)||0)+' staged · '+l.quantity+' owned</p>';
      if(available>0) {
        stageUI += '<form id="stage-form" class="form-stack"><div class="paired"><label>Copies to stage<input type="number" id="stage-count" min="1" max="'+available+'" value="'+Math.min(available,2)+'" required></label><label>Asking price per copy (USD)<input type="number" id="stage-ask" min="0" max="100000" step=".01" value="25.00" required></label></div><button class="btn primary" type="submit">Stage for show</button></form>';
      }
      if(l.reserved) stageUI += '<a class="btn" href="./vendor.html">Open Vendor table</a>';
      stageUI += '<p id="stage-status" class="status" role="status"></p><small>Staging reserves this lot. Switching roles alone moves nothing.</small>';
    }
    $('#detail-content').innerHTML = '<p class="details-identity">'+safe(identity(c))+' · '+safe(c.game)+'</p>'+art(c)+'<div class="metrics"><div class="metric">Estimated market<b>'+(c.price===null?'No exact quote':money(c.price)+' per copy')+'</b></div><div class="metric">You paid<b>'+money(l.costCents)+(l.costCents===null?'':' per copy')+'</b></div></div><p><b>'+l.quantity+' owned</b> · '+(c.price===null?'Not included in market total':money(l.quantity*c.price)+' estimated lot value')+'</p>'+(c.price===null?'<p class="muted">No exact market history in this sample.</p>':'<div><p class="eyebrow">'+range+'-day sample price history</p><svg class="trend-visual" role="img" aria-label="Sample card history from '+safe(money(Math.round(c.price*cHistory[0])))+' to '+safe(money(c.price))+'" viewBox="0 0 400 92" preserveAspectRatio="none"><polyline points="'+linePoints(cHistory)+'" stroke="currentColor" stroke-width="3" fill="none" vector-effect="non-scaling-stroke"/></svg></div>')+stageUI;
    const form=$('#stage-form');
    if (form) form.addEventListener('submit',event=>{
      event.preventDefault();
      const quantity=Number($('#stage-count').value), askCents=toCents($('#stage-ask').value);
      const s=ledger(), lv=s.lots.find(x=>x.id===LOT), newAvailable=lv ? lv.quantity-staged(s) : 0;
      if(!Number.isInteger(quantity)||quantity<1||quantity>newAvailable||!Number.isInteger(askCents)||askCents<0) {
        echo('stage-status','Inventory changed. Close and reopen the card to check your available copies.'); return;
      }
      const old=s.stages.find(x=>x.id===LISTING && x.lotId===LOT);
      const detailAfter={id:LISTING,lotId:LOT,quantity:(old ? old.quantity : 0)+quantity,askCents};
      const saved=write(SHARED,{...s,stages:old?s.stages.map(x=>x===old?detailAfter:x):[...s.stages,detailAfter]});
      renderCollection();
      detail(lotId,true);
      echo('stage-status',saved ? quantity+' '+(quantity===1?'copy':'copies')+' staged. You still own '+lv.quantity+'.' : 'Browser storage is unavailable. The reservation is only in this view.');
      const link=$('#detail-content a');
      if(link) link.focus();
    });
    if(!reopen) $('#detail-dialog').showModal();
  }
  function syncPrinting() {
    const p=byId[$('#printing-choice').value];
    echo('printing-note',p?(p.price===null?'No exact market quote. ':'Estimated market: '+money(p.price)+' per copy. ')+'Confirm the set, number, finish and language.':$('#printing-choice').options.length>1?'Choose the exact printing before adding.':'No sample printings match that search.');
    $('#confirm-add').disabled=!p;
  }
  function filterCatalog() {
    const q=$('#catalog-search').value.trim().toLowerCase();
    const results=catalog.filter(c=>findText(c,q));
    const choice=$('#printing-choice');
    const previous=choice.value;
    choice.innerHTML='<option value="" disabled selected>'+(results.length?'Choose a printing':'No matching cards')+'</option>'+results.map(c=>'<option value="'+safe(c.id)+'">'+safe(c.name+' · '+identity(c))+'</option>').join('');
    if(results.some(c=>c.id===previous))choice.value=previous;
    syncPrinting();
  }
  function todayIn(zone) {
    const props = new Intl.DateTimeFormat('en-CA',{timeZone:zone||undefined,year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date());
    const part = name => props.find(x=>x.type===name).value;
    return [part('year'),part('month'),part('day')].join('-');
  }
  function startCollector() {
    const state = local();
    try {
      if (!location.search && !location.hash && state.showZone && state.showDate === todayIn(state.showZone) && state.dismissedShow !== state.showDate) {
        location.replace('./show.html');
        return;
      }
    } catch { /* invalid or unsupported zone leaves collection usable */ }
    const view=$('#layout-view');
    view.value=local().layout==='list'?'list':'grid';
    ['#filter-search','#filter-game','#sort-cards'].forEach(s=>$(s).addEventListener(s==='#filter-search'?'input':'change',renderCollection));
    view.addEventListener('change',()=>{write(LOCAL,{...local(),layout:view.value}); renderCollection();});
    document.querySelectorAll('[data-range]').forEach(b=>b.addEventListener('click',()=>{
      write(LOCAL,{...local(),range:Number(b.dataset.range)});
      renderCollection();
    }));
    $('#holdings').addEventListener('click',e=>{
      const hit=e.target.closest('[data-lot]');
      if(hit) detail(hit.dataset.lot);
    });
    $('#open-add').addEventListener('click',()=>{
      $('#add-form').reset();
      filterCatalog();
      $('#add-dialog').showModal();
      $('#catalog-search').focus();
    });
    document.querySelectorAll('[data-close]').forEach(x=>x.addEventListener('click',()=>document.getElementById(x.dataset.close).close()));
    $('#catalog-search').addEventListener('input',filterCatalog);
    $('#printing-choice').addEventListener('change',syncPrinting);
    $('#add-form').addEventListener('submit',e=>{
      e.preventDefault();
      const c=byId[$('#printing-choice').value];
      const quantity=Number($('#add-quantity').value);
      const rawCost=$('#add-cost').value, costCents=rawCost===''?null:toCents(rawCost);
      if(!c||!Number.isInteger(quantity)||quantity<1||quantity>99||(costCents!==null&&(!Number.isInteger(costCents)||costCents<0))) return;
      const curr=local(), id='added-'+Date.now().toString(36)+'-'+Math.random().toString(36).slice(2,6);
      const saved=write(LOCAL,{...curr,extra:[{id,card:c.id,quantity,costCents},...curr.extra]});
      $('#add-dialog').close();
      $('#filter-search').value='';
      $('#filter-game').value='';
      $('#sort-cards').value='recent';
      renderCollection();
      echo('collection-status',quantity+' '+c.name+' · '+c.print+(saved?' added.':' added for this view only; storage is unavailable.'));
      $('#open-add').focus();
    });
    addEventListener('pageshow',renderCollection);
    renderCollection();
  }
  const wants=new Set(['eevee-first-en','ahri-sig-en']);
  const sampleRows=[{card:'eevee-first-en',ask:1200},{card:'eevee-mirror-en',ask:1050},{card:'ahri-sig-en',ask:2700},{card:'joltik-first-en',ask:500},{card:'eevee-first-en',ask:1100,unverified:true}];
  function renderMatches() {
    const only=$('#matches-only').checked;
    const matches=sampleRows.filter(x=>!x.unverified && wants.has(x.card));
    const found=only?matches:sampleRows;
    echo('match-heading',matches.length+' exact matches');
    $('#match-list').innerHTML=found.map(x=>{
      const c=byId[x.card], match=!x.unverified && wants.has(x.card);
      return '<div class="match-row"><div><h3>'+safe(c.name)+'</h3><small>'+safe(x.unverified?[c.set,c.num,'Finish unspecified',c.lang].join(' · '):identity(c))+'</small>'+(match?'<div><span class="tag">On your list</span></div>':x.unverified?'<div><span class="tag">Possible · check finish</span></div>':'')+'</div><b>'+money(x.ask)+'</b></div>';
    }).join('');
  }
  function startShow() {
    const date=$('#show-date');
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
    date.value=local().showDate || '';
    echo('show-zone','Scheduled in '+(local().showZone||zone)+'. Opens from Collection on the saved date.');
    document.querySelectorAll('[data-exit-show]').forEach(link=>link.addEventListener('click',()=>{
      const state=local();
      try {
        if (state.showZone && state.showDate && state.showDate === todayIn(state.showZone)) {
          write(LOCAL,{...state,dismissedShow:state.showDate});
        }
      } catch { /* an unsupported zone must not block navigation */ }
    }));
    $('#date-form').addEventListener('submit', e=>{
      e.preventDefault();
      if(!date.value) return;
      const past = local();
      const saved=write(LOCAL,{...past,showDate:date.value,showZone:zone,dismissedShow:past.showDate===date.value?past.dismissedShow:''});
      echo('show-zone','Scheduled in '+zone+'. Opens from Collection on the saved date.');
      echo('date-status', saved ? 'Show date saved in this browser.' : 'Storage unavailable. The date was kept for this view only.');
    });
    $('#sample-qr').addEventListener('click',()=>{
      $('#qr-input').value=SAMPLE_TABLE;
      $('#qr-form').requestSubmit();
    });
    $('#qr-form').addEventListener('submit',e=>{
      e.preventDefault();
      if($('#qr-input').value.trim()!==SAMPLE_TABLE) {
        $('#match-results').hidden=true;
        echo('show-status','This prototype accepts only the sample table. Try “Use sample table.”');
        return;
      }
      $('#match-results').hidden=false;
      renderMatches();
      echo('show-status','Sample table checked against your private demo wants.');
    });
    $('#matches-only').addEventListener('change',renderMatches);
  }
  if(document.body.dataset.view==='collector')startCollector();
  else startShow();
})();
