// Служебный скрипт «Орбиты»: приложение открывается и без интернета.
// При установке выпуск сохраняется целиком: страница и всё, на что она ссылается. Дальше страница —
// сначала из сети (чтобы получать обновления), а если сеть молчит или отвечает ошибкой — сохранённая.
// Метку выпуска ставит сборка (vite.config.ts): новый выпуск — новый кэш.
const RELEASE = '0.2.33-my5aii2m';
const PREFIX = 'orbita-';
const CACHE = PREFIX + RELEASE;
const PAGE = './index.html';
const EXTRA = ['./manifest.webmanifest', './favicon.svg', './icons/orbita2-192.png', './icons/orbita2-512.png'];
/** сколько ждём сеть, прежде чем открыть сохранённую страницу */
const WAIT = 5000;

const isPage = (res) => res.ok && (res.headers.get('content-type') || '').includes('text/html');
/** когда собран выпуск: хвост метки «версия-время» */
const stamp = (release) => parseInt(release.split('-').pop(), 36) || 0;
const releaseOf = (html) => (html.match(/name="release" content="([^"]+)"/) || ['', ''])[1];

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const page = await fetch(PAGE, { cache: 'reload' });
      if (!isPage(page)) throw new Error(`Страница не получена: ${page.status}`);
      const html = await page.clone().text();
      // сеть раздачи обновляет файлы не разом: страница ещё прежняя — установимся при следующем открытии
      if (!html.includes(RELEASE)) throw new Error('Страница ещё от прошлого выпуска');
      const assets = [...html.matchAll(/(?:src|href)="(?:\.\/)?(assets\/[^"]+)"/g)].map((m) => './' + m[1]);
      if (!assets.length) throw new Error('На странице не нашлись файлы приложения');
      const cache = await caches.open(CACHE);
      // страницу кладём последней: в кэше она бывает только вместе со своими файлами
      await cache.addAll([...new Set([...assets, ...EXTRA])]);
      await cache.put(PAGE, page);
      await self.skipWaiting();
    })(),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      // адрес общий с другими страницами владельца — чужие кэши не трогаем
      for (const k of await caches.keys()) if (k.startsWith(PREFIX) && k !== CACHE) await caches.delete(k);
      await self.clients.claim();
    })(),
  );
});

const saved = (req) => caches.open(CACHE).then((c) => c.match(req, { ignoreSearch: true }));

async function openPage(req) {
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), WAIT);
  try {
    // no-cache: сайт разрешает браузеру помнить страницу 10 минут, а файлов прежнего выпуска на нём уже нет
    const res = await fetch(req.url, { signal: stop.signal, cache: 'no-cache', redirect: 'manual' });
    if (res.type === 'opaqueredirect') return res;
    // и сеть раздачи может ещё отдавать прежнюю страницу — тогда сохранённая новее
    if (isPage(res) && stamp(releaseOf(await res.clone().text())) >= stamp(RELEASE)) return res;
    return (await saved(PAGE)) || res;
  } catch {
    // сохранённой страницы нет — ждём сеть, сколько придётся
    return (await saved(PAGE)) || fetch(req);
  } finally {
    clearTimeout(timer);
  }
}

async function openFile(req) {
  const hit = await saved(req);
  if (hit) return hit;
  const res = await fetch(req);
  if (res.status === 200 && res.type === 'basic') {
    const copy = res.clone();
    const cache = await caches.open(CACHE);
    await cache.put(req, copy).catch(() => undefined);
  }
  return res;
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET' || !req.url.startsWith(self.registration.scope)) return;
  event.respondWith(req.mode === 'navigate' ? openPage(req) : openFile(req));
});

// ——— push-уведомления (приходят, даже когда приложение закрыто) ———
self.addEventListener('push', (event) => {
  let msg = { title: 'Orbita', body: '' };
  try {
    msg = { ...msg, ...event.data.json() };
  } catch {
    if (event.data) msg.body = event.data.text();
  }
  event.waitUntil(
    self.registration.showNotification(msg.title, {
      body: msg.body,
      icon: './icons/orbita2-192.png',
      badge: './icons/orbita2-192.png',
      // одинаковое сообщение заменяет само себя, разные — лежат рядом
      tag: `orbita:${msg.title}:${msg.body}`.slice(0, 200),
      renotify: true,
    }),
  );
});

// нажатие на уведомление — открыть приложение (или переключиться на открытое)
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
      for (const c of list) if (c.url.startsWith(self.registration.scope) && 'focus' in c) return c.focus();
      return self.clients.openWindow('./');
    }),
  );
});
