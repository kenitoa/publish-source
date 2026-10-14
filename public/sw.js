/* Cache only this game's own assets; saved company state belongs to IndexedDB. */
const CACHE_PREFIX='company-idle-runtime-';
const versionCache=CACHE_PREFIX+'__COMPANY_IDLE_CACHE_VERSION__';
self.addEventListener('install',event=>{
  event.waitUntil((async()=>{
    const response=await fetch(new URL('offline-manifest.json',self.registration.scope),{cache:'no-store'});
    if(!response.ok)throw new Error('Offline manifest unavailable');
    const manifest=await response.clone().json();
    const cacheName=CACHE_PREFIX+manifest.version;
    if(cacheName!==versionCache)throw new Error('Offline shell and manifest versions differ');
    const cache=await caches.open(cacheName);
    // Small batches expose truthful progress and avoid one very large request burst.
    for(let start=0;start<manifest.files.length;start+=6){
      await cache.addAll(manifest.files.slice(start,start+6).map(file=>new URL(file,self.registration.scope).href));
      const clients=await self.clients.matchAll({type:'window',includeUncontrolled:true});
      clients.forEach(client=>client.postMessage({type:'COMPANY_OFFLINE_PROGRESS',version:manifest.version,cached:Math.min(start+6,manifest.files.length),total:manifest.files.length}));
    }
    await cache.put(new URL('offline-manifest.json',self.registration.scope),response);
    // Existing sessions keep their worker until reopened, preserving a version.
  })());
});
self.addEventListener('activate',event=>{
  event.waitUntil((async()=>{
    const keys=await caches.keys();
    // An older open tab may still request its hashed chunks. Keep its cache.
    const clients=await self.clients.matchAll({type:'window',includeUncontrolled:true});
    if(clients.length<=1){
      const old=keys.filter(key=>key.startsWith(CACHE_PREFIX)&&key!==versionCache);
      await Promise.all(old.slice(0,Math.max(0,old.length-1)).map(key=>caches.delete(key)));
    }
    await self.clients.claim();
  })());
});
self.addEventListener('fetch',event=>{
  const url=new URL(event.request.url);
  if(event.request.method!=='GET'||url.origin!==self.location.origin)return;
  event.respondWith((async()=>{
    const cache=await caches.open(versionCache);
    if(event.request.mode==='navigate'){
      // A running installed version remains a coherent shell until the player updates.
      const installed=await cache.match(new URL('index.html',self.registration.scope),{ignoreVary:true});
      if(installed)return installed;
      try{return await fetch(event.request);}catch{return Response.error();}
    }
    const active=await cache.match(event.request,{ignoreVary:true});if(active)return active;
    // Another still-open version can request its content-hashed JS/CSS after
    // activation. Only this game's exact cached URL is considered as fallback.
    if(/\/assets\/[^/]+-[a-zA-Z0-9_-]+\.(js|css)$/.test(url.pathname)){
      const keys=await caches.keys();for(const key of keys.filter(key=>key.startsWith(CACHE_PREFIX)&&key!==versionCache)){const previous=await(await caches.open(key)).match(event.request,{ignoreVary:true});if(previous)return previous;}
    }
    return fetch(event.request);
  })());
});
self.addEventListener('message',event=>{
  if(event.data?.type!=='COMPANY_ACTIVATE_UPDATE')return;
  // Only invoked after an explicit save-and-update action in the application.
  event.ports[0]?.postMessage({type:'UPDATE_ACCEPTED'});
  event.waitUntil(self.skipWaiting());
});
