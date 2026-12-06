(() => {
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
  const box = document.getElementById('musicOffline');
  const message = document.getElementById('musicOfflineStatus');
  const list = document.getElementById('musicOfflineList');
  const player = document.getElementById('musicOfflineAudio');
  const back = document.getElementById('musicOfflineBack');
  let ready = false, epoch = 0, pendingWrite = 0;

  const currentToken = () => new URL(location.href).searchParams.get('c') || localStorage.getItem('mc_carnet');
  async function identity(token = currentToken()){
    if (!token) return { slot: 'moonMusicOffline:guest' };
    const encode = s => new TextEncoder().encode(s);
    const digest = s => crypto.subtle.digest('SHA-256', encode(s));
    const hash = new Uint8Array(await digest('moon-music-slot:' + token));
    const suffix = Array.from(hash, n => n.toString(16).padStart(2, '0')).join('');
    const key = await crypto.subtle.importKey('raw', await digest('moon-music-key:' + token), 'AES-GCM', false, ['encrypt', 'decrypt']);
    return { slot: 'moonMusicOffline:' + suffix, key };
  }

  async function readSaved(){
    const { slot, key } = await identity();
    const raw = localStorage.getItem(slot);
    if (!raw) return [];
    if (!key) return JSON.parse(raw);
    const { iv, payload } = JSON.parse(raw);
    const bytes = Uint8Array.from(atob(payload), c => c.charCodeAt(0));
    const plain = await crypto.subtle.decrypt({ name:'AES-GCM', iv:Uint8Array.from(iv) }, key, bytes);
    return JSON.parse(new TextDecoder().decode(plain));
  }

  async function remember(playlists, songs, audioURL, member){
    const sequence = ++pendingWrite;
    try {
      const token = currentToken();
      const { slot, key } = await identity(token);
      if (key && !member) return false;
      const cache = await caches.open('musica-v1');
      const available = new Set((await cache.keys()).map(x => x.url));
      const allowed = new Map(playlists.filter(p => !p.privada || (key && p.miembro_id === member)).map(p => [p.id, p.nombre]));
      const seen = new Set();
      const items = [];
      for (const song of songs){
        if (!allowed.has(song.playlist_id)) continue;
        const url = audioURL(song.path);
        if (!available.has(url) || seen.has(url)) continue;
        seen.add(url);
        items.push({ url, title:String(song.titulo || 'Sin título'), playlist:String(allowed.get(song.playlist_id) || 'Música') });
      }
      let data = JSON.stringify(items);
      if (key){
        const iv = crypto.getRandomValues(new Uint8Array(12));
        const cipher = await crypto.subtle.encrypt({ name:'AES-GCM', iv }, key, new TextEncoder().encode(data));
        let binary = '';
        for (const byte of new Uint8Array(cipher)) binary += String.fromCharCode(byte);
        data = JSON.stringify({ iv:Array.from(iv), payload:btoa(binary) });
      }
      if (sequence !== pendingWrite || token !== currentToken()) return false;
      localStorage.setItem(slot, data);
      return true;
    } catch { return false; /* No impide escuchar en línea si falla el almacenamiento. */ }
  }

  function showOnline(){
    ++epoch;
    player.pause();
    document.body.classList.remove('musica-offline');
    box.hidden = true;
  }

  async function showOffline(){
    if (ready) return;
    const turn = ++epoch;
    message.textContent = navigator.onLine ? 'La conexión va lenta. Mostramos lo guardado en este dispositivo.' : 'Estás sin conexión. Puedes escuchar lo guardado en este dispositivo.';
    list.replaceChildren();
    player.hidden = true;
    document.body.classList.add('musica-offline');
    box.hidden = false;
    let items = [], missing = 0;
    try {
      const [saved, cache] = await Promise.all([readSaved(), caches.open('musica-v1')]);
      const urls = new Set((await cache.keys()).map(x => x.url));
      if (Array.isArray(saved)) {
        items = saved.filter(x => x && urls.has(x.url));
        missing = saved.length - items.length;
      }
    } catch { /* Primer arranque o almacenamiento no disponible. */ }
    if (turn !== epoch || box.hidden) return;
    if (missing){
      message.textContent += missing === 1
        ? ' Falta una descarga en este dispositivo.'
        : ' Faltan ' + missing + ' descargas en este dispositivo.';
    }
    if (!items.length){
      const empty = document.createElement('p');
      empty.className = 'vacia';
      empty.textContent = 'Aún no tienes canciones disponibles sin conexión. Cuando tengas internet, guárdalas con ⬇ en una playlist.';
      list.append(empty);
      return;
    }
    for (const item of items){
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'mb';
      button.textContent = '▶ ' + item.title + ' · ' + item.playlist;
      button.addEventListener('click', () => {
        player.src = item.url;
        player.hidden = false;
        player.play().catch(() => { message.textContent = 'Ese audio ya no está disponible sin conexión.'; });
      });
      list.append(button);
    }
  }

  back.addEventListener('click', showOnline);
  window.moonOffline = {
    remember,
    ready(){
      ready = true;
      if (box.hidden || player.paused) showOnline();
      else back.hidden = false;
    }
  };
  if (!navigator.onLine) showOffline();
  else setTimeout(showOffline, 1400);
})();
