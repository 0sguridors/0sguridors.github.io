// A tela que aparece no celular é a do próprio PC. Este arquivo pega cada pedido dela e entrega ao app, que busca no PC pelo túnel.
// O que não muda (desenhos, letras, telas) fica guardado aqui até o programa do PC ser atualizado.
const CASCA = 'fe-casca-4';
const DA_CASCA = ['/_fe/', '/_fe/app.js', '/_fe/app.css', '/_fe/ponte.js', '/_fe/cliente.js', '/_fe/tunel.js', '/_fe/servidor.json', '/_fe/logo.webp', '/_fe/app-180.png'];
// Na janela do computador os arquivos do app já estão no disco, e o navegador só guarda cópias com endereço https.
const COMP = location.protocol === 'feconta:', CHAVE = COMP ? 'https://fe.local' : '';
self.addEventListener('install', (e) => e.waitUntil(COMP ? self.skipWaiting() : caches.open(CASCA).then((c) => c.addAll(DA_CASCA)).then(() => self.skipWaiting())));
self.addEventListener('activate', (e) => e.waitUntil((async () => { for (const k of await caches.keys()) if (k.startsWith('fe-casca-') && k !== CASCA) await caches.delete(k); await self.clients.claim(); })()));

async function guardado() { const r = await (await caches.open('fe-meta')).match(`${CHAVE}/versao`); return r ? caches.open(`fe-pc-${await r.text()}`) : null; }

async function pedir(req, caminho) {
  const app = (await self.clients.matchAll({ type: 'window', includeUncontrolled: true })).filter((c) => new URL(c.url).pathname.startsWith('/_fe/')).sort((a, b) => (b.visibilityState === 'visible') - (a.visibilityState === 'visible'))[0];
  if (!app) return new Response('Abra o app FasterEnough.', { status: 503, headers: { 'content-type': 'text/plain; charset=utf-8' } });
  const corpo = req.method === 'GET' || req.method === 'HEAD' ? null : await req.arrayBuffer();
  const h = {};
  for (const n of ['accept', 'content-type']) if (req.headers.get(n)) h[n] = req.headers.get(n);
  const r = await new Promise((ok) => { const c = new MessageChannel(); c.port1.onmessage = (e) => ok(e.data); app.postMessage({ fe: 'pede', m: req.method, u: caminho, h, corpo }, [c.port2]); });
  if (r.erro) return new Response(JSON.stringify({ erro: r.erro, message: r.erro }), { status: 503, headers: { 'content-type': 'application/json; charset=utf-8' } });
  return new Response([204, 304].includes(r.status) || r.status < 200 ? null : r.corpo, { status: r.status < 200 ? 502 : r.status, headers: r.headers });
}

async function daTela(req, url) {
  const navega = req.mode === 'navigate';
  // Endereços como /bankroll/1 são todos a mesma página.
  const caminho = navega ? (/\.html$/.test(url.pathname) ? url.pathname : '/') : url.pathname + url.search;
  const c = await guardado();
  const tem = await c?.match(CHAVE + caminho);
  if (tem) return tem;
  let r = await pedir(req, caminho);
  if (!r.ok) return r;
  if (/text\/html/.test(r.headers.get('content-type') || '')) {
    if (!navega) return r;
    const t = await r.text();
    r = new Response(t.replace(/<head[^>]*>/i, (m) => `${m}<script src="/_fe/ponte.js"></script>`), { headers: { 'content-type': 'text/html; charset=utf-8' } });
  }
  await c?.put(CHAVE + caminho, r.clone()).catch(() => {});
  return r;
}

/* ---------- avisos: chegam cifrados do PC, mesmo com o app fechado ---------- */
self.addEventListener('push', (e) => {
  let a = {};
  try { a = e.data.json(); } catch { /* sem texto: mostra o aviso simples */ }
  e.waitUntil(self.registration.showNotification(a.t || 'FasterEnough', { body: a.c || 'Abra o app para ver.', tag: a.tag || undefined, renotify: !!a.tag, icon: '/_fe/app-192.png', lang: 'pt-BR', data: { ir: a.ir || '' } }));
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const ir = String(e.notification.data?.ir || '').replace(/[^a-z]/g, '');
  e.waitUntil((async () => {
    const app = (await self.clients.matchAll({ type: 'window', includeUncontrolled: true })).find((c) => new URL(c.url).pathname.startsWith('/_fe/'));
    if (!app) return self.clients.openWindow(`/_fe/${ir ? `?ir=${ir}` : ''}`);
    app.postMessage({ fe: 'ir', ir });
    return app.focus();
  })());
});

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (url.origin !== location.origin || url.pathname === '/sw.js') return;
  if (url.pathname.startsWith('/_fe/')) return void e.respondWith(fetch(e.request).catch(async () => (await caches.match(url.pathname)) || Response.error()));
  if (e.request.mode === 'navigate' && e.request.destination === 'document') return void e.respondWith(Response.redirect('/_fe/'));
  if (url.pathname.startsWith('/api/') || e.request.method !== 'GET') return void e.respondWith(pedir(e.request, url.pathname + url.search));
  e.respondWith(daTela(e.request, url));
});
