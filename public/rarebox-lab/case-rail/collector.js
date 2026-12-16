(() => {
  'use strict';
  const THEME = 'rarebox_case_rail_theme';
  const LOCAL = 'rarebox_case_rail_public_collector_v1';
  const SHARED = 'rarebox_case_rail_public_demo_v1';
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
  // Absent storage is a first visit. Unreadable or invalid data is not.
  const lastRead = new Map();
  function validState(key, s) {
    const cents = n => Number.isSafeInteger(n) && n >= 0 && n <= 10000000;
    if (key === LOCAL) {
      if (!Array.isArray(s?.extra) || !['showDate','showZone','dismissedShow'].every(k => s[k] === undefined || typeof s[k] === 'string')) return false;
      const ids = new Set([LOT]);
      for (const row of s.extra) {
        if (typeof row?.id !== 'string' || !row.id.trim() || ids.has(row.id) ||
            typeof row.card !== 'string' || !Object.hasOwn(byId, row.card) ||
            !Number.isInteger(row.quantity) || row.quantity < 1 || row.quantity > 99 ||
            row.reserved !== undefined || !(row.costCents === null || cents(row.costCents))) return false;
        ids.add(row.id);
      }
      return true;
    }
    // This preview shares exactly one lot and at most one reservation with Vendor.
    const qty = (n, max) => Number.isInteger(n) && n >= 0 && n <= max;
    if (!Array.isArray(s?.lots) || s.lots.length !== 1 || !Array.isArray(s.stages) || s.stages.length > 1 || !Array.isArray(s.entries)) return false;
    const lot = s.lots[0];
    return lot?.id === LOT && qty(lot.quantity, 3) && cents(lot.costCents) &&
      s.stages.every(t => t?.id === LISTING && t.lotId === LOT && qty(t.quantity, lot.quantity) && cents(t.askCents)) &&
      s.entries.every(e => ['sale','reversal'].includes(e?.kind) && typeof e.id === 'string' &&
        ['paidCents','cashCents','externalCents','grossCents'].every(k => Number.isSafeInteger(e[k]))) &&
      (s.draft == null || (s.draft.listingId === LISTING && ['id','amount','cash','external'].every(k => typeof s.draft[k] === 'string')));
  }
  function read(key, fallback) {
    const id = key === LOCAL ? 'collector-storage-alert' : 'stock-storage-alert';
    try {
      const raw = localStorage.getItem(key);
      const state = raw === null ? fallback() : JSON.parse(raw);
      if (!validState(key, state)) throw new Error('Invalid preview state');
      lastRead.set(key, raw);
      document.getElementById(id)?.remove();
      return state;
    } catch {
      lastRead.delete(key);
      if (!document.getElementById(id)) {
        const warning = document.createElement('p');
        warning.id = id;
        warning.className = 'status';
        warning.setAttribute('role','alert');
        warning.textContent = (key === LOCAL ? 'Saved collection' : 'Vendor stock') + ' unavailable. These holdings are hidden and changes are paused. No saved data was replaced.';
        $('#main').prepend(warning);
      }
      return key === LOCAL ? {...fallback(), extra:[], showDate:''} : {lots:[], stages:[], entries:[]};
    }
  }
  function write(key, value) {
    // Do not overwrite malformed data or a newer snapshot from another tab.
    if (!lastRead.has(key) || !validState(key, value)) return false;
    try { if (localStorage.getItem(key) !== lastRead.get(key)) return false; }
    catch { return false; }
    try { localStorage.setItem(key, JSON.stringify(value)); }
    catch {
      // A reservation is shared with Vendor or it did not happen.
      if (key !== SHARED) memory[key] = value;
      return false;
    }
    memory[key] = value;
    return true;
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
  const catalog = window.RAREBOX_PUBLIC_CATALOG || [];
  const byId = Object.fromEntries(catalog.map(c=>[c.id,c]));
  const identity = (c) => [c.set,c.num,c.print,c.lang].join(' · ');
  const seed = () => ({extra:[
    {id:'seed-charizard',card:'charizard-151-en',quantity:1,costCents:null},
    {id:'seed-luffy',card:'luffy-manga-en',quantity:1,costCents:null},
    {id:'seed-eevee',card:'eevee-first-en',quantity:3,costCents:null},
    {id:'seed-elsa',card:'elsa-207-en',quantity:1,costCents:null},
    {id:'seed-ring',card:'ring-246-en',quantity:1,costCents:null},
    {id:'seed-blue-eyes',card:'blue-eyes-25-en',quantity:1,costCents:null}
  ],showDate:'2026-12-19',showZone:'',dismissedShow:'',layout:'grid',range:30});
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
    return '<span class="art card-art" data-card-art><span class="art-placeholder"><b>RB</b><small>'+safe(c.game)+'</small></span>'+
      (c.image ? '<img data-art-src="'+safe(c.image)+'" alt="" width="146" height="204" referrerpolicy="no-referrer" decoding="async" loading="lazy">' : '')+'</span>';
  }
  const artHosts = new Set(['images.pokemontcg.io','optcgapi.com','cmsassets.rgpub.io','cards.lorcast.io','cards.scryfall.io','images.ygoprodeck.com','tcgplayer-cdn.tcgplayer.com']);
  function canShowArt() { return navigator.onLine !== false; }
  function syncArt() {
    const online=canShowArt();
    document.documentElement.dataset.artConnectivity=online?'online':'offline';
    document.querySelectorAll('[data-card-art] img[data-art-src]').forEach(img=>{
      const host=img.closest('[data-card-art]');
      if (!img.dataset.bound) {
        img.dataset.bound='1';
        img.addEventListener('load',()=>{
          if (canShowArt() && img.hasAttribute('src') && img.naturalWidth>0) host.classList.add('has-art');
        });
        img.addEventListener('error',()=>host.classList.remove('has-art'));
      }
      if(!online) { host.classList.remove('has-art'); img.removeAttribute('src'); return; }
      if(img.hasAttribute('src')) return;
      try {
        const url=new URL(img.dataset.artSrc);
        if(url.protocol==='https:' && artHosts.has(url.hostname) && !url.username && !url.password) img.src=url.href;
      } catch {}
    });
  }
  addEventListener('offline',syncArt);
  addEventListener('online',syncArt);
  const DAY=86400000;
  const ranges=[7,30,90];
  const selectedRange=()=>ranges.includes(local().range)?local().range:30;
  const day=(s)=>Date.parse(String(s).slice(0,10)+'T00:00:00Z');
  const refDate=catalog.flatMap(c=>[String(c.observed||'').slice(0,10),c.history?.at(-1)?.[0]||'']).sort().at(-1)||'';
  const prettyDate=(d)=>d && Number.isFinite(day(d))?new Intl.DateTimeFormat('en-US',{dateStyle:'medium',timeZone:'UTC'}).format(day(d)):'Date unavailable';
  function pointsInRange(points,range) {
    const end=day(refDate);
    return points.filter(([d])=>day(d)<=end&&day(d)>=end-(range-1)*DAY);
  }
  function xy(points) {
    if(points.length<2)return '';
    const first=day(points[0][0]), span=Math.max(DAY,day(points.at(-1)[0])-first);
    const values=points.map(x=>x[1]); const lo=Math.min(...values), hi=Math.max(...values);
    return points.map(([d,v])=>[(day(d)-first)*400/span,hi===lo?46:83-(v-lo)*65/(hi-lo)].map(n=>n.toFixed(1)).join(',')).join(' ');
  }
  function summarySeries(priced, range) {
    if(!priced.length) return {covered:0,values:[]};
    const rows=priced.map(l=>({l, data:new Map(pointsInRange(byId[l.card].history||[],range))}))
      .sort((a,b)=>b.data.size-a.data.size);
    let days=[], cohort=[];
    for(const row of rows) {
      const next=cohort.length?days.filter(d=>row.data.has(d)):[...row.data.keys()];
      if(next.length<3) continue;
      days=next;
      cohort.push(row);
    }
    const coveredCents=cohort.reduce((sum,{l})=>sum+l.quantity*byId[l.card].price,0);
    return {covered:cohort.length,coveredCents,values:days.map(d=>[d,cohort.reduce((sum,row)=>sum+row.data.get(d)*row.l.quantity,0)])};
  }
  function renderTrend(all) {
    const priced = all.filter(l => Number.isFinite(byId[l.card].price));
    const total=priced.reduce((n,l)=>n+l.quantity * byId[l.card].price,0);
    const range=selectedRange();
    const {values:history,covered,coveredCents=0}=summarySeries(priced,range);
    const first=history[0], last=history.at(-1);
    const points=xy(history);
    $('#trend-fill').setAttribute('points',points?'0,92 '+points+' 400,92':'');
    $('#trend-line').setAttribute('points',points);
    echo('collection-total',priced.length?money(total):'—');
    const span=(a,b)=>{
      if(a===b || !a || !b)return prettyDate(a);
      const start=a.slice(0,4)===b.slice(0,4)?prettyDate(a).split(',')[0]:prettyDate(a);
      return start+' – '+prettyDate(b);
    };
    const amounts=history.map(([,v])=>v);
    echo('trend-upper',points?money(Math.max(...amounts)):'—');
    echo('trend-lower',points?money(Math.min(...amounts)):'—');
    $('#trend-chart').dataset.empty=points?'false':'true';
    const share=total>0?' · '+(100*coveredCents/total).toFixed(1)+'% of priced value':'';
    const delta=points ? last[1]-first[1] : 0;
    echo('collection-change',points
      ? 'Archive change '+(delta<0?'−':delta>0?'+':'')+money(Math.abs(delta))+' · '+span(first[0],last[0])
      : 'Archive change unavailable');
    echo('trend-coverage',points
      ? covered+' of '+all.length+' holdings'+share+' · '+history.length+' dates'
      : 'Not enough shared archive dates for this range.');
    echo('chart-start',first?prettyDate(first[0]):'—');
    echo('chart-end',last?prettyDate(last[0]):'—');
    const archived=priced.filter(l=>byId[l.card].quoteType==='archive').length;
    const dates=priced.map(l=>String(byId[l.card].observed||'').slice(0,10)).sort();
    echo('price-coverage',priced.length+' of '+all.length+' holdings priced'+(archived?' · '+archived+' from archive':'')+(priced.length<all.length?' · Missing quotes excluded':'')+'.');
    echo('snapshot-date',priced.length?'Rarebox snapshot (USD) · '+span(dates[0],dates.at(-1)):'No quotes available.');
    $('#trend-chart').setAttribute('aria-label',points?'Guide estimate change for '+covered+' current demo holdings on shared archived dates from '+prettyDate(first[0])+' to '+prettyDate(last[0]):'Not enough comparable archive observations for this range');
    document.querySelectorAll('[data-range]').forEach(b=>b.setAttribute('aria-pressed',Number(b.dataset.range)===range?'true':'false'));
  }
  const quoteLabel=(c)=>{
    if(c.quoteType==='archive') return 'Last archived estimate';
    if(!c.observed || c.price===null) return 'Exact estimate unavailable';
    const observed=Date.parse(c.observed);
    return Number.isFinite(observed) && Date.now()-observed > 36*3600000 ? 'Older Rarebox snapshot' : 'Rarebox market estimate';
  };
  function detailHistory(c, range) {
    const points=pointsInRange(c.history||[],range);
    const first=points[0], last=points.at(-1);
    const line=xy(points);
    const latest=c.history?.at(-1);
    const lo=line?Math.min(...points.map(p=>p[1])):null, hi=line?Math.max(...points.map(p=>p[1])):null;
    const labels=line?'<div class="chart-price-axis" aria-hidden="true"><span>'+money(hi)+'</span><span>'+money(lo)+'</span></div>':'';
    const dates=first?'<div class="chart-axis"><span>'+safe(prettyDate(first[0]))+'</span><span>'+safe(prettyDate(last[0]))+'</span></div>':'';
    return '<section class="detail-history" aria-label="Recorded price history">'+
      '<div class="chart-header"><div><p class="eyebrow">Price history</p><b>'+safe(quoteLabel(c))+'</b><div class="detail-quote">'+(c.price===null?'No exact quote':money(c.price))+'</div><small class="muted">'+safe(c.observed?prettyDate(c.observed)+' · USD per copy':'Date unavailable')+'</small></div><span class="tag">'+range+'D</span></div>'+
      '<div class="chart-surface">'+(line?'<div class="chart-plot">'+labels+'<svg class="trend-visual" role="img" aria-label="Archived prices from '+safe(prettyDate(first[0]))+' to '+safe(prettyDate(last[0]))+'" viewBox="0 0 400 92" preserveAspectRatio="none"><path d="M0 18H400 M0 50.5H400 M0 83H400" stroke="currentColor" opacity=".20" stroke-dasharray="4 5"/><polygon points="0,92 '+line+' 400,92" fill="currentColor" opacity=".12"/><polyline points="'+line+'" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" fill="none" vector-effect="non-scaling-stroke"/></svg></div>':'<p class="detail-chart-empty muted">Fewer than two recorded dates in this range.</p>')+dates+'</div>'+
      '<p class="caption muted">'+points.length+' recorded dates'+(latest?' · Latest archived: '+money(latest[1])+' on '+safe(prettyDate(latest[0])):'')+'</p></section>';
  }
  const normalizeSearch = value => String(value).normalize('NFKD')
    .replace(/\p{M}/gu, '').replace(/\p{Pd}/gu, '-').toLowerCase().trim();
  const findText = (c, query) => {
    const label = normalizeSearch([c.name, identity(c), c.game].join(' '));
    return normalizeSearch(query).split(/\s+/).filter(Boolean).every(term => label.includes(term));
  };
  function renderCollection() {
    const all = getHoldings();
    renderTrend(all);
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
      const label=[c.name, identity(c), l.quantity+(l.quantity===1?' copy':' copies')];
      if(l.reserved) label.push(l.reserved+' staged');
      label.push(c.price===null?'No quote':money(l.quantity*c.price)+' estimated value');
      return '<button type="button" class="card" data-lot="'+safe(l.id)+'" aria-label="'+safe(label.join(', '))+'">'+art(c)+'<span class="cardmeta"><strong>'+safe(c.name)+'</strong><small>'+safe(c.print)+' · '+safe(c.lang)+' · ×'+l.quantity+(l.reserved?' ('+l.reserved+' staged)':'')+'</small><b>'+(c.price===null?'No quote':money(l.quantity*c.price))+'</b></span></button>';
    }).join('') : '<p class="empty">No cards match. Try another name or switch to All games.</p>';
    syncArt();
  }
  function detail(lotId, reopen=false) {
    const l = getHoldings().find(x=>x.id===lotId);
    if(!l) return;
    const c=byId[l.card];
    echo('detail-title',c.name);
    const available=l.quantity-(Number(l.reserved)||0);
    const range = selectedRange();
    let stageUI = '';
    if(l.id===LOT) {
      stageUI='<div class="divider"></div><h3>Prepare for December Card Show</h3><p class="muted">'+available+' free to stage · '+(Number(l.reserved)||0)+' staged · '+l.quantity+' owned</p>';
      if(available>0) {
        stageUI += '<form id="stage-form" class="form-stack"><div class="paired"><label>Copies to stage<input type="number" id="stage-count" min="1" max="'+available+'" value="'+Math.min(available,2)+'" required></label><label>Asking price per copy (USD)<input type="number" id="stage-ask" min="0" max="100000" step=".01" value="25.00" required></label></div><button class="btn primary" type="submit">Stage for show</button></form>';
      }
      if(l.reserved) stageUI += '<a class="btn" href="./vendor.html">Open Vendor table</a>';
      stageUI += '<p id="stage-status" class="status" role="status"></p><small>Staging reserves this lot. Switching roles alone moves nothing.</small>';
    }
    $('#detail-content').innerHTML = '<p class="details-identity">'+safe(identity(c))+' · '+safe(c.game)+'</p>'+detailHistory(c,range)+
      '<div class="detail-owned">'+art(c)+'<div><p><b>'+l.quantity+' owned in demo</b> · '+(c.price===null?'Not included in market total':money(l.quantity*c.price)+' estimated lot value')+'</p>'+
      '<p><small class="muted">You paid · demo</small><br><b>'+money(l.costCents)+(l.costCents===null?'':' per copy')+'</b></p></div></div>'+stageUI;
    syncArt();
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
      if (!saved) {
        echo('stage-status','Could not save the reservation. No stock changed. Try again when browser storage is available.');
        return;
      }
      renderCollection();
      detail(lotId,true);
      echo('stage-status',quantity+' '+(quantity===1?'copy':'copies')+' staged. You still own '+lv.quantity+'.');
      const link=$('#detail-content a[href="./vendor.html"]');
      if(link) link.focus();
    });
    if(!reopen) $('#detail-dialog').showModal();
  }
  function syncPrinting() {
    const p=byId[$('#printing-choice').value];
    echo('printing-note',p?(p.price===null?'No exact market quote. ':quoteLabel(p)+': '+money(p.price)+' per copy · '+prettyDate(p.observed)+'. ')+'Confirm the set, number, finish and language.':$('#printing-choice').options.length>1?'Choose the exact printing before adding.':'No sample printings match that search.');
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
      if(!hit) return;
      const id=hit.dataset.lot;
      detail(id);
      const dialog=$('#detail-dialog');
      if(dialog.open) dialog.addEventListener('close',()=>{
        // Staging replaces the grid, so the original trigger may be detached.
        if(document.querySelector('dialog[open]')) return;
        const card=Array.from($('#holdings').querySelectorAll('[data-lot]')).find(button=>button.dataset.lot===id);
        (card || $('#filter-search')).focus();
      },{once:true});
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
      if (!write(LOCAL,{...curr,extra:[{id,card:c.id,quantity,costCents},...curr.extra]})) {
        memory[LOCAL]=curr;
        const note=$('#printing-note');
        note.textContent='Cards were not added. Browser storage is unavailable. Your entries are still here; try again.';
        note.tabIndex=-1;
        note.focus();
        return;
      }
      $('#add-dialog').close();
      $('#filter-search').value='';
      $('#filter-game').value='';
      $('#sort-cards').value='recent';
      renderCollection();
      echo('collection-status',quantity+' '+c.name+' · '+c.print+' added.');
      $('#open-add').focus();
    });
    addEventListener('pageshow',renderCollection);
    renderCollection();
  }
  const wants=new Set(['eevee-first-en','ahri-sig-en']);
  const sampleRows=[{card:'eevee-first-en',ask:1200},{card:'eevee-mirror-en',ask:1050},{card:'ahri-sig-en',ask:2700},{card:'luffy-std-en',ask:500},{card:'eevee-first-en',ask:1100,unverified:true}];
  function renderMatches() {
    const only=$('#matches-only').checked;
    const matches=sampleRows.filter(x=>!x.unverified && wants.has(x.card));
    const found=only?matches:sampleRows;
    echo('match-heading',matches.length+' exact matches');
    $('#match-list').innerHTML=found.map(x=>{
      const c=byId[x.card], match=!x.unverified && wants.has(x.card);
      return '<div class="match-row">'+(!x.unverified?art(c):'')+'<div><h3>'+safe(c.name)+'</h3><small>'+safe(x.unverified?[c.set,c.num,'Finish unspecified',c.lang].join(' · '):identity(c))+'</small>'+(match?'<div><span class="tag">On your list</span></div>':x.unverified?'<div><span class="tag">Possible · check finish</span></div>':'')+'</div><b>'+money(x.ask)+'<small class="demo-ask">Demo ask</small></b></div>';
    }).join('');
    syncArt();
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
          // A readable schedule may outlast a storage quota. Never redirect an
          // explicit exit back into Show Mode when dismissal cannot be saved.
          if (!write(LOCAL,{...state,dismissedShow:state.showDate})) {
            link.href='./collector.html?from-show=1';
          }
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
  syncArt();
  if(document.body.dataset.view==='collector')startCollector();
  else startShow();
})();
