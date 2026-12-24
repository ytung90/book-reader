// Keeps the app working offline, and adds the two headers that let the voice use several CPU cores
// (GitHub Pages cannot set headers itself).
const CACHE='book-reader-v1';
const CORE=['./','index.html','app.js','worker.js','jszip.min.js','manifest.webmanifest','icon-192.png','icon-512.png'];
self.addEventListener('install',e=>{self.skipWaiting();e.waitUntil(caches.open(CACHE).then(c=>c.addAll(CORE.map(u=>new Request(u,{cache:'reload'})))))});
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(ks=>Promise.all(ks.filter(k=>k.startsWith('book-reader-')&&k!==CACHE).map(k=>caches.delete(k)))).then(()=>self.clients.claim())));
const headers=r=>{const h=new Headers(r.headers);h.set('Cross-Origin-Opener-Policy','same-origin');h.set('Cross-Origin-Embedder-Policy','credentialless');h.set('Cross-Origin-Resource-Policy','same-origin');return new Response(r.body,{status:r.status,statusText:r.statusText,headers:h})};
self.addEventListener('fetch',e=>{
  const u=new URL(e.request.url);if(e.request.method!=='GET'||u.origin!==location.origin)return;
  const big=/kokoro\.web\.js$|ort-wasm|dictionary\.bin$/.test(u.pathname);
  e.respondWith((async()=>{
    const c=await caches.open(CACHE),old=await c.match(e.request,{ignoreSearch:true});
    const net=async()=>{const r=await fetch(e.request,big?{}:{cache:'no-cache'});if(r.status===200)await c.put(e.request,r.clone());return r};
    if(old&&big)return headers(old);                       // library files never change within a version
    if(old){e.waitUntil(net().catch(()=>{}));return headers(old)}   // app files: open at once, refresh for next time
    return headers(await net());
  })());
});
