// ASCD Service Worker - Versão v62 com Transferência Direta .docx para Abrir no Apple Pages no iPad
const CACHE_NAME = 'ascd-cache-v62';
const ASSETS = [
  './',
  './index.html',
  './css/style.css',
  './js/bible-data.js',
  './js/devotional-data.js',
  './js/html2pdf.bundle.min.js',
  './js/docx-export.js',
  './js/app.js',
  './manifest.json',
  './icons/icon.svg',
  './icons/icon-512.png'
];

const EXTERNAL_CACHE_URLS = [
  'https://www.gstatic.com/firebasejs/10.14.1/firebase-app-compat.js',
  'https://www.gstatic.com/firebasejs/10.14.1/firebase-auth-compat.js'
];

self.addEventListener('install', (e) => {
  e.waitUntil(
    caches.open(CACHE_NAME).then(async (cache) => {
      await cache.addAll(ASSETS);
      // Guardar também os scripts Firebase Auth em cache para funcionar em modo offline
      for (const extUrl of EXTERNAL_CACHE_URLS) {
        try {
          const res = await fetch(extUrl, { mode: 'cors' });
          if (res && res.ok) await cache.put(extUrl, res);
        } catch (_) {}
      }
    })
  );
  self.skipWaiting();
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys().then((keys) => {
      return Promise.all(
        keys.map((key) => {
          if (key !== CACHE_NAME) {
            console.log('[SW] A remover cache antiga:', key);
            return caches.delete(key);
          }
        })
      );
    })
  );
  self.clients.claim();
});

// Estratégia Network-First: Procura primeiro na rede para carregar sempre a versão mais recente publicada.
// Se não houver internet (offline), usa os ficheiros da cache local.
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;

  // Permitir cache apenas para o mesmo domínio ou para os scripts oficiais do Firebase SDK
  const isSameOrigin = e.request.url.startsWith(self.location.origin);
  const isCachedExternal = EXTERNAL_CACHE_URLS.includes(e.request.url);
  if (!isSameOrigin && !isCachedExternal) {
    return;
  }

  e.respondWith(
    fetch(e.request)
      .then((networkResponse) => {
        if (networkResponse && networkResponse.status === 200) {
          const responseClone = networkResponse.clone();
          caches.open(CACHE_NAME).then((cache) => {
            cache.put(e.request, responseClone);
          });
        }
        return networkResponse;
      })
      .catch(() => {
        return caches.match(e.request).then((cachedResponse) => {
          if (cachedResponse) return cachedResponse;
          if (e.request.mode === 'navigate') {
            return caches.match('./index.html');
          }
        });
      })
  );
});

// Mensagem para forçar atualização imediata quando solicitado
self.addEventListener('message', (e) => {
  if (e.data === 'skipWaiting') {
    self.skipWaiting();
  }
});
