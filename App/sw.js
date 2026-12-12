const cacheName='ltn-app-1', files=['./','./index.html','./manifest.webmanifest','./hero.webp','./icon-192.png','./icon-512.png'];
self.addEventListener('install',e=>e.waitUntil(caches.open(cacheName).then(c=>c.addAll(files))));
self.addEventListener('fetch',e=>{
 if(e.request.method!=='GET'||!files.some(f=>new URL(f,self.registration.scope).href===e.request.url.split("#")[0]))return;
 e.respondWith((async()=>{const c=await caches.open(cacheName);
 try{const r=await fetch(e.request);if(r.ok&&!r.redirected)await c.put(e.request,r.clone());return r}
 catch{return await c.match(e.request.url.split("#")[0])||Response.error()}})())
});
self.addEventListener('activate',e=>e.waitUntil(self.clients.claim()));
