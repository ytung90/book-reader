'use strict';
const $=i=>document.getElementById(i), audio=$('audio');
const load=(k,d)=>{try{return JSON.parse(localStorage.getItem(k))??d}catch{return d}};
const save=(k,v)=>{try{localStorage.setItem(k,JSON.stringify(v))}catch{}};
const note=t=>{$('note').firstElementChild.textContent=t||'';$('note').hidden=!t};
$('hide').onclick=()=>note('');

// ================= storage: books and generated audio =================
let conn;
const store=()=>conn??=new Promise((ok,no)=>{const r=indexedDB.open('book-reader',1);
  r.onupgradeneeded=()=>{r.result.createObjectStore('books',{keyPath:'id'});r.result.createObjectStore('audio',{keyPath:'key'}).createIndex('ch','ch')};
  r.onsuccess=()=>ok(r.result);r.onerror=()=>{conn=null;no(r.error)}});
const db=async(name,mode,fn)=>{const d=await store();return new Promise((ok,no)=>{const t=d.transaction(name,mode),q=fn(t.objectStore(name));t.oncomplete=()=>ok(q?.result);t.onerror=t.onabort=()=>no(t.error)})};
// ch looks like "book id|0007"; deletes every clip between two such labels
const wipe=(from,to)=>db('audio','readwrite',s=>{const q=s.index('ch').openCursor(IDBKeyRange.bound(from,to));q.onsuccess=()=>{const c=q.result;if(c){c.delete();c.continue()}}}).catch(()=>{});
const ch=c=>book.id+'|'+String(c).padStart(4,'0');

async function shelf(){
  const ul=$('shelf');ul.replaceChildren();
  let ids=[];try{ids=await db('books','readonly',s=>s.getAllKeys())}catch{}
  const names=load('names',{});
  for(const id of ids){const li=document.createElement('li'),o=document.createElement('button'),x=document.createElement('button');
    o.className='o';o.textContent=names[id]||id;x.textContent='Remove';
    o.onclick=async()=>{try{const b=await db('books','readonly',s=>s.get(id));await openBook(b.data,id)}catch{$('msg').textContent='Could not load that book. Open the file again.'}};
    x.onclick=async()=>{if(x.textContent==='Remove'){x.textContent='Sure?';return}try{await db('books','readwrite',s=>s.delete(id));await wipe(id+'|',id+'|~');for(const k in heard)if(k.startsWith(id+'|'))delete heard[k];save('heard',heard);save('prep:'+id,false);localStorage.removeItem('pack:'+id)}catch{}shelf()};
    li.append(o,x);ul.append(li)}
}

// ================= EPUB parsing =================
let book=null,onPage=-1,cur=0,blocks=[],turn=0;
const all=(n,t)=>[...n.getElementsByTagNameNS('*',t)];
const xml=s=>new DOMParser().parseFromString(s,'application/xml');
const page=s=>{const d=new DOMParser().parseFromString(s,'application/xhtml+xml');return d.getElementsByTagName('parsererror').length?new DOMParser().parseFromString(s,'text/html'):d};
const join=(base,h)=>{try{const u=new URL(h,'http://book/'+base.split('/').map(encodeURIComponent).join('/'));return u.host==='book'?{path:decodeURIComponent(u.pathname.slice(1)),hash:decodeURIComponent(u.hash.slice(1))}:null}catch{return null}};

async function openBook(data,id){
  $('msg').textContent='Opening…';
  try{
    const zip=await JSZip.loadAsync(data).catch(()=>{throw Error('That file is not an EPUB.')});
    const text=async p=>{const f=zip.file(p);return f?f.async('string'):''};
    const root=all(xml(await text('META-INF/container.xml')),'rootfile')[0]?.getAttribute('full-path');
    if(!root)throw Error('That file is not an EPUB.');
    const opf=xml(await text(root)),man={};
    for(const i of all(opf,'item'))man[i.getAttribute('id')]={path:join(root,i.getAttribute('href'))?.path,type:i.getAttribute('media-type')||'',prop:i.getAttribute('properties')||''};
    const spine=all(opf,'itemref').map(r=>man[r.getAttribute('idref')]?.path).filter(p=>p&&zip.file(p));
    if(!spine.length)throw Error('No readable chapters were found in this file.');
    const locked=all(xml(await text('META-INF/encryption.xml')||'<x/>'),'CipherReference').map(e=>e.getAttribute('URI'));
    if(locked.some(u=>spine.includes(decodeURIComponent(u||''))))throw Error('This book is copy-protected (DRM), so only the shop’s own app can open it.');
    const toc=[],add=(base,h,t)=>{const j=h&&join(base,h),c=j?spine.indexOf(j.path):-1;t=(t||'').replace(/\s+/g,' ').trim();if(c>=0&&t)toc.push({c,hash:j.hash,t})};
    const nav=Object.values(man).find(m=>/\bnav\b/.test(m.prop)),ncx=Object.values(man).find(m=>/ncx/.test(m.type));
    if(nav){const d=page(await text(nav.path)),n=all(d,'nav'),m=n.find(e=>(e.getAttribute('epub:type')||'').includes('toc'))||n[0];if(m)for(const a of all(m,'a'))add(nav.path,a.getAttribute('href'),a.textContent)}
    if(!toc.length&&ncx)for(const p of all(xml(await text(ncx.path)),'navPoint'))add(ncx.path,all(p,'content')[0]?.getAttribute('src'),all(p,'text')[0]?.textContent);
    if(!toc.length)spine.forEach((_,c)=>toc.push({c,hash:'',t:'Section '+(c+1)}));
    book={id,zip,spine,toc,nav:nav?.path,title:all(opf,'title')[0]?.textContent.trim()||id,lang:all(opf,'language')[0]?.textContent.trim()||''};
    const pk=load('pack:'+id,null);$('voice').value=pk?.voice||load('voice','af_heart');$('skip').checked=pk?pk.skip:load('skip',true);
    made={};scope=[];bad.clear();note('');await sweep();await stock();
    const names=load('names',{});names[id]=book.title;save('names',names);
    $('home').hidden=true;$('read').hidden=false;$('msg').textContent='';
    if(book.lang&&!/^en/i.test(book.lang))note('This book is marked as “'+book.lang+'”. The Kokoro voice here only speaks English.');
    const p=load('pos:'+id,{c:0,i:0});await show(Math.min(p.c,spine.length-1),p.i);
    if(!load('tip',false)){save('tip',true);note('Double-tap the middle of the page to hide or show the tools. Press and hold a word for its meaning.')}
    if(load('prep:'+id,false))startPrep();else face2();
    return true;
  }catch(e){$('msg').textContent=e.message||'Could not open that file.'}
}

// ================= rebuild chapters from safe tags only =================
const OK=new Set('p div span h1 h2 h3 h4 h5 h6 em strong i b u s small sub sup br hr ul ol li dl dt dd blockquote pre code table thead tbody tfoot tr td th caption figure figcaption section article aside header footer nav cite q ruby rt rp a'.split(' '));
const DROP=new Set('script style link meta title head iframe object embed form input button audio video template noscript'.split(' '));
function clean(node,out,path,jobs,urls){
  for(const n of node.childNodes){
    if(n.nodeType===3||n.nodeType===4){out.append(n.data);continue}
    if(n.nodeType!==1)continue;
    const t=n.localName.toLowerCase();if(DROP.has(t))continue;
    if(t==='img'||t==='image'){const h=n.getAttribute('src')||n.getAttribute('href')||n.getAttribute('xlink:href'),f=h&&book.zip.file(join(path,h)?.path||'');
      if(f){const im=document.createElement('img');im.alt=n.getAttribute('alt')||'';out.append(im);
        jobs.push(()=>f.async('arraybuffer').then(b=>{const u=URL.createObjectURL(new Blob([b],{type:/\.svg$/i.test(f.name)?'image/svg+xml':''}));urls.push(u);im.src=u;return im.decode()}).catch(()=>{}))}
      continue}
    const e=document.createElement(OK.has(t)?t:'span');
    const id=n.getAttribute('id');if(id)e.id='b-'+id;
    const kind=[n.getAttribute('epub:type'),n.getAttribute('role'),n.getAttribute('class')].filter(Boolean).join(' ').toLowerCase();if(kind)e.dataset.k=kind;
    for(const a of['colspan','rowspan','dir','lang'])if(n.hasAttribute(a))e.setAttribute(a,n.getAttribute(a));
    if(t==='a'){const h=n.getAttribute('href'),j=h&&join(path,h),c=j?book.spine.indexOf(j.path):-1;
      if(c>=0){e.href='#';e.dataset.to=j.hash?'note':'';e.onclick=v=>{v.preventDefault();v.stopPropagation();stop();go(c,j.hash)}}
      else if(/^https?:/i.test(h||'')){e.href=h;e.target='_blank';e.rel='noopener'}}
    clean(n,e,path,jobs,urls);out.append(e);
  }
}

// ================= what a narrator would leave out =================
const NOTES=/\b(footnotes?|endnotes?|rearnotes?|bibliography|index|toc|landmarks|page-list|copyright-page|doc-(footnote|endnotes?|bibliography|index|toc))\b/;
const BACK=/^(\d+[.\s]*)?(references?( list| cited)?|bibliography|works cited|literature cited|notes|endnotes|footnotes|index|contents|table of contents|copyright( page)?)$/i;
const UNITS=new Set('mm cm km dm ft yd mi in m s min sec hr kg mg lb mol rad deg cal bar atm ppm ppt pa kpa mpa hz kn kw mw mj kj ml vol var const'.split(' '));
const MONTH=/^(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?$/i, LABEL=/\b(fig|figs|figure|table|section|chapter|eq|equation|appendix|page|part|step)\b/i;
const YEAR='(?:1[5-9]|20)\\d\\d[a-z]?';
const LINK=new Set('and et al the of de la le van von der den di da al. ed eds see also e.g cf in as cited by for example'.split(' '));
function nameYear(seg){ // "Smith et al., 2019, p. 4"
  seg=seg.trim().replace(/,?\s*(?:pp?\.|para\.?|ch\.)\s*[\d–-]+(?:\s*[,–-]\s*\d+)*$/i,'');
  const m=seg.match(new RegExp('^(.*?)[,\\s]*((?:'+YEAR+'|n\\.d\\.|in press|forthcoming)(?:\\s*[,/&–-]\\s*(?:'+YEAR+'|[a-z]))*)$'));
  if(!m)return false;const names=m[1].trim();if(!names)return 'year';if(LABEL.test(names)||/\d/.test(names))return false;
  const w=names.split(/[\s,&]+/).filter(Boolean);if(w.length>14||w.every(x=>MONTH.test(x)))return false;
  return w.some(x=>/^[A-ZÀ-Þ]/.test(x))&&w.every(x=>/^[^a-zß-ÿ]*[A-ZÀ-Þ]/.test(x)||LINK.has(x.toLowerCase().replace(/[.,]+$/,'')));
}
function cuts(s){ // ranges of plain text to leave unspoken
  const r=[],hit=(re,test)=>{for(const m of s.matchAll(re))if(!test||test(m))r.push([m.index,m.index+m[0].length])};
  hit(/\s*\[\s*\d{1,4}[a-z]?(?:\s*[,;–—-]\s*\d{1,4}[a-z]?)*\s*\]/g,m=>!/[=+*/^]\s*$/.test(s.slice(0,m.index))&&!/^\s*[=+*/^]/.test(s.slice(m.index+m[0].length)));
  hit(/\s*[([][^()[\]]{4,400}[)\]]/g,m=>{const seg=m[0].trim().slice(1,-1).split(/;/);let any=false;return seg.every((x,i)=>{const k=nameYear(x);if(k===true)any=true;return k===true||(k==='year'&&i>0)})&&any});
  hit(new RegExp('\\s*\\((?:'+YEAR+')(?:\\s*[,;]\\s*(?:'+YEAR+'|[a-z]))*(?:,?\\s*pp?\\.\\s*[\\d–-]+)?\\)','g'),m=>/(?:[A-ZÀ-Þ][\p{L}'’-]+|et al\.?)(?:['’]s?)?$/u.test(s.slice(0,m.index)));
  hit(/\s*\(?(?:https?:\/\/|www\.|doi:\s*|10\.\d{4,}\/)[^\s<>)]*[^\s<>).,;]\)?/gi);
  return r;
}
const NOTEMARK=/^[\s([]*(?:\d{1,3}(?:\s*[,–-]\s*\d{1,3})*|[*†‡§¶]+|[a-z])[\s)\].,]*$/;
function isNoteMark(e,before){
  const t=e.textContent;if(!t.trim()||!NOTEMARK.test(t))return false;
  const k=e.dataset.k||'',a=e.matches('a')?e:e.querySelector('a'),up=e.closest('sup')||e.querySelector('sup')||/sup/.test(k);
  if(/noteref|footnote|endnote|doc-noteref/.test(k+' '+(a?.dataset.k||'')))return true;
  if(a?.dataset.to==='note'&&(up||/^\s*[[(]/.test(t)||/[[(]\s*$/.test(before)))return true;
  if(!e.matches('sup'))return false;
  if(/[*†‡§¶]/.test(t))return true;if(/^[a-z]$/.test(t.trim()))return false;
  if(/[.,;:!?”"’')\]]$/.test(before))return !/\d[).\]]?$/.test(before);
  const w=(before.match(/\p{L}+$/u)||[''])[0];return w.length>=3&&!UNITS.has(w.toLowerCase());
}
const POWER={2:' squared',3:' cubed'};
// Returns the words to speak for one block, and greys out on the page what is left unspoken.
function narrate(b,skip){
  const nodes=[],w=document.createTreeWalker(b,NodeFilter.SHOW_TEXT);let n,s='';const mute=[],power=[];
  while(n=w.nextNode()){
    const at=s.length;nodes.push({n,at});
    let e=n.parentElement,mark=null;for(let p=e;p&&p!==b;p=p.parentElement)if(p.matches('sup,a')&&isNoteMark(p,s.trimEnd()))mark=p;
    const sup=e.closest('sup');s+=n.data;
    if(skip&&mark)mute.push([at,s.length]);
    else if(sup&&b.contains(sup)&&/^[−–-]?\d+$/.test(n.data.trim())&&/[\p{L}\d)]$/u.test(s.slice(0,at)))power.push([at,s.length,POWER[n.data.trim()]||' to the power of '+n.data.trim().replace(/^[−–-]/,'minus ')]);
  }
  if(skip)mute.push(...cuts(s));
  const off=new Uint8Array(s.length);for(const[x,y]of mute)off.fill(1,x,y);
  if(skip)for(const m of s.matchAll(/[([][\s,;]*[)\]]/g))off.fill(1,m.index,m.index+m[0].length);
  let out='';for(let i=0;i<s.length;i++){const p=power.find(p=>p[0]===i);if(p&&!off[i]){out+=p[2]+' ';i=p[1]-1}else if(!off[i])out+=s[i]}
  for(const{n,at}of nodes){let i=n.data.length; // wrap from the end so offsets stay right
    while(i>0){const v=off[at+i-1];let j=i;while(j>0&&off[at+j-1]===v)j--;if(v&&n.data.slice(j,i).trim()){const t=n.splitText(j);t.splitText(i-j);const c=document.createElement('span');c.className='cut';t.replaceWith(c);c.append(t)}i=j}}
  return tidy(out);
}
const LONG={mm:'millimetres',cm:'centimetres',m:'metres',km:'kilometres'};
const tidy=t=>t.replace(/(\d)\s?(mm|cm|m|km)\s?(squared|cubed|²|³)/g,(_,d,u,p)=>d+(/s|²/.test(p[0])?' square ':' cubic ')+LONG[u]).replace(/\u00ad/g,'').replace(/\be\.\s?g\.,?/gi,'for example,').replace(/\bi\.\s?e\.,?/gi,'that is,').replace(/\bet al\b\.?/g,'and others').replace(/\betc\./g,'et cetera.').replace(/\bcf\.\s/g,'compare ').replace(/\bvs\.?\s/g,'versus ').replace(/\bapprox\.\s/gi,'approximately ')
  .replace(/\bFigs?\.\s?(?=\d)/g,'Figure ').replace(/\bEqs?\.\s?(?=[(\d])/g,'Equation ').replace(/\bNo\.\s?(?=\d)/g,'Number ').replace(/°\s?C\b/g,' degrees Celsius').replace(/(\d)\s?[–-]\s?(?=\d+\s?(%|°|[a-zA-Z]{1,3}\b))/g,'$1 to ')
  .replace(/\s+/g,' ').replace(/[([]\s*[)\]]/g,'').replace(/\s+([,.;:!?])/g,'$1').replace(/([,;])(?=[.;,])/g,'').trim();
// Whole sentences, short enough for the voice model, so it keeps a natural rise and fall.
function phrases(s){
  const out=[];let line='';const MAX=260;
  const put=x=>{if(line&&line.length+x.length>MAX){out.push(line.trim());line=''}line+=x};
  for(const q of s.match(/.+?(?:[.!?…]+["”’')\]]*(?=\s|$)|$)\s*/g)||[s]){
    if(q.length<=MAX)put(q);else for(const c of q.match(/.{1,260}(?:[,;:]\s+|\s—\s*|$)|.{1,260}(?:\s|$)|.{1,260}/g))put(c)}
  if(line.trim())out.push(line.trim());return out.filter(x=>/[\p{L}\d]/u.test(x));
}

// ================= one chapter: page content plus the list of clips to speak =================
const B='p,h1,h2,h3,h4,h5,h6,li,blockquote,pre,td,th,dt,dd,caption,figcaption,div,section,article,aside,nav';
let made={}; // chapters already built, by number
function build(c){return made[c]??=(async()=>{
  const b=book,src=await b.zip.file(b.spine[c]).async('string'),d=page(src),box=document.createElement('div'),jobs=[],urls=[];
  clean(d.body||all(d,'body')[0]||d.documentElement,box,b.spine[c],jobs,urls);
  const list=[...box.querySelectorAll(B)].filter(e=>!e.querySelector(B)&&(e.textContent.trim()||e.querySelector('img')));
  if(!list.length&&box.textContent.trim()){const p=document.createElement('p');p.append(...box.childNodes);box.append(p);list.push(p)}
  const skip=$('skip').checked,units=[];let quiet=0,table=null;
  const title=b.toc.filter(t=>t.c===c),whole=skip&&(b.spine[c]===b.nav||NOTES.test((d.body||all(d,'body')[0])?.getAttribute('epub:type')||'')||(title.length===1&&BACK.test(title[0].t)));
  list.forEach((e,i)=>{
    const h=/^H[1-6]$/.test(e.tagName)?+e.tagName[1]:0,raw=e.textContent.replace(/\s+/g,' ').trim();
    if(skip){
      if(h){if(quiet&&h<=quiet)quiet=0;if(!quiet&&BACK.test(raw))quiet=h}
      let hush=whole||quiet;for(let p=e;p&&p!==box&&!hush;p=p.parentElement)hush=NOTES.test(p.dataset.k||'');
      if(hush){e.classList.add('cut');return}
      const t=e.closest('table,pre');
      if(t&&!e.matches('caption')){if(t!==table){table=t;units.push({i,text:t.matches('pre')?'There is a block of code on the page here.':'There is a table on the page here.',pause:.5})}return}
    }
    const say=phrases(narrate(e,skip));
    say.forEach((text,k)=>units.push({i,text,pause:k<say.length-1?.12:h?.8:.45}));
  });
  units.forEach((u,k)=>{u.c=c;u.k=k});
  return{box,list,units,jobs,urls};
})()}
function forget(keepFrom=-1){for(const c in made)if(+c!==cur&&(+c<keepFrom||keepFrom<0)){made[c].then(m=>m.urls.forEach(u=>URL.revokeObjectURL(u))).catch(()=>{});delete made[c]}}

async function show(c,at=0,hash=''){
  const my=++turn;cur=c;forget(c);
  const m=await build(c);if(my!==turn)return false;
  $('text').lang=book.lang;$('text').replaceChildren(m.box);onPage=c;
  if(m.jobs.length){await Promise.all(m.jobs.splice(0).map(j=>j()));if(my!==turn)return false}
  blocks=m.list;
  const h=hash&&document.getElementById('b-'+hash);
  $('page').scrollTop=0;if(h)h.scrollIntoView();else if(at>0)blocks[at]?.scrollIntoView();
  title();$('prev').disabled=c===0;$('next').disabled=c===book.spine.length-1;$('more').hidden=$('next').disabled;
  keep();return true;
}
const title=()=>$('name').textContent=book.title+' · '+Math.round((cur+1)/book.spine.length*100)+'%';
const go=(c,hash)=>c>=0&&c<book.spine.length?show(c,0,hash):Promise.resolve(false);
const top1=()=>{const y=$('page').getBoundingClientRect().top;return Math.max(0,blocks.findIndex(b=>b.getBoundingClientRect().bottom>y+8))};
const keep=i=>book&&blocks.length&&save('pos:'+book.id,{c:cur,i:i??top1()});
let timer;$('page').onscroll=()=>{clearTimeout(timer);timer=setTimeout(()=>{if(!playing)keep()},250)};

// ================= the Kokoro voice =================
const VOICES=[['af_heart','Heart, American woman (best)'],['af_bella','Bella, American woman'],['af_nicole','Nicole, American woman, soft'],['af_sarah','Sarah, American woman'],['af_aoede','Aoede, American woman'],['af_kore','Kore, American woman'],['am_michael','Michael, American man'],['am_fenrir','Fenrir, American man'],['am_puck','Puck, American man'],['bf_emma','Emma, British woman'],['bf_isabella','Isabella, British woman'],['bm_george','George, British man'],['bm_fable','Fable, British man'],['bm_lewis','Lewis, British man']];
$('voice').append(...VOICES.map(([v,n])=>{const o=document.createElement('option');o.value=v;o.textContent=n;return o}));
let worker,ready,calls={},seq=0,pace=load('pace',null),loading=false;
const ask=(m)=>new Promise((ok,no)=>{const id=++seq;calls[id]={ok,no};worker.postMessage({...m,id})});
function voiceReady(){return ready??=(async()=>{
  const eng=$('engine').value;
  if(eng.startsWith('webgpu')&&!(await navigator.gpu?.requestAdapter().catch(()=>null)))throw Error('This phone’s graphics chip is not supported. In Aa, change the voice engine to Small.');
  loading=true;tell('Getting the voice ready…');
  worker=new Worker('worker.js',{type:'module'});
  const die=e=>{for(const id in calls)calls[id].no(Error(e));calls={};worker?.terminate();worker=ready=null};
  worker.onerror=()=>die('The voice stopped working. It may have run out of memory. Close other apps and try again.');
  worker.onmessage=({data:m})=>{
    if(m.total){tell(m.progress<m.total?'Downloading the voice, first time only: '+Math.round(m.progress/1e6)+' of '+Math.round(m.total/1e6)+' MB':'Starting the voice…');return}
    const c=calls[m.id];if(!c)return;delete calls[m.id];m.error?c.no(Error(m.error)):c.ok(m)};
  await ask({load:eng});loading=false;tell(playing?'Making the voice…':'');
})().catch(e=>{ready=null;loading=false;worker?.terminate();worker=null;calls={};
  throw Error(/fetch|network|load/i.test(e.message)&&!navigator.onLine?'The voice needs internet the first time. Connect and try again.':e.message)})}
const tell=t=>{note(t);if($('set').open)$('hint').textContent=t};
const hash=s=>{let a=5381,b=52711;for(let i=0;i<s.length;i++){const c=s.charCodeAt(i);a=Math.imul(a,33)^c;b=Math.imul(b,31)+c|0}return(a>>>0).toString(36)+(b>>>0).toString(36)};
const flying={};
// The sound for one clip: from the phone's storage, or made now and then stored.
function clip(u){
  const voice=$('voice').value,k=key(u),label=ch(u.c);
  return flying[k]??=(async()=>{
    const old=await db('audio','readonly',s=>s.get(k)).catch(()=>null);if(old)return old.wav;
    await voiceReady();
    const m=await ask({text:u.text,voice,pause:u.pause});
    pace=pace?pace*.8+(m.secs*1000/m.ms)*.2:m.secs*1000/m.ms;save('pace',pace);
    const wav=m.sound;
    await db('audio','readwrite',s=>s.put({key:k,ch:label,wav})).then(()=>have.add(k)).catch(()=>{if(!clip.full){clip.full=true;note('Phone storage is full, so audio is not being saved.')}});
    return wav;
  })().finally(()=>delete flying[k]);
}

// ================= making audio ahead: this chapter and the next one =================
let pumping=false,prep=false,at={c:0,k:0},lock=null,have=new Set(),scope=[];const bad=new Set();
const AHEAD=110000; // most characters made ahead, about two hours, for books stored as one huge chapter
const key=u=>{const v=$('voice').value;if(u.v!==v){u.v=v;u.q=ch(u.c)+'|'+v+'|'+hash(u.text+u.pause)+u.text.length}return u.q};
const stock=async()=>{have=new Set(book?await db('audio','readonly',s=>s.index('ch').getAllKeys(IDBKeyRange.bound(book.id+'|',book.id+'|~'))).catch(()=>[]):[])};
const missing=u=>!have.has(key(u))&&!bad.has(key(u));
// Clips still to come, from here to the end of the next chapter that has something to say.
async function coming(){
  const from=playing?at:{c:cur,k:0},l=[];let room=AHEAD,chapters=0;
  for(let c=from.c;c<book.spine.length&&chapters<2&&room>0;c++){const m=await build(c).catch(()=>({units:[]}));if(!book)return[];
    if(m.units.length)chapters++;for(let k=c===from.c?from.k:0;k<m.units.length&&room>0;k++){l.push(m.units[k]);room-=m.units[k].text.length}}
  return l;
}
async function pump(){
  if(pumping)return;pumping=true;const mine=book;let fails=0;
  try{
    for(;;){
      if(!mine||book!==mine||(!playing&&!prep))break;
      const l=await coming();if(book!==mine)break;scope=l;const next=l.find(missing);face2();
      if(!next){if(prep){endPrep();if(!playing)note('This chapter and the next are ready to play.')}break}
      try{await clip(next);fails=0}catch(e){if(book!==mine)break;if(!ready||++fails>2)throw e;bad.add(key(next));continue}
      if(book===mine&&!have.has(key(next))&&next.v===$('voice').value){endPrep();note('Phone storage is full, so no more audio can be made ahead. Delete some audio in Aa.');break}
    }
  }catch(e){if(book===mine){endPrep();if(!playing)tell(e.message)}}
  pumping=false;face2();if(book&&book!==mine&&(playing||prep))pump();
}
// Keeps the screen on while listening (if switched on in Aa) or while preparing.
async function hold(){
  const want=prep||(playing&&!paused&&$('awake').checked);
  if(!want){lock?.release().catch(()=>{});lock=null;return}
  if(document.visibilityState!=='visible'||(lock&&!lock.released))return;
  try{const l=await navigator.wakeLock?.request('screen');if(lock&&!lock.released)l?.release();else lock=l;if(!(prep||(playing&&!paused&&$('awake').checked)))hold()}catch{}
}
document.addEventListener('visibilitychange',hold);
function startPrep(){prep=true;save('prep:'+book.id,true);bad.clear();hold();face2();pump()}
function endPrep(){prep=false;if(book)save('prep:'+book.id,false);hold();face2()}
const span=s=>s<90?'about a minute':s<5400?'about '+Math.round(s/60)+' minutes':'about '+(s/3600).toFixed(1)+' hours';
function face2(){ // progress bar, in the tools and in Aa
  let done=0,total=0;for(const u of scope){total+=u.text.length;if(!missing(u))done+=u.text.length}
  const pc=total?Math.floor(done/total*100):0,busy=prep||(pumping&&playing);
  const text=!total?'Checking the chapters…':'This chapter and the next: '+pc+'%'+(pace&&done<total?', '+span((total-done)/15/pace)+' left':'');
  document.querySelectorAll('.ptext').forEach(e=>e.textContent=text);document.querySelectorAll('.pbar').forEach(e=>e.value=pc);
  document.querySelector('.job').hidden=!prep;document.querySelector('.jobset').hidden=!busy;$('prep').textContent=prep?'Stop preparing':'Prepare chapters';
}
// Finished chapters are remembered here: a time, or -1 once their audio has been deleted.
let heard=load('heard',{});
const hear=c=>{heard[ch(c)]=Date.now();save('heard',heard);return sweep()};
async function sweep(){
  const days=+$('expire').value;if(days<0)return;
  for(const k in heard)if(heard[k]>0&&Date.now()-heard[k]>=days*864e5){
    if(days===0&&playing&&k===ch(cur))continue;
    await wipe(k,k);heard[k]=-1;for(const x of have)if(x.startsWith(k+'|'))have.delete(x)}
  save('heard',heard);
}

// ================= long tracks =================
// Prepared clips are joined into one continuous sound file, so there is no gap in which Android could pause the app.
const TOC=b=>{const c=b[0]>>3,n=[1,2,2,(b[1]||0)&63][b[0]&3];return n*(c<12?[10,20,40,60][c&3]:c<16?[10,20][c&1]:[2.5,5,10,20][c&3])*48};
const CRC=new Uint32Array(256).map((_,i)=>{let r=i<<24;for(let k=0;k<8;k++)r=r&0x80000000?(r<<1)^0x04c11db7:r<<1;return r>>>0});
function packets(b){const out=[];let part=[];for(let o=0;o+27<=b.length;){const n=b[o+26];let p=o+27+n;for(let i=0;i<n;i++){const z=b[o+27+i];part.push(b.subarray(p,p+z));p+=z;if(z<255){out.push(part.length===1?part[0]:new Uint8Array(part.flatMap(x=>[...x])));part=[]}}o=p}return out}
function joinOpus(files){
  const out=[],starts=[];let no=0,at=0,list=[],segs=0,head=null;
  const page=(flag)=>{const lace=[];for(const p of list){let n=p.length;while(n>=255){lace.push(255);n-=255}lace.push(n)}
    const b=new Uint8Array(27+lace.length+list.reduce((s,p)=>s+p.length,0)),v=new DataView(b.buffer);b.set([79,103,103,83,0,flag]);v.setBigInt64(6,BigInt(Math.round(no<2?0:at)),true);v.setUint32(14,1,true);v.setUint32(18,no++,true);b[26]=lace.length;b.set(lace,27);
    let o=27+lace.length;for(const p of list){b.set(p,o);o+=p.length}let c=0;for(let i=0;i<b.length;i++)c=(c<<8^CRC[c>>>24^b[i]])>>>0;v.setUint32(22,c,true);out.push(b);list=[];segs=0};
  files.forEach((f,i)=>{const p=packets(f);if(!head){head=p[0];list=[p[0]];page(2);list=[p[1]];page(0)}
    starts.push(at/48000);p.slice(2).forEach(q=>{const n=Math.floor(q.length/255)+1;if(segs+n>200)page(0);list.push(q);segs+=n;at+=TOC(q)})});
  page(4);return{blob:new Blob(out,{type:'audio/ogg; codecs=opus'}),starts,secs:at/48000};
}
function joinWav(files){
  const rate=new DataView(files[0].buffer,files[0].byteOffset).getUint32(24,true),starts=[];let n=0;for(const f of files){starts.push(n/2/rate);n+=f.length-44}
  const h=files[0].slice(0,44),v=new DataView(h.buffer);v.setUint32(4,36+n,true);v.setUint32(40,n,true);
  return{blob:new Blob([h,...files.map(f=>f.subarray(44))],{type:'audio/wav'}),starts,secs:n/2/rate};
}
// One track from clip k onward: every clip already made, in a row, up to the end of the chapter.
async function track(m,c,k,first){
  const list=[];let end=k;while(end<m.units.length&&have.has(key(m.units[end])))list.push(key(m.units[end++]));
  let blobs=[];
  if(list.length)try{const d=await store();blobs=await new Promise((ok,no)=>{const t=d.transaction('audio','readonly'),s=t.objectStore('audio'),q=list.map(x=>s.get(x));t.oncomplete=()=>ok(q.map(r=>r.result?.wav));t.onerror=t.onabort=()=>no(t.error)})}catch{}
  const gap=blobs.findIndex(b=>!b);if(gap>=0)blobs.length=gap;if(!blobs.length){if(!first)return null;blobs=[first]}
  let n=1,size=blobs[0].size;while(n<blobs.length&&blobs[n].type===blobs[0].type&&size+blobs[n].size<6e7)size+=blobs[n++].size;blobs.length=n;
  const files=(await Promise.all(blobs.map(b=>b.arrayBuffer()))).map(b=>new Uint8Array(b));
  return{...(/ogg/.test(blobs[0].type)?joinOpus:joinWav)(files),m,c,k,end:k+n};
}
// A near-silent hiss, far too quiet to notice, that keeps the app "playing" while the next part is being made.
const hush=(()=>{const n=8000*60,b=new ArrayBuffer(44+n*2),d=new DataView(b),w=(o,s)=>{for(let i=0;i<4;i++)d.setUint8(o+i,s.charCodeAt(i))};
  w(0,'RIFF');d.setUint32(4,36+n*2,true);w(8,'WAVE');w(12,'fmt ');d.setUint32(16,16,true);d.setUint16(20,1,true);d.setUint16(22,1,true);d.setUint32(24,8000,true);d.setUint32(28,16000,true);d.setUint16(32,2,true);d.setUint16(34,16,true);w(36,'data');d.setUint32(40,n*2,true);
  const o=new Int16Array(b,44);for(let i=0;i<n;i++)o[i]=Math.random()*48-24;return URL.createObjectURL(new Blob([b],{type:'audio/wav'}))})();

// ================= player =================
let run=0,playing=false,paused=false,over=null,unit=null,url=null,sleepAt=0,now=null,soon=null,making=false;
audio.onended=()=>over?.(true);audio.onerror=()=>{if(playing&&now)over?.(false)};
audio.onpause=()=>{if(playing&&!audio.ended&&audio.paused&&!paused){paused=true;face()}};
audio.onplay=()=>{if(playing&&paused&&!audio.paused){paused=false;face()}};
function face(){$('play').textContent=playing&&!paused?'Pause':'Listen';if('mediaSession'in navigator)navigator.mediaSession.playbackState=playing?(paused?'paused':'playing'):'none';hold()}
function drop(t){if(t?.url)URL.revokeObjectURL(t.url)}
function stop(){run++;playing=paused=false;audio.pause();audio.loop=false;over?.(false);over=null;unit=null;drop(now);drop(soon);now=soon=null;making=false;document.querySelector('#text .on')?.classList.remove('on');face();face2()}
function pause(){paused=true;audio.pause();face()}
function resume(){if(!playing)return;paused=false;audio.play().catch(()=>{});face()}
function light(u){if(onPage!==u.c)return;const b=blocks[u.i];if(!b)return;const o=document.querySelector('#text .on');if(o===b)return;o?.classList.remove('on');b.classList.add('on');
  const r=b.getBoundingClientRect(),p=$('page').getBoundingClientRect();if(r.top<p.top||r.bottom>p.top+p.height*.8)$('page').scrollTo({top:$('page').scrollTop+r.top-p.top-24,behavior:document.hidden||matchMedia('(prefers-reduced-motion:reduce)').matches?'auto':'smooth'})}
function start(src,loop){
  audio.loop=loop;audio.src=src;audio.defaultPlaybackRate=audio.playbackRate=loop?1:+$('rate').value;audio.preservesPitch=true;const me=run;
  if(!paused)audio.play().catch(e=>{if(e.name==='NotAllowedError'&&me===run&&playing){paused=true;face();note('Ready. Tap Listen to start.')}});
}
function reach(u){if(unit===u)return;unit=u;at={c:u.c,k:u.k};if(heard[ch(u.c)]){heard[ch(u.c)]=Date.now();save('heard',heard)}light(u);if(onPage===u.c)keep(u.i);pump()}
audio.ontimeupdate=()=>{
  if(!playing)return;
  if(sleepAt&&Date.now()>sleepAt){sleepAt=0;$('sleep').value='0';stop();note('Sleep timer finished.');return}
  if(!now)return;const t=audio.currentTime;let j=now.starts.length-1;while(j>0&&now.starts[j]>t+.02)j--;reach(now.m.units[now.k+j]);
  if(!soon&&!making&&now.secs-t<25*audio.playbackRate)follow(now);
};
const after=async c=>{for(c++;c<book.spine.length;c++){const m=await build(c);if(!book)return null;if(m.units.length)return{m,c}}return null};
// Gets the following track ready before the present one ends.
async function follow(t){
  making=true;const me=run;
  try{let m=t.m,c=t.c,k=t.end;if(k>=m.units.length){const a=await after(c);if(!a||me!==run)return;({m,c}=a);k=0}
    const x=await track(m,c,k);if(me!==run)return;if(x&&now===t){x.url=URL.createObjectURL(x.blob);soon=x}}catch{}
  finally{if(me===run)making=false}
}
async function playFrom(i){
  stop();const me=++run;playing=true;face();start(hush,true); // starts inside the tap, so the phone allows sound
  try{
    let c=cur,m=await build(c);if(me!==run)return;
    let k=m.units.findIndex(u=>u.i>=i),miss=0;if(k<0)k=m.units.length;
    for(;;){
      if(k>=m.units.length){ // next chapter; ones with nothing to say are passed over
        const old=c,a=await after(c);if(me!==run)return;
        if(!a){stop();hear(old);note('End of the book.');return}
        ({m,c}=a);k=0;at={c,k};hear(old);
        show(c).then(ok=>{if(ok&&me===run&&unit){light(unit);keep(unit.i)}}); // the page catches up; the sound does not wait for it
        meta();
      }
      let t=soon&&soon.c===c&&soon.k===k?soon:null;if(!t)drop(soon);soon=null;
      if(!t){
        const u=m.units[k];if(audio.src!==hush){now=null;start(hush,true)}reach(u);
        const slow=setTimeout(()=>{if(!loading&&me===run)note('Making the voice…')},700);
        let first;const get=clip(u);pump();
        try{first=await get;miss=0}catch(e){if(me!==run)return;if(!ready||++miss>2)throw e;bad.add(key(u));k++;continue}finally{clearTimeout(slow)}
        if(me!==run)return;if($('note').firstElementChild.textContent==='Making the voice…')note('');
        t=await track(m,c,k,first);if(me!==run)return;t.url=URL.createObjectURL(t.blob);
      }
      const old=now;now=t;const done=new Promise(r=>over=r);start(t.url,false);drop(old);meta();reach(m.units[k]);
      const ok=await done;if(me!==run)return;if(!ok)throw Error('This passage could not be played.');
      k=t.end;
    }
  }catch(e){if(me===run){stop();note(e.message)}}
}
function step(d){if(!unit||!playing)return $('page').scrollBy({top:d*$('page').clientHeight*.8});
  const i=unit.i;build(cur).then(m=>{const l=[...new Set(m.units.map(u=>u.i))],j=l.indexOf(i)+d;if(l[j]!==undefined)playFrom(l[j]);else if(d>0)playFrom(1e9);else playFrom(0)})}
let shown='';
function meta(){if(!('mediaSession'in navigator))return;const t=[...book.toc].reverse().find(t=>t.c<=cur)?.t||'';if(shown!==book.id+cur){shown=book.id+cur;navigator.mediaSession.metadata=new MediaMetadata({title:t||book.title,artist:book.title,artwork:[{src:'icon-512.png',sizes:'512x512',type:'image/png'}]})}}
if('mediaSession'in navigator)for(const[a,f]of[['play',()=>resume()],['pause',()=>pause()],['previoustrack',()=>step(-1)],['nexttrack',()=>step(1)],['stop',()=>stop()]])try{navigator.mediaSession.setActionHandler(a,f)}catch{}

// ================= controls =================
$('file').onchange=async e=>{const f=e.target.files[0];e.target.value='';if(!f)return;
  if(await(f.slice(0,8).text())==='BRPACK1\n')return unpack(f);
  const data=await f.arrayBuffer(),id=(f.name+' '+f.size).replace(/\|/g,'_');
  if(await openBook(data,id)){try{await db('books','readwrite',s=>s.put({id,data}))}catch{note('No room to save this book on the phone. You can still read it now.')}navigator.storage?.persist?.().catch(()=>{})}};
// A book made by the PC app: the EPUB and all its audio in one file.
async function unpack(f){
  const say=t=>$('msg').textContent=t;
  try{
    say('Reading the file…');const n=new DataView(await f.slice(8,12).arrayBuffer()).getUint32(0,true),h=JSON.parse(await f.slice(12,12+n).text()),base=12+n;
    const last=h.clips.at(-1),end=base+Math.max(h.epub[0]+h.epub[1],last?last[2]+last[3]:0);if(f.size<end)throw Error('This file is incomplete. Copy it to the phone again.');
    const room=await navigator.storage?.estimate?.().catch(()=>null);if(room&&room.quota-room.usage<f.size*1.1)throw Error('Not enough free space on this phone for this book.');
    navigator.storage?.persist?.().catch(()=>{});
    const data=await f.slice(base+h.epub[0],base+h.epub[0]+h.epub[1]).arrayBuffer();
    for(let i=0;i<h.clips.length;i+=200){const part=h.clips.slice(i,i+200),a=part[0][2],z=part.at(-1),b=await f.slice(base+a,base+z[2]+z[3]).arrayBuffer();
      await db('audio','readwrite',s=>{for(const[k,c,o,l]of part)s.put({key:h.id+'|'+k,ch:h.id+'|'+String(c).padStart(4,'0'),wav:new Blob([b.slice(o-a,o-a+l)],{type:'audio/ogg; codecs=opus'})})});
      say('Copying the audio: '+Math.round(Math.min(h.clips.length,i+200)/h.clips.length*100)+'%')}
    await db('books','readwrite',s=>s.put({id:h.id,data}));
    for(const k in heard)if(k.startsWith(h.id+'|'))delete heard[k];save('heard',heard);save('pack:'+h.id,{voice:h.voice,skip:h.skip});
    if(await openBook(data,h.id))note('Ready. All the audio is on this phone, so it plays offline.');
  }catch(e){say(e?.name==='QuotaExceededError'?'Not enough free space on this phone for this book.':e?.message||'Could not read that file.');shelf()}
}
$('back').onclick=()=>{if(!playing)keep();prep=false;stop();turn++;$('dict').hidden=true;book=null;$('read').hidden=true;$('home').hidden=false;shelf()};
$('prev').onclick=()=>jump(cur-1);$('next').onclick=$('more').onclick=()=>jump(cur+1);
async function jump(c,h){const was=playing&&!paused;stop();if(await go(c,h)&&was)playFrom(h?top1():0)}
$('rew').onclick=()=>step(-1);$('fwd').onclick=()=>step(1);
$('play').onclick=()=>{if(!playing){note('');playFrom(top1())}else if(paused){note('');resume()}else pause()};
// One tap: while listening, read from that paragraph. Two taps in the middle: hide or show the tools.
let tap=0,wait;
function tools(on){const p=$('page'),y=p.getBoundingClientRect().top;$('tools').hidden=!on;p.scrollTop+=p.getBoundingClientRect().top-y;save('tools',on)}
$('page').onclick=e=>{
  if(e.target.closest('a,button'))return;
  const r=$('page').getBoundingClientRect(),x=(e.clientX-r.left)/r.width,y=(e.clientY-r.top)/r.height,now=e.timeStamp;
  if(now-tap<350&&x>.2&&x<.8&&y>.15&&y<.85){tap=0;clearTimeout(wait);getSelection().removeAllRanges();$('dict').hidden=true;tools($('tools').hidden);return}
  tap=now;clearTimeout(wait);if(String(getSelection()))return;
  if(!$('dict').hidden){$('dict').hidden=true;return}
  const i=blocks.indexOf(e.target.closest(B));if(playing&&i>=0)wait=setTimeout(()=>{if(playing)playFrom(i)},360)};
$('tools').hidden=!load('tools',true);

// ================= dictionary (WordNet, works offline) =================
let words;
const wordList=()=>words??=fetch('dictionary.bin').then(r=>{if(!r.ok)throw 0;return new Response(r.body.pipeThrough(new DecompressionStream('gzip'))).text()}).catch(e=>{words=null;throw e});
function find(list,w){
  const get=x=>{const i=list.indexOf('\n'+x+'\t');if(i<0)return null;const l=list.slice(i+1,list.indexOf('\n',i+1)).split('\t');return l[1][0]==='='?get(l[1].slice(1)):{word:l[0],defs:l.slice(1).map(d=>d.split('|'))}};
  const tries=[w];for(const[a,b]of[[/['’]s?$/,''],[/ies$/,'y'],[/ied$/,'y'],[/ves$/,'f'],[/es$/,''],[/s$/,''],[/(.)\1(ed|ing|er|est)$/,'$1'],[/ed$/,'e'],[/ed$/,''],[/ing$/,'e'],[/ing$/,''],[/iest$/,'y'],[/ier$/,'y'],[/est$/,''],[/er$/,''],[/ly$/,'']])if(a.test(w))tries.push(w.replace(a,b));
  for(const t of tries){const r=t.length>1||t===w?get(t):null;if(r)return r}return null;
}
let pick;
document.addEventListener('selectionchange',()=>{clearTimeout(pick);pick=setTimeout(async()=>{
  const s=getSelection(),raw=String(s).replace(/\u00ad/g,'').trim().replace(/^[^\p{L}]+|[^\p{L}]+$/gu,'');
  if(!raw||raw.length>40||!/^[\p{L}'’-]+$/u.test(raw)||!$('text').contains(s.anchorNode))return;
  const box=$('dict'),ol=box.querySelector('ol'),line=t=>{const l=document.createElement('p');l.textContent=t;ol.replaceChildren(l)};
  box.querySelector('b').textContent=raw;box.querySelector('a').href='https://www.google.com/search?q='+encodeURIComponent('define '+raw);line('Looking it up…');box.hidden=false;
  try{const list=await wordList(),r=find(list,raw.toLowerCase().replace(/’/g,"'"));if(box.querySelector('b').textContent!==raw)return;
    if(!r)return line('Not in the offline dictionary.');
    if(r.word!==raw.toLowerCase())box.querySelector('b').textContent=raw+' → '+r.word;
    ol.replaceChildren(...r.defs.map(([p,d])=>{const l=document.createElement('li'),i=document.createElement('i');i.textContent=p+' ';l.append(i,d);return l}));box.scrollTop=0}
  catch{line('The dictionary needs internet the first time. Connect and try again.')}
},300)});
$('shut').onclick=()=>{$('dict').hidden=true;getSelection().removeAllRanges()};
$('list').onclick=()=>{const now=book.toc.reduce((a,t,k)=>t.c<=cur?k:a,-1);
  $('toc').replaceChildren(...book.toc.map((t,k)=>{const b=document.createElement('button');b.textContent=t.t;if(k===now)b.className='now';b.onclick=()=>{$('toc').close();jump(t.c,t.hash)};return b}));
  $('toc').showModal();$('toc').querySelector('.now')?.scrollIntoView({block:'center'})};
$('opts').onclick=()=>{$('hint').textContent=pace?'Your phone makes speech at '+pace.toFixed(1)+'× listening speed.'+(pace<1.2?' That is tight, so tap Prepare chapters before you listen, or try the Faster engine.':''):'The first time you listen, the voice is downloaded. Use Wi-Fi.';face2();$('dict').hidden=true;$('set').showModal()};
$('done').onclick=()=>$('set').close();
for(const i of['toc','set'])$(i).onclick=e=>{if(e.target===$(i))$(i).close()};
$('prep').onclick=()=>prep?endPrep():startPrep();$('halt').onclick=()=>endPrep();
$('try').onclick=async()=>{stop();const me=run;$('hint').textContent='Making a sample…';
  try{const m=await build(cur),u=m.units.find(u=>u.text.length>30)||m.units[0]||{c:cur,text:'This is how I sound when I read your book.',pause:.1},w=await clip(u);if(me!==run)return;
    if(url)URL.revokeObjectURL(url);url=URL.createObjectURL(w);audio.loop=false;audio.src=url;audio.playbackRate=+$('rate').value;await audio.play();$('hint').textContent=''}
  catch(e){$('hint').textContent=e.message}};
let size=load('size',19);const setSize=d=>{const a=blocks[top1()];size=Math.min(34,Math.max(14,size+d));$('text').style.fontSize=size+'px';save('size',size);if(d)a?.scrollIntoView()};
$('less').onclick=()=>setSize(-2);$('plus').onclick=()=>setSize(2);setSize(0);
$('voice').value=load('voice','af_heart');$('rate').value=load('rate','0.9');$('colour').value=load('colour','');$('engine').value=load('engine','wasm:q8');$('skip').checked=load('skip',true);$('expire').value=load('expire','7');$('just').checked=load('just',true);$('side').value=load('side','20px');
const paint=()=>{$('read').dataset.c=$('colour').value;save('colour',$('colour').value)};$('colour').onchange=paint;paint();
$('rate').onchange=()=>{save('rate',$('rate').value);audio.defaultPlaybackRate=audio.playbackRate=+$('rate').value};
const again=()=>{const i=unit?.i,was=playing&&!paused;bad.clear();stop();face2();if(was)playFrom(i??top1());else if(prep)pump()};
$('voice').onchange=()=>{const pk=book&&load('pack:'+book.id,null);if(pk&&pk.voice!==$('voice').value)$('hint').textContent='This book’s audio was made on your PC with another voice. This voice has to be made on the phone, which is slow.';save('voice',$('voice').value);again()};
$('engine').onchange=()=>{save('engine',$('engine').value);stop();endPrep();for(const id in calls)calls[id].no(Error('Voice engine changed.'));calls={};worker?.terminate();worker=ready=null;pace=null;save('pace',null)};
$('awake').checked=load('awake',true);$('awake').onchange=()=>{save('awake',$('awake').checked);hold()};
$('expire').onchange=()=>{save('expire',$('expire').value);sweep()};
const lay=()=>{const a=blocks[top1()],y=$('page').scrollTop;$('text').classList.toggle('just',$('just').checked);$('text').style.setProperty('--side',$('side').value);save('just',$('just').checked);save('side',$('side').value);if(y>0)a?.scrollIntoView()};
$('just').onchange=$('side').onchange=lay;lay();
$('wipe').onclick=async()=>{const b=$('wipe');if(b.textContent!=='Sure? Tap again'){const t=b.textContent;b.textContent='Sure? Tap again';setTimeout(()=>b.textContent=t,4000);return}stop();endPrep();await wipe(book.id+'|',book.id+'|~');await stock();$('hint').textContent='The audio for this book is deleted. The book itself is kept.'};
$('skip').onchange=async()=>{save('skip',$('skip').checked);const i=unit?.i??top1(),was=playing&&!paused;stop();made={};scope=[];await show(cur,i);if(was)playFrom(i);else if(prep)pump()};
$('sleep').onchange=()=>{const m=+$('sleep').value;sleepAt=m?Date.now()+m*6e4:0};
shelf();

sweep();setInterval(sweep,36e5);

// ================= install and offline =================
let ask2install;addEventListener('beforeinstallprompt',e=>{e.preventDefault();ask2install=e;$('install').hidden=false});
$('install').onclick=()=>{ask2install?.prompt();$('install').hidden=true};
if('serviceWorker'in navigator)navigator.serviceWorker.register('sw.js').then(r=>{let had=!!navigator.serviceWorker.controller;navigator.serviceWorker.addEventListener('controllerchange',()=>{if(had&&!book)location.reload();had=true})}).then(()=>navigator.serviceWorker.ready).then(()=>{
  // one reload after the first visit switches on multi-core voice generation
  if(!crossOriginIsolated&&!sessionStorage.getItem('iso')&&!book){sessionStorage.setItem('iso','1');location.reload()}
}).catch(()=>{});
