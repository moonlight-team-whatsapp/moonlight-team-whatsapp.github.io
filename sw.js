// Recibe los avisos push con la página cerrada y los muestra en la barra de notificaciones.
self.addEventListener('install', e => e.waitUntil(warmMusic().finally(() => self.skipWaiting())));
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('push', (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch (er) {}
  e.waitUntil(self.registration.showNotification(d.titulo || '🌙 Nuevo anónimo', {
    body: d.cuerpo || '', icon: 'favicon.png', badge: 'favicon.png',
    tag: 'anonimo', renotify: true, vibrate: [120, 60, 120], data: { url: d.url || './anonimos.html' }
  }));
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const url = (e.notification.data && e.notification.data.url) || './anonimos.html';
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
    for (const c of list) if ('focus' in c) return c.focus();
    return self.clients.openWindow(url);
  }));
});

// Música: conserva la caché de descargas entre versiones (sin conexión) y responde a Range para poder avanzar/retroceder.
const MC = 'musica-v1';
async function rango(req, res){
  const r = req.headers.get('range'); if (!r || !res) return res;
  const b = await res.clone().blob(), m = /bytes=(\d*)-(\d*)/.exec(r); if (!m) return res;
  const i = m[1] ? +m[1] : 0, f = m[2] ? Math.min(+m[2], b.size - 1) : b.size - 1;
  return new Response(b.slice(i, f + 1), { status: 206, headers: { 'Content-Type': b.type || 'audio/mpeg', 'Content-Range': `bytes ${i}-${f}/${b.size}`, 'Content-Length': f - i + 1, 'Accept-Ranges': 'bytes' } });
}
const MUSIC_PAGE = new URL('musica.html', self.registration.scope);
// No cambiar la clave anterior: actualizar la interfaz no debe borrar el audio descargado.
const MUSIC_SHELL = 'moonlight-musica-shell-v1';
const MUSIC_FILES = ['musica.html', 'css/styles.css', 'luna.jpg', 'favicon.png', 'manifest.webmanifest',
  'js/musica-offline.js', 'js/supabase-sesion.js', 'js/carnet.js', 'js/musica-audio.js'];
const MUSIC_STATIC = new Set(MUSIC_FILES.filter(p => p !== 'musica.html')
  .map(path => new URL(path, self.registration.scope).pathname));
const isMusicPage = url => url.origin === MUSIC_PAGE.origin && url.pathname === MUSIC_PAGE.pathname;
const isMusicFont = url => (url.origin === 'https://fonts.googleapis.com' && url.pathname === '/css2') ||
  (url.origin === 'https://fonts.gstatic.com' && url.pathname.startsWith('/s/'));

async function warmMusic(){
  try {
    const cache = await caches.open(MUSIC_SHELL);
    const control = new AbortController();
    const timeout = setTimeout(() => control.abort(), 1500);
    try {
      await Promise.allSettled(MUSIC_FILES.map(async path => {
        const url = new URL(path, self.registration.scope);
        const response = await fetch(url.href, { cache:'no-cache', signal:control.signal });
        if (response.ok) await cache.put(url.href, response);
      }));
    } finally { clearTimeout(timeout); }
  } catch { /* No bloquea el resto de Moonlight. */ }
}

function musicShell(e, key){
  const task = (async () => {
    const cache = await caches.open(MUSIC_SHELL);
    const stored = await cache.match(key);
    const network = fetch(e.request, { cache:'no-cache' });
    const updated = network.then(response => {
      if (response.ok || response.type === 'opaque') cache.put(key, response.clone()).catch(() => {});
      return response;
    });
    e.waitUntil(updated.catch(() => {}));
    if (!stored){
      try { return await updated; }
      catch { return fetch(e.request, { cache:'force-cache' }); }
    }
    const online = updated.then(r => r.ok || r.type === 'opaque' ? r : stored, () => stored);
    let timer;
    try {
      return await Promise.race([online, new Promise(resolve => { timer = setTimeout(() => resolve(stored), 1100); })]);
    } finally { clearTimeout(timer); }
  })();
  return task.catch(() => fetch(e.request));
}

self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  const url = new URL(e.request.url);
  if (e.request.mode === 'navigate' && isMusicPage(url)){
    // El HTML no depende del parámetro del carnet. No se guarda ese parámetro como clave.
    e.respondWith(musicShell(e, MUSIC_PAGE.href)); return;
  }
  if (((url.origin === MUSIC_PAGE.origin && MUSIC_STATIC.has(url.pathname)) || isMusicFont(url)) && e.clientId){
    e.respondWith((async () => {
      const client = await self.clients.get(e.clientId);
      return client && isMusicPage(new URL(client.url)) ? musicShell(e, url.href) : fetch(e.request);
    })()); return;
  }
  if (!e.request.url.includes('/storage/v1/object/public/musica/')) return;
  e.respondWith((async () => {
    const c = await caches.open(MC), hit = await c.match(e.request.url);
    if (hit) return rango(e.request, hit);
    return fetch(e.request);
  })());
});
