
'use strict';
const $=id=>document.getElementById(id);
const CAPACITY=850;
const gameName={pkm:'Pokémon',op:'One Piece',rift:'Riftbound',mtg:'Magic',ygo:'Yu-Gi-Oh!',lor:'Lorcana'};
const langName={en:'EN',ja:'JP',fr:'FR',zh:'ZH',ko:'KO',de:'DE',es:'ES',it:'IT'};
const stock=[
  ['op','OP-13','OP13-118','ja','manga','Monkey D. Luffy','Manga Rare',119000],
  ['op','OP-13','OP13-118','ja','red-manga','Monkey D. Luffy','Red Manga Rare',339000],
  ['pkm','ME02','125/094','ja','sir','Mega Charizard X ex','Special Illustration Rare',42500],
  ['rift','OGN','076/298','en','signature','Ahri, Nine-Tailed Fox','Signature',280000],
  ['mtg','FIN','0564','en','borderless-foil','Cloud, Midgar Mercenary','Borderless Foil',15200],
  ['op','OP-05','OP05-119','ja','manga','Monkey D. Luffy','Manga Rare',290000]
];
const wish=[
 ['op','OP-13','OP13-118','ja','manga','Monkey D. Luffy','Manga Rare'],
 ['pkm','ME02','125/094','en','sir','Mega Charizard X ex','Special Illustration Rare'],
 ['rift','OGN','076/298','en','signature','Ahri, Nine-Tailed Fox','Signature'],
 ['mtg','FIN','0564','en','surge-foil','Cloud, Midgar Mercenary','Surge Foil']
];
const names=new Map([...stock,...wish].map(r=>[r.slice(0,5).join('|'),[r[5],r[6]]]));
const stockOnly=r=>r.slice(0,5).concat(r[7]);
const itemName=r=>names.get(r.slice(0,5).join('|')) || [r[2],r[4].replace(/-/g,' ')];
function el(tag,text,cls){const node=document.createElement(tag);if(text)node.textContent=text;if(cls)node.className=cls;return node;}
function card(r){
  const [name,print]=itemName(r);
  const wrap=el('div');wrap.append(el('span',name+' · '+print,'card-name'));
  wrap.append(el('span',gameName[r[0]]+' / '+r[1]+' / '+r[2]+' / '+langName[r[3]],'card-meta'));return wrap;
}
function money(amount,currency){
  const minor=currency==='JPY'?1:100;
  return new Intl.NumberFormat('en-US',{style:'currency',currency,maximumFractionDigits:amount%minor===0?0:2}).format(amount/minor);
}
stock.forEach((r,i)=>{
 const li=el('li'),label=el('label'),check=el('input');check.type='checkbox';check.value=String(i);check.checked=i<5;
 check.addEventListener('change',()=>{
    $('vendor-status').textContent='Stock selection changed. Generate a new QR to share the update.';
    $('qrcard').hidden=true;
    $('public').value='';
    activeManifest='';$('copy').disabled=true;$('scan').disabled=true;
 });
 label.append(check,card(r),el('span',money(r[7],'USD'),'amount'));li.append(label);$('roster').append(li);
});
wish.forEach(r=>{const li=el('li');li.append(card(r));$('want').append(li);});
let activeManifest='';
function asciiJson(value){
 return JSON.stringify(value).replace(/[\x7f-\uffff]/g,c=>'\\u'+c.charCodeAt(0).toString(16).padStart(4,'0'));
}
function makeQR(raw){
 const q=new RareboxQRCode(-1,0); // error correction M
 q.addData(raw);q.make();
 const n=q.getModuleCount(),scale=Math.max(4,Math.floor(490/(n+8))),c=$('qr');c.width=c.height=(n+8)*scale;
 const ctx=c.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,c.width,c.height);ctx.fillStyle='#111';
 for(let y=0;y<n;y++)for(let x=0;x<n;x++)if(q.isDark(y,x))ctx.fillRect((x+4)*scale,(y+4)*scale,scale,scale);
}
function generate(){
 const items=Array.from($('roster').querySelectorAll('input:checked'),input=>stockOnly(stock[Number(input.value)]));
 activeManifest='';
 if(items.length===0){$('vendor-status').textContent='Choose at least one public card.';}
 else {
   const raw=asciiJson({schema:'rarebox.stock/v1',vendor:'North Star Cards',booth:'B12',currency:'USD',items});
   try{if(raw.length>CAPACITY)throw Error();makeQR(raw);activeManifest=raw;
    $('vendor-status').textContent=items.length+' public '+(items.length===1?'printing':'printings')+' · '+raw.length+' bytes';
   }catch(e){$('vendor-status').textContent='This stock list is too large for one QR. Shorten the list.';}
 }
 $('qrcard').hidden=!activeManifest;$('public').value=activeManifest;
 $('scan').disabled=$('copy').disabled=!activeManifest;
}
function validate(raw){
 if(typeof raw!=='string'||raw.length>3000)throw Error('This manifest is larger than the demo accepts.');
 let d;
 try{d=JSON.parse(raw);}catch{throw Error('Paste a stock JSON manifest, not a URL or other text.');}
 const word=(x,re)=>typeof x==='string'&&re.test(x);
 if(!d||d.schema!=='rarebox.stock/v1'||!Array.isArray(d.items)||d.items.length<1||d.items.length>12
   ||!word(d.vendor,/^[^\x00-\x1f\x7f]{1,45}$/)||!word(d.booth,/^[a-z0-9][a-z0-9 -]{0,14}$/i)||!['USD','EUR','JPY'].includes(d.currency))
    throw Error('This isn’t a supported Rarebox stock manifest.');
 const seen=new Set();
 for(const row of d.items){
   if(!Array.isArray(row)||row.length!==6||!Object.hasOwn(gameName,row[0])||
      !word(row[1],/^[A-Z0-9-]{1,20}$/)||!word(row[2],/^[A-Z0-9/-]{1,24}$/)||
      !Object.hasOwn(langName,row[3])||!word(row[4],/^[a-z0-9-]{1,30}$/)||
      !Number.isInteger(row[5])||row[5]<0||row[5]>100000000)
        throw Error('A stock row is missing valid printing details or a valid asking price.');
   const key=row.slice(0,5).join('|');
   if(seen.has(key))throw Error('This stock list contains a duplicate printing.');
   seen.add(key);
 }
 return d;
}
function collect(raw){
 const results=$('results');$('error').hidden=true;results.replaceChildren();
 try{
  const d=validate(raw);let exact=0,near=0;const rows=[];
  for(const r of d.items){
    const sameCode=wish.filter(w=>w[0]===r[0]&&w[2]===r[2]);if(!sameCode.length)continue;
    const diffs=w=>[w[1]!==r[1]?'release set':null,w[3]!==r[3]?'language':null,w[4]!==r[4]?'printing':null].filter(Boolean);
    const closest=sameCode.map(diffs).sort((a,b)=>a.length-b.length)[0];
    if(closest.length)near++;else exact++;
    rows.push({r,closest});
  }
  results.append(el('h3',d.vendor+' · Booth '+d.booth));
  const counts=el('div','','counter');counts.append(el('span',exact+' exact','pill exact'),el('span',near+' near','pill near'),el('span',d.items.length+' shared','tag'));results.append(counts);
  if(!rows.length)results.append(el('p','None of these cards match your sample wantlist.','note'));
  for(const {r,closest} of rows.sort((a,b)=>a.closest.length-b.closest.length)){
    const art=el('article'),head=el('header');head.append(card(r),el('span',money(r[5],d.currency),'amount'));art.append(head);
    const meta=el('div');meta.append(el('span',closest.length?'Near match':'Exact match','pill '+(closest.length?'near':'exact')));art.append(meta);
    if(closest.length)art.append(el('p','Different '+closest.join(', ')+' from your wantlist.','reason'));results.append(art);
  }
 }catch(e){$('error').textContent=e.message;$('error').hidden=false;results.append(el('p','No stock imported.','note'));}
}
$('generate').addEventListener('click',generate);
$('scan').addEventListener('click',()=>collect(activeManifest));
$('paste-toggle').addEventListener('click',()=>{
 $('paste').hidden=!$('paste').hidden;
 $('paste-toggle').setAttribute('aria-expanded',String(!$('paste').hidden));
 if(!$('paste').hidden)$('incoming').focus();
});
$('paste').addEventListener('submit',e=>{e.preventDefault();collect($('incoming').value.trim());});
$('copy').addEventListener('click',async()=>{
 try{await navigator.clipboard.writeText(activeManifest);$('vendor-status').textContent='Copied public stock JSON only.';}
 catch{const pub=$('public');pub.closest('details').open=true;pub.focus();pub.select();$('vendor-status').textContent='Select and copy the public stock JSON.';}
});
generate();
