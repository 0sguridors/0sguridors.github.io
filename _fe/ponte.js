// Roda dentro da tela do PC, antes de tudo: leva os pedidos dela pelo túnel e liga os botões de baixar, compartilhar e copiar ao celular.
(() => {
  // Em tablet a tela do robô abre dentro da principal: aí o app está uma moldura acima.
  let casca = window;
  while (casca !== casca.parent && !casca.feTunel) casca = casca.parent;
  const app = casca !== window && casca.feTunel;
  if (!app) return;
  window.feNoCelular = () => app.painel();
  const nat = casca.FEAndroid;
  // A conexão voltou: refaz o que ficou parado na tela.
  window.feVoltou = () => { document.dispatchEvent(new Event('visibilitychange', { bubbles: true })); for (const b of document.querySelectorAll('button')) if (b.textContent.trim() === 'Tentar de novo') b.click(); for (const f of document.querySelectorAll('iframe')) try { f.contentWindow.feVoltou?.(); } catch { /* de outro site */ } };
  const normal = window.fetch.bind(window);
  const daqui = (u) => { try { const x = new URL(u, location.href); return x.origin === location.origin && x.pathname.startsWith('/api/') ? x.pathname + x.search : null; } catch { return null; } };
  const semCorpo = (s) => s === 204 || s === 205 || s === 304;

  window.fetch = async (alvo, op) => {
    const u = daqui(alvo instanceof Request ? alvo.url : alvo);
    if (!u) return normal(alvo, op);
    const req = new Request(alvo, op);
    const sinal = op?.signal || (alvo instanceof Request ? alvo.signal : null);
    const h = {};
    for (const n of ['accept', 'content-type']) if (req.headers.get(n)) h[n] = req.headers.get(n);
    const corpo = req.method === 'GET' || req.method === 'HEAD' ? null : new Uint8Array(await req.arrayBuffer());
    try {
      const r = await app.pedir(req.method, u, h, corpo, sinal);
      return new Response(semCorpo(r.status) ? null : r.corpo, { status: r.status, headers: r.headers });
    } catch (e) {
      if (e.name === 'AbortError') throw new DOMException('cancelado', 'AbortError');
      return new Response(JSON.stringify({ erro: e.message, error: e.message, message: e.message }), { status: 503, headers: { 'content-type': 'application/json; charset=utf-8' } });
    }
  };

  // Avisos ao vivo (tips chegando). Volta sozinho quando a conexão volta.
  const abertos = new Set();
  // Trocou de página: solta os avisos da página velha, como o navegador faz. Se ela voltar da memória, recarrega.
  window.addEventListener('pagehide', () => { for (const e of [...abertos]) e.close(); });
  window.addEventListener('pageshow', (e) => { if (e.persisted) location.reload(); });
  window.EventSource = class extends EventTarget {
    static CONNECTING = 0; static OPEN = 1; static CLOSED = 2;
    constructor(url) { super(); this.url = new URL(url, location.href).href; this.readyState = 0; this.onopen = this.onmessage = this.onerror = null; abertos.add(this); this.abre(); }
    solta(e) { this.dispatchEvent(e); this[`on${e.type}`]?.(e); }
    async abre() {
      if (this.readyState === 2) return;
      this.corta = new AbortController();
      const dec = new TextDecoder(); let resto = '';
      let acabou = false;
      const fim = () => { if (acabou || this.readyState === 2) return; acabou = true; this.readyState = 0; this.solta(new Event('error')); app.quandoLigar(() => setTimeout(() => this.abre(), 1000)); };
      try {
        const r = await app.pedir('GET', daqui(this.url), { accept: 'text/event-stream' }, null, this.corta.signal, { fim, pedaco: (u) => {
          if (this.readyState === 2) return;
          resto += dec.decode(u, { stream: true }).replace(/\r/g, '');
          for (let i; (i = resto.indexOf('\n\n')) >= 0;) {
            const bloco = resto.slice(0, i); resto = resto.slice(i + 2);
            let tipo = 'message'; const dados = [];
            for (const l of bloco.split('\n')) { if (l.startsWith('event:')) tipo = l.slice(6).trim(); else if (l.startsWith('data:')) dados.push(l.slice(5).replace(/^ /, '')); }
            if (dados.length) this.solta(new MessageEvent(tipo, { data: dados.join('\n') }));
          }
        } });
        if (r.status !== 200) return fim();
        if (!acabou) { this.readyState = 1; this.solta(new Event('open')); }
      } catch { fim(); }
    }
    close() { this.readyState = 2; abertos.delete(this); this.corta?.abort(); }
  };

  const em64 = (blob) => new Promise((ok, erro) => { const l = new FileReader(); l.onload = () => ok(String(l.result).split(',')[1] || ''); l.onerror = erro; l.readAsDataURL(blob); });

  // Baixar imagem ou planilha. No Android vai para a pasta Downloads; no iPhone abre o menu de compartilhar, que tem "Salvar".
  const iphone = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  if (iphone) {
    // A folga de baixo já é dada pela moldura do app. Sem isto ela entra duas vezes.
    const s = document.createElement('style');
    s.textContent = ':root{--fe-barra:58px!important}#fe-barra{padding-bottom:0!important}';
    document.head.append(s);
    // Em cima, a tela vai até a borda, por trás do relógio: a folga entra dentro de cada tela e rola junto com ela.
    const cima = document.createElement('style'), relogio = casca.document.getElementById('topo');
    document.head.append(cima);
    const mede = () => {
      const px = app.topo?.() || 0;
      cima.textContent = !px ? '' : `@media (max-width:760px){
:root{--fe-relogio:${px}px;--fe-topo:${px + 22}px}
html::after{content:"";position:fixed;inset:0 0 auto;height:var(--fe-relogio);z-index:2147483000;pointer-events:none;background:linear-gradient(rgb(0 0 0/.5),transparent)}
#root>div>.sticky.bg-rail:not(aside),#conteudo>.sticky.bg-rail{position:relative!important;height:calc(56px + var(--fe-topo))!important;padding-top:var(--fe-topo)!important;background:none!important;border-color:transparent!important}
main>:has(>.sf-compact-toolbar){background:none!important;-webkit-backdrop-filter:none!important;backdrop-filter:none!important}
body>header{position:relative!important;padding-top:var(--fe-topo)!important;background:none!important;-webkit-backdrop-filter:none!important;backdrop-filter:none!important}
.sf-tg-panel>.sf-tg-header{padding-top:calc(var(--fe-topo) + 4px)!important}
:is(#fr-tela,#fl-tela){padding-top:calc(var(--fe-topo) + 10px)!important}
.fixed.inset-0.lg\\:hidden>:is(aside,nav,.bg-rail),[role=dialog].top-0.h-dvh,#fv{padding-top:var(--fe-topo)!important}
dialog,.sf-pcal-modal,[role=dialog]:not(.h-dvh){max-height:calc(100dvh - 2*var(--fe-relogio) - 16px)!important}
}`;
    };
    mede();
    if (relogio) new ResizeObserver(mede).observe(relogio);
    const pinta = () => { const b = document.querySelector('#fe-barra'), c = b && getComputedStyle(b).backgroundColor; if (c && !/, 0\)$/.test(c)) app.borda?.(c); };
    let vez = 0; const logo = () => { clearTimeout(vez); vez = setTimeout(pinta, 120); };
    addEventListener('load', logo);
    new MutationObserver(logo).observe(document.documentElement, { attributes: true, attributeFilter: ['class', 'style'] });
    document.addEventListener('DOMContentLoaded', () => { logo(); new MutationObserver(logo).observe(document.body, { childList: true, attributes: true, attributeFilter: ['class', 'style'] }); new MutationObserver(logo).observe(document.head, { childList: true }); });
  }
  async function baixar(a) {
    const blob = await (await window.fetch(a.href)).blob();
    const nome = a.download || 'fasterenough';
    if (app.computador) { const u = URL.createObjectURL(blob); clique.call(Object.assign(document.createElement('a'), { href: u, download: nome })); return void setTimeout(() => URL.revokeObjectURL(u), 60000); }
    if (nat) return app.aviso(nat.salvar(nome, blob.type, await em64(blob)) ? 'Salvo na pasta Downloads.' : 'Não consegui salvar o arquivo.');
    return navigator.share({ files: [new File([blob], nome, { type: blob.type })] });
  }
  const cuida = (a) => a.hasAttribute('download') && (app.computador ? daqui(a.href) : (nat || iphone) && (a.href.startsWith('blob:') || a.href.startsWith('data:') || daqui(a.href)));
  const clique = HTMLAnchorElement.prototype.click;
  HTMLAnchorElement.prototype.click = function () { if (cuida(this)) baixar(this).catch((e) => { if (e.name !== 'AbortError') app.aviso('Não consegui salvar o arquivo.'); }); else clique.call(this); };
  document.addEventListener('click', (e) => {
    const a = e.target.closest?.('a[href]');
    if (!a || e.defaultPrevented) return;
    if (cuida(a)) { e.preventDefault(); a.click(); } else if (nat && /^https?:/.test(a.href) && new URL(a.href).origin !== location.origin) { e.preventDefault(); nat.abrir(a.href); }
  });
  if (nat) {
    window.open = (u) => { if (u) { const x = new URL(u, location.href); if (/^https?:$/.test(x.protocol) && x.origin !== location.origin) nat.abrir(x.href); } return null; };
    Object.defineProperty(navigator, 'canShare', { configurable: true, value: (d) => !!(d?.files?.length ? nat.podeCompartilhar() : d?.text || d?.url) });
    Object.defineProperty(navigator, 'share', { configurable: true, value: async (d = {}) => { const f = d.files?.[0]; if (!nat.compartilhar(f?.name || '', f?.type || 'text/plain', f ? await em64(f) : '', [d.text, d.url].filter(Boolean).join(' '))) throw new Error('não deu para compartilhar'); } });
    const escreve = navigator.clipboard?.writeText?.bind(navigator.clipboard);
    if (navigator.clipboard) navigator.clipboard.writeText = async (t) => { if (!nat.copiar(String(t))) return escreve(t); };
  }
})();
