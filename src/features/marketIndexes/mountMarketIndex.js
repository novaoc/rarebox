import raw from './market-index-data.js'
import labels from './market-basket-labels.js'
import segments from './pokemon-segments.js'

export function mountMarketIndex(root, initialGame = '') {
  const [english, ...otherGames] = raw.games;
  const pokemonEnglish = {
    ...english, name: 'Pokémon · English singles',
    scopeNote: 'Fixed sample of ungraded cards from the English Pokémon catalog. The quote archive does not independently label every printing language. No slabs or sealed products.',
    sourceNote: 'Rarebox public USD guide archive. This is not Card Ladder’s Pokémon basket or a measure of the full Pokémon market.',
  };
  const data={
    archive:{revision:raw.archiveRevision,asOf:raw.archiveAsOf},currency:raw.currency,base:raw.base||raw.methodology?.base,methodology:raw.methodology,
    series:[pokemonEnglish,...segments.games,...otherGames].map(g=>({...g,basketCount:g.basketSize,basket:g.basket||g.constituents,
      observations:(g.points||[]).map(([date,value,covered])=>({date,value,covered,basketCount:g.basketSize}))}))
  };
  const $=id=>root.querySelector('#'+id);
  const set=(id,value)=>{ $(id).textContent=value; };
  if(!data || !Array.isArray(data.series) || !data.series.length) {
    set('market-status','The index snapshot is not available.');
    return;
  }
  const fmt=new Intl.NumberFormat('en-US',{maximumFractionDigits:2,minimumFractionDigits:2});
  const asDate=new Intl.DateTimeFormat('en-US',{dateStyle:'medium',timeZone:'UTC'});
  const date=value=>value?asDate.format(new Date(value+'T00:00:00Z')):'—';
  const time=value=>Date.parse(value+'T00:00:00Z');
  const valid=x=>x&&typeof x.date==='string'&&Number.isFinite(time(x.date))&&Number.isFinite(x.value)&&x.value>0;
  const series=data.series.filter(s=>s && typeof s.id==='string' && Array.isArray(s.observations));
  const periods=[...root.querySelectorAll('[data-period]')];
  const space='http://www.w3.org/2000/svg';
  let id=series.some(s=>s.id===initialGame)?initialGame:series[0]?.id;
  let period='90';
  let basketGame='';
  let basketLimit=12;
  const basketFind=$('basket-find'),basketSet=$('basket-set'),basketMore=$('basket-more');
  const normalize=value=>String(value??'').normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().trim();
  const titleCase=value=>String(value||'').replace(/[-_]+/g,' ').replace(/\S+/g,x=>x.charAt(0).toUpperCase()+x.slice(1));
  const finishLabel=(value)=>({normal:'Normal',holofoil:'Holofoil',reverseholofoil:'Reverse Holofoil',foil:'Foil',etched:'Etched Foil',unlimited:'Unlimited','1stedition':'1st Edition'}[normalize(value).replace(/[-_ ]/g,'')]||titleCase(value));
  const basketLabels=labels?.byProduct||{};
  function labelBasketCard(game,card){
    const productId=String(card.productId??'');
    const info=basketLabels[game+':'+productId]||basketLabels[productId]||{};
    const archivalNumber=String(card.cardKey??'');
    const number=String(card.number||info.cardNumber||info.number||(archivalNumber!==productId?archivalNumber:'')).trim();
    const rawTitle=String(card.setName||info.setName||info.set||'').trim();
    const setName=game==='pokemon'&&card.set==='base1'&&rawTitle==='Base'?'Base Set':rawTitle;
    return {name:String(card.name||info.name||'').trim(),number,setName,rawSet:String(card.set||''),searchNumber:archivalNumber!==productId?archivalNumber:'',finish:finishLabel(card.printing||card.variant)};
  }
  function renderBasket(s){
    const rows=(Array.isArray(s.basket)?s.basket:[]).map(c=>labelBasketCard(s.id,c));
    const setNames=new Map();
    for(const c of rows) if(c.rawSet&&c.setName&&!setNames.has(c.rawSet))setNames.set(c.rawSet,c.setName);
    for(const c of rows) if(c.rawSet&&!setNames.has(c.rawSet))setNames.set(c.rawSet,'Unnamed set '+(setNames.size+1));
    for(const c of rows) c.setName ||= setNames.get(c.rawSet)||'';
    if(basketGame!==s.id){
      basketGame=s.id;basketLimit=12;basketFind.value='';
      const choices=[['',s.id==='pokemon-sealed'?'All formats':'All sets'],...[...setNames].sort((a,b)=>a[1].localeCompare(b[1]))];
      writeArray(basketSet,choices.map(([value,label])=>{const o=document.createElement('option');o.value=value;o.textContent=label;return o}));
    }
    const terms=normalize(basketFind.value).split(/\s+/).filter(Boolean);
    const filtered=rows.filter(c=>(!basketSet.value||c.rawSet===basketSet.value)&&terms.every(term=>normalize([c.name,c.number,'#'+c.number,c.searchNumber,c.searchNumber?'#'+c.searchNumber:'',c.setName,c.rawSet,c.finish].join(' ')).includes(term)));
    const shown=filtered.slice(0,basketLimit);
    set('index-basket-total',rows.length?'('+rows.length+')':'');
    const named=rows.filter(c=>c.name).length;
    const sealed = s.id === 'pokemon-sealed';
    const unit = sealed ? 'products' : 'cards';
    set('index-basket-caption',rows.length?'A fixed sample of exact '+(sealed?'products':'printings')+' from '+setNames.size+' '+(s.groupLabel||(setNames.size===1?'set':'sets'))+'. '+(named<rows.length?named+' of '+rows.length+' names verified. Unverified names are left blank.':'All names verified.'):'No basket members are available in this snapshot.');
    $('basket-find').placeholder = sealed ? 'Product name' : 'Card name or number';
    set('basket-search-label',sealed?'Find a product':'Find a card');
    set('basket-set-label',sealed?'Format':'Set');
    set('basket-heading',sealed?'Products in this index':'Cards in this index');
    set('index-basket-results',filtered.length?'Showing '+shown.length+' of '+filtered.length+' '+unit:'No '+unit+' match these filters.');
    writeArray($('index-basket'),shown.map(c=>{
      const li=document.createElement('li'),strong=document.createElement('strong'),meta=document.createElement('small');
      strong.textContent=c.name||(c.number?'Card #'+c.number:'Card name unavailable');
      meta.textContent=[c.setName,c.name&&c.number?(c.number.startsWith('#')?c.number:'#'+c.number):'',c.finish].filter(Boolean).join(' · ');
      li.append(strong,meta);return li;
    }));
    basketMore.hidden=shown.length>=filtered.length;
  }
  const refreshBasket=()=>{const selected=series.find(g=>g.id===id);if(selected)renderBasket(selected)};
  basketFind.addEventListener('input',()=>{basketLimit=12;refreshBasket()});
  basketSet.addEventListener('change',()=>{basketLimit=12;refreshBasket()});
  basketMore.addEventListener('click',()=>{basketLimit+=12;refreshBasket();if(basketMore.hidden){$('index-basket-detail').querySelector('summary').focus()}});
  function writeArray(el,nodes){el.replaceChildren(...nodes)}
  if(!series.length){set('market-status','No verified game benchmarks in this snapshot.');return;}
  set('market-status','Dated guide snapshots · '+(data.currency||'USD')+' · Base '+(data.base||100)+(raw.generatedAt?' · Published '+date(raw.generatedAt):''));
  const method=data.methodology;
  set('index-method-text','Each point uses the latest matched guide prices within a published time bucket. The last bucket may be incomplete.');
  for (const [label,key] of [['Calculation','formula'],['Limitations','limitations']]) {
    if(typeof method?.[key]!=='string') continue;
    const dt=document.createElement('dt'),dd=document.createElement('dd');
    dt.textContent=label;dd.textContent=method[key];$('index-method-details').append(dt,dd);
  }

  const buttons=series.map(s=>{
    const b=document.createElement('button');b.type='button';b.className='chip';b.textContent=s.name||s.id;
    b.addEventListener('click',()=>{id=s.id;render()});return b;
  });
  writeArray($('market-games'),buttons);
  periods.forEach(b=>b.addEventListener('click',()=>{period=b.dataset.period;render()}));
  function plot(rows,game,interval) {
    const other=$('index-plot-empty');
    const svg=$('index-chart');
    const line=$('index-line'), area=$('index-area'), base=$('index-baseline'), grid=$('index-grid'), points=$('index-points');
    writeArray($('index-coverage-bands'),[]);$('index-gap-note').hidden=true;
    line.setAttribute('d','');area.setAttribute('d','');base.setAttribute('d','');grid.setAttribute('d','');writeArray(points,[]);writeArray($('index-y'),[]);
    if(rows.length<2){other.hidden=false;svg.setAttribute('aria-label','No comparable observations for this range');return;}
    other.hidden=true;
    const first=rows[0], last=rows.at(-1), baseVal=data.base||100;
    const min=Math.min(...rows.map(x=>x.value)),max=Math.max(...rows.map(x=>x.value)),span=Math.max(max-min,max*0.025);
    const hi=max+span*.10, lo=Math.max(0,min-span*.10);
    const y=n=>225-(n-lo)*210/(hi-lo), x=d=>8+(time(d)-time(first.date))*624/Math.max(86400000,time(last.date)-time(first.date));
    const contiguous=rows.map((v,i)=>(i?'L':'M')+x(v.date).toFixed(2)+' '+y(v.value).toFixed(2)).join(' ');
    line.setAttribute('d',contiguous);
    area.setAttribute('d',contiguous+' L'+x(last.date).toFixed(2)+' 225 L'+x(first.date).toFixed(2)+' 225 Z');
    const omitted=[];
    for(let i=1;i<rows.length;i++){
      const prev=rows[i-1], next=rows[i];
      if(time(next.date)-time(prev.date)<=(interval+2)*86400000) continue;
      omitted.push([prev,next]);
    }
    writeArray($('index-coverage-bands'),omitted.map(([a,b])=>{
      const start=x(a.date),end=x(b.date), node=document.createElementNS(space,'rect');
      node.setAttribute('x',start.toFixed(2));node.setAttribute('width',(end-start).toFixed(2));
      node.setAttribute('y','15');node.setAttribute('height','210');
      node.setAttribute('fill','currentColor');node.setAttribute('opacity','.11');
      return node;
    }));
    $('index-gap-note').hidden=omitted.length===0;
    set('index-gap-note','Shaded spans have no published value. The line connects the last and next observed points.');
    grid.setAttribute('d','M0 15H640 M0 120H640 M0 225H640');
    if(lo<=baseVal&&hi>=baseVal)base.setAttribute('d','M0 '+y(baseVal)+'H640');
    writeArray(points,rows.map(v=>{const node=document.createElementNS(space,'circle');node.setAttribute('cx',x(v.date).toFixed(2));node.setAttribute('cy',y(v.value).toFixed(2));node.setAttribute('r','2');node.setAttribute('fill','currentColor');return node}));
    writeArray($('index-y'),[hi,(hi+lo)/2,lo].map(v=>{const s=document.createElement('span');s.textContent=v.toFixed(1);return s}));
    svg.setAttribute('aria-label',game+' index: '+fmt.format(first.value)+' on '+date(first.date)+', '+fmt.format(last.value)+' on '+date(last.date)+'. '+rows.length+' recorded points.'+(omitted.length?' The continuous line bridges periods with no published value.':''));
  }
  function render() {
    const s=series.find(x=>x.id===id), interval=s.intervalDays||7, bucket=interval===14?'Two weeks from ':'Week of ', obs=s.observations.filter(valid).slice().sort((a,b)=>a.date.localeCompare(b.date)), tail=obs.at(-1);
    buttons.forEach((b,i)=>{const chosen=series[i]===s;b.setAttribute('aria-pressed',String(chosen));b.classList.toggle('is-selected',chosen)});
    periods.forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.period===period)));
    $('index-card').hidden=false;
    set('index-name',s.name||s.id);
    set('index-scope',s.scopeNote||'Fixed sample of ungraded card guides, not a census or a market valuation.');
    set('index-series-source',s.sourceNote||'Rarebox public USD guide archive. These are price guides, not a sales index.');
    set('index-coverage-rule',(interval===14?'Two-week':'Weekly')+' buckets. At least 65% of the basket must have recorded prices in both compared periods. After a missing period, compare with the previous published period.');
    const revision=s.id==='pokemon-sealed'?segments.sealedAppArchive:s.id==='pokemon-japanese'?segments.japaneseArchive:data.archive.revision;
    set('index-source','Source revision '+revision.slice(0,12)+(s.latestObservedDate?' · latest matched quotes '+date(s.latestObservedDate):'')+'.');
    $('index-archive-link').href=s.id==='pokemon-sealed'?'https://github.com/novaoc/rarebox/blob/'+revision+'/public/sealed-history/manifest.json':'https://github.com/novaoc/rarebox-price-history/tree/'+revision;

    set('index-level',tail?fmt.format(tail.value):'—');
    set('index-latest',tail?bucket+date(tail.date)+(s.latestObservedDate?' · newest recorded guide '+date(s.latestObservedDate):''):'Coverage too thin for comparison');
    const endDay=tail && time(s.latestObservedDate||tail.date);
    const shown=period==='all'||!tail?obs:obs.filter(v=>time(v.date)+(interval-1)*86400000>=endDay-Number(period)*86400000);
    const first=shown[0], last=shown.at(-1), move=shown.length>1?(last.value/first.value-1)*100:null;
    set('index-move',move===null?'Not enough recorded points in this range':(move>=0?'+':'−')+fmt.format(Math.abs(move))+'% across shown observations');
    set('index-coverage',[s.basketCount!=null?s.basketCount+' tracked '+(s.id==='pokemon-sealed'?'products':'printings'):null,last?.covered!=null?last.covered+' matched in last shown period':null,shown.length+' recorded points',Array.isArray(s.missingWeeks)&&s.missingWeeks.length?s.missingWeeks.length+' below-coverage periods in full history':null,s.baseDate?'Base 100 on '+date(s.baseDate):null].filter(Boolean).join(' · '));
    set('index-start',date(first?.date));set('index-end',date(last?.date));plot(shown,s.name||s.id,interval);
    const years=[];
    const duration=first&&last?time(last.date)-time(first.date):0;
    if(duration>=365*86400000){
      for(let y=Number(first.date.slice(0,4))+1;y<=Number(last.date.slice(0,4));y++){
        const fraction=(time(y+'-01-01')-time(first.date))/duration;
        if(fraction<=.08||fraction>=.92)continue;
        const label=document.createElement('span');label.textContent=String(y);
        label.style.left=((8+624*fraction)/640*100).toFixed(2)+'%';years.push(label);
      }
    }
    writeArray($('index-year-ticks'),years);$('index-year-ticks').hidden=!years.length;
    writeArray($('index-observations'),shown.slice().reverse().map(o=>{
      const tr=document.createElement('tr');
      for (const v of [date(o.date),fmt.format(o.value),o.covered==null?'—':String(o.covered)+(o.basketCount==null?'':' / '+o.basketCount)]){const td=document.createElement('td');td.textContent=v;tr.append(td)}
      return tr;
    }));
    renderBasket(s);
  }
  render();
}
