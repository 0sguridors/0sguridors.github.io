// App do celular: tela de entrada, conexão com o PC e a tela do programa dentro do quadro.
// A mesma tela serve para outro computador: aí ela abre numa janela do programa de lá (desktop/conta.js), que entrega o feComputador.
import { Tunel, parear } from './cliente.js';
import { lerId } from './tunel.js';

const $ = (s) => document.getElementById(s);
const nat = window.FEAndroid;
const comp = window.feComputador, info = await comp?.info(), este = comp ? 'computador' : 'celular';
const cfg = await (await fetch('/_fe/servidor.json')).json();
const iphone = /iPhone|iPad|iPod/.test(navigator.userAgent);
const instalado = matchMedia('(display-mode: standalone)').matches || navigator.standalone;

/* ---------- a chave fica guardada no celular e o navegador não deixa ninguém ler de volta ---------- */
const banco = new Promise((ok, erro) => { const r = indexedDB.open('fasterenough', 1); r.onupgradeneeded = () => r.result.createObjectStore('conta'); r.onsuccess = () => ok(r.result); r.onerror = () => erro(r.error); });
const guarda = async (modo, fn) => { const t = (await banco).transaction('conta', modo), r = fn(t.objectStore('conta')); return new Promise((ok, erro) => { t.oncomplete = () => ok(r.result); t.onerror = () => erro(t.error); }); };
const lerConta = () => guarda('readonly', (s) => s.get('eu'));
const salvarConta = (c) => guarda('readwrite', (s) => s.put(c, 'eu'));
const apagarConta = () => guarda('readwrite', (s) => s.delete('eu'));

// Aviso tocado: abre direto na tela dele.
const ONDE = { vivo: '/#vivo', robo: '/aposta-auto.html' };
let irPara = new URLSearchParams(location.search).get('ir') || '';
if (irPara) history.replaceState(null, '', '/_fe/');
function ir(onde) { if (!ONDE[onde]) return; if (!aberta) { irPara = onde; return; } const w = $('tela').contentWindow, b = w.document.querySelector(`#fe-barra [data-ir=${onde}]`); if (b) { if (!b.hasAttribute('aria-current')) b.click(); } else w.location.href = ONDE[onde]; }

let conta = null, tunel = null, aberta = false, esperando = [], dormir = null, sumir = null;

// iPhone: altura do relógio, quando a página passa por trás dele. Zero nos outros casos.
const topo = () => parseFloat(getComputedStyle($('topo')).paddingTop) || 0;
new ResizeObserver(() => document.documentElement.classList.toggle('sob', topo() > 0)).observe($('topo'));

function mostrar(qual) { document.documentElement.classList.toggle('dentro', qual === 'tela'); for (const n of ['entrar', 'espera', 'tela']) $(n).hidden = n !== qual; if (qual !== 'tela') $('faixa').hidden = true; }
function espera(titulo, detalhe = '', botoes = false) { mostrar('espera'); $('espera-t').textContent = titulo; $('espera-d').textContent = detalhe; $('tentar').hidden = $('outro').hidden = !botoes; }
function faixa(t, bom) { clearTimeout(sumir); $('faixa').textContent = t || ''; $('faixa').className = bom ? 'bom' : ''; $('faixa').hidden = !t; if (bom) sumir = setTimeout(situacao, 3000); }

const FORA = [comp ? 'O outro PC não respondeu' : 'Seu PC não respondeu', `Confira se ele está ligado, com internet, com o FasterEnough aberto e o acesso ligado na tela ${comp ? '“Celular e PC”' : '“Celular”'}. Se este ${este} foi removido lá, ${comp ? 'clique' : 'toque'} em “Entrar com outro ID” e use um código novo.`];
function situacao() {
  if (!conta) return;
  const e = tunel.estado;
  if (!aberta) {
    if (e === 'sem internet') espera(`Sem internet no ${este}`, 'Assim que ela voltar, eu conecto sozinho.', true);
    else if (e === 'pc fora') espera(...FORA, true);
    else espera(comp ? 'Conectando ao outro PC...' : 'Conectando ao seu PC...');
  } else faixa(e === 'ligado' ? '' : e === 'sem internet' ? 'Sem internet. O que está na tela pode estar atrasado.' : e === 'pc fora' ? `${comp ? 'O outro' : 'Seu'} PC não está respondendo. O que está na tela pode estar atrasado.` : 'Reconectando ao PC...');
}

// Programa do PC atualizado: joga fora as telas guardadas e abre as novas.
async function conectou({ versao, pc }) {
  const meta = await caches.open('fe-meta'), chave = `${comp ? 'https://fe.local' : ''}/versao`, antes = await (await meta.match(chave))?.text(); // mesma chave do sw.js
  if (antes !== versao) {
    await meta.put(chave, new Response(versao));
    for (const k of await caches.keys()) if (k.startsWith('fe-pc-') && k !== `fe-pc-${versao}`) await caches.delete(k);
  }
  if (pc && pc !== conta.pc) { conta.pc = pc; await salvarConta(conta); titulo(); }
  if (!aberta || (antes && antes !== versao)) setTimeout(abrirTela);
}

function abrirTela() {
  if (!conta) return;
  aberta = true;
  mostrar('tela');
  const t = $('tela');
  if (t.src) t.contentWindow.location.reload(); else { t.src = ONDE[irPara] || '/'; irPara = ''; }
  situacao();
}

// No computador, uma barra em cima diz sempre de qual PC é a conta aberta. Aqui se aposta de verdade: não pode haver dúvida.
function titulo() {
  if (!comp) return;
  $('barra').hidden = !conta;
  document.title = conta ? `Conta de ${conta.pc || 'outro PC'} - FasterEnough` : 'FasterEnough';
  $('barra-t').textContent = conta?.pc || 'outro PC';
}

function usar(c) {
  conta = c;
  comp?.usando(true);
  titulo();
  tunel = new Tunel({ cfg, conta: c, aoConectar: conectou, aoSair: () => sair(`Este ${este} foi removido no ${comp ? 'outro ' : ''}PC. Para voltar, ${comp ? 'gere' : 'peça'} um código novo lá.`), aoMudar: (e) => { situacao(); if (e === 'ligado') { const l = esperando; esperando = []; l.forEach((f) => f()); if (aberta) $('tela').contentWindow.feVoltou?.(); avisos.conectou(); } } });
  situacao();
  tunel.ligar();
}

async function sair(aviso = '') {
  const t = tunel;
  await avisos.esquecer(aviso ? null : t);
  conta = null; tunel = null; aberta = false;
  comp?.usando(false);
  titulo();
  $('painel').close();
  $('tela').removeAttribute('src');
  await apagarConta();
  for (const k of await caches.keys()) if (k.startsWith('fe-pc-') || k === 'fe-meta') await caches.delete(k);
  mostrar('entrar');
  $('erro').textContent = aviso;
  await t?.desligar();
}

const ligado = (ms) => new Promise((ok) => { if (tunel?.estado === 'ligado') return ok(true); const f = () => ok(true); esperando.push(f); setTimeout(() => { esperando = esperando.filter((x) => x !== f); ok(false); }, ms); });
async function pedir(m, u, h, corpo, sinal, fluxo) {
  // Ler pode esperar a conexão voltar. Mudar alguma coisa, não: melhor avisar do que fazer atrasado.
  if (tunel?.estado !== 'ligado' && m === 'GET' && !document.hidden) await ligado(20000);
  if (!tunel) throw new Error('Entre de novo com o seu ID.');
  return tunel.pedir(m, u, h, corpo, { sinal, fluxo });
}

window.feTunel = {
  // A tela de dentro conta a cor da barra dela, para as bordas do iPhone (relógio e risquinho de baixo) ficarem iguais.
  borda: (cor) => document.documentElement.style.setProperty('--borda', cor),
  topo,
  computador: !!comp,
  pedir,
  quandoLigar: (f) => { if (tunel?.estado === 'ligado') f(); else esperando.push(f); },
  aviso: (t) => faixa(t, true),
  painel: () => { if (!conta) return; $('p-id').textContent = conta.id; $('p-pc').textContent = conta.pc || 'Seu PC'; $('p-modo').textContent = tunel.modo === 'ver' ? 'Só ver' : 'Ver e mexer'; avisos.mostrar(); $('painel').showModal(); },
};

/* ---------- avisos do sistema: o PC manda, chegam com o app fechado ---------- */
const avisos = (() => {
  const LEMBRA = 'fe-avisos';
  const da = !comp && 'PushManager' in window && 'Notification' in window;
  let chave = '', quero = { alerta: false, resultado: false }, pronto = false, velho = false, ocupado = false, temResumo = false;
  const algum = (q) => !!(q?.alerta || q?.resultado || q?.resumo);
  const lembrado = () => { try { return JSON.parse(localStorage.getItem(LEMBRA)) || null; } catch { return null; } };
  const falar = async (m, u, dados, por = tunel) => {
    const r = await por.pedir(m, u, { accept: 'application/json', ...(dados && { 'content-type': 'application/json' }) }, dados ? new TextEncoder().encode(JSON.stringify(dados)) : null);
    let j = null; try { j = JSON.parse(new TextDecoder().decode(r.corpo)); } catch { /* programa antigo devolve a página */ }
    if (r.status !== 200) throw Object.assign(new Error(j?.erro || 'O PC não conseguiu ligar os avisos.'), { status: r.status });
    return j;
  };
  const diz = (t, ruim) => { $('av-diz').textContent = t; $('av-diz').classList.toggle('ruim', !!ruim); };
  const bytes = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
  const igual = (a, b) => a && a.byteLength === b.length && new Uint8Array(a).every((x, i) => x === b[i]);

  // O endereço deste celular no serviço de avisos. Se foi feito para outro PC, ou se parou de valer, faz outro.
  async function endereco(outro) {
    const reg = await navigator.serviceWorker.ready, k = bytes(chave);
    let s = await reg.pushManager.getSubscription();
    if (s && (outro || !igual(s.options?.applicationServerKey, k))) { await s.unsubscribe(); s = null; }
    return (s || await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: k })).toJSON();
  }
  async function gravar(novo, outro) {
    const ligar = algum(novo);
    if (ligar) {
      // O pedido de permissão tem de vir direto do toque, antes de qualquer espera.
      if (Notification.permission !== 'granted' && await Notification.requestPermission() !== 'granted') throw new Error(Notification.permission === 'denied' ? BLOQUEADO : 'Sem a permissão, os avisos não chegam. Toque de novo e escolha Permitir.');
      const s = await Promise.race([endereco(outro), new Promise((_, nao) => setTimeout(nao, 45000))]).catch(() => { throw new Error('Este celular não conseguiu ligar os avisos. Confira a internet e tente de novo.'); });
      await falar('POST', '/api/v1/avisos', { inscricao: { endpoint: s.endpoint, keys: s.keys }, ...novo });
    } else await falar('DELETE', '/api/v1/avisos');
    quero = novo;
    localStorage.setItem(LEMBRA, JSON.stringify(novo));
  }
  const BLOQUEADO = iphone ? 'Os avisos estão bloqueados. Libere em Ajustes, Notificações, FasterEnough.' : 'Os avisos estão bloqueados. Libere nas configurações do Android, em Apps, Notificações.';
  function falta() {
    if (nat) return 'O aplicativo do Android ainda não recebe avisos. Para receber, abra 0sguridors.github.io no Chrome, instale na tela de início e entre por lá com um código novo.';
    if (iphone && !instalado) return 'Para receber avisos, toque em Compartilhar, depois em Adicionar à Tela de Início, e abra pelo ícone.';
    if (!da) return iphone ? 'Para receber avisos, atualize o iPhone para o iOS 16.4 ou mais novo.' : 'Este navegador não recebe avisos. Use o Chrome.';
    if (velho) return 'Atualize o FasterEnough no PC para receber avisos aqui.';
    if (!pronto) return 'Conectando ao PC...';
    return Notification.permission === 'denied' ? BLOQUEADO : '';
  }
  function desenha() {
    const f = falta();
    $('p-avisos').hidden = !!comp;
    $('av-opcoes').hidden = !!f;
    if (f) diz(f);
    $('av-alerta').checked = quero.alerta; $('av-resultado').checked = quero.resultado;
    $('av-resumo').checked = !!quero.resumo; $('av-hora').value = String(quero.resumoHora ?? 9);
    // Programa antigo no PC ainda não faz o resumo.
    $('av-resumo-linha').hidden = !temResumo; $('av-hora-linha').hidden = !temResumo || !quero.resumo;
    $('av-alerta').disabled = $('av-resultado').disabled = $('av-resumo').disabled = $('av-hora').disabled = $('av-teste').disabled = ocupado;
    $('av-teste').hidden = !algum(quero);
  }
  /* Vem ligado: quem nunca escolheu recebe um convite de um toque só, porque o sistema exige o toque da pessoa. Quem já desligou não é incomodado. */
  const VISTO = 'fe-avisos-visto', VEM = { alerta: true, resultado: true };
  function convidar() {
    if (comp || $('painel').open || $('convite').open) return;
    const l = lembrado(), livre = da && !nat && (!iphone || instalado);
    if (l && !algum(l)) return;
    if (livre && (velho || !pronto || Notification.permission === 'granted')) return;
    const pede = livre && Notification.permission === 'default', recado = pede ? 'pede' : falta();
    if (!pede && localStorage.getItem(VISTO) === recado) return;
    $('cv-t').textContent = pede ? (l ? 'Os avisos pararam neste celular' : 'Receber os avisos neste celular?') : 'Os avisos não estão chegando aqui';
    $('cv-d').textContent = pede ? 'Green e red na hora, e quando o robô precisar de você. Toque em Ligar avisos e depois em Permitir. Dá para desligar quando quiser.' : recado;
    $('cv-sim').hidden = !pede; $('cv-nao').hidden = !pede; $('cv-ok').hidden = pede;
    $('cv-sim').onclick = async () => {
      $('cv-sim').disabled = true;
      const foi = await fazer(() => gravar({ ...quero, ...(l || VEM) }), 'Pronto. Chega mesmo com o app fechado, com o PC ligado.');
      $('cv-sim').disabled = false;
      if (foi) { $('convite').close(); faixa('Avisos ligados neste celular.', true); } else $('cv-d').textContent = $('av-diz').textContent;
    };
    $('cv-nao').onclick = () => { $('convite').close(); localStorage.setItem(LEMBRA, JSON.stringify({ alerta: false, resultado: false })); fazer(() => gravar({ ...quero, alerta: false, resultado: false, ...(temResumo && { resumo: false }) }), 'Avisos desligados.'); };
    $('cv-ok').onclick = () => { localStorage.setItem(VISTO, recado); $('convite').close(); };
    $('convite').showModal();
  }
  async function fazer(fn, certo) {
    if (ocupado) return false;
    ocupado = true; diz('Só um instante...'); desenha();
    let foi = false;
    try { await fn(); foi = true; diz(certo); } catch (e) { diz(e.message, true); }
    ocupado = false; desenha();
    return foi;
  }
  if (!comp) {
    for (const n of ['alerta', 'resultado', 'resumo']) $(`av-${n}`).onchange = (e) => { const novo = { ...quero, [n]: e.target.checked }; fazer(() => gravar(novo), algum(novo) ? 'Pronto. Chega mesmo com o app fechado, com o PC ligado.' : 'Avisos desligados.'); };
    $('av-hora').append(...Array.from({ length: 24 }, (_, h) => new Option(`${String(h).padStart(2, '0')}:00`, h)));
    $('av-hora').onchange = (e) => { const resumoHora = Number(e.target.value); fazer(() => gravar({ ...quero, resumoHora }), `Pronto. Todo dia às ${String(resumoHora).padStart(2, '0')}:00, com o PC ligado.`); };
    $('av-teste').onclick = () => fazer(async () => {
      const manda = () => falar('POST', '/api/v1/avisos/teste', {});
      try { await manda(); } catch (e) { if (e.status !== 410) throw e; await gravar(quero, true); await manda(); }
    }, 'Enviado. Deve aparecer em alguns segundos.');
  }
  return {
    mostrar() { diz(''); desenha(); },
    async conectou() {
      // Uma coisa de cada vez: a conferência não pode desfazer o que a pessoa acabou de escolher.
      if (!da) return void convidar();
      if (ocupado) return;
      ocupado = true;
      if ($('painel').open) desenha();
      try {
        const j = await falar('GET', '/api/v1/avisos');
        if (!j?.chave) throw Object.assign(new Error(), { status: 404 });
        chave = j.chave; velho = false; pronto = true;
        // Já deu a permissão e nunca escolheu: vem ligado.
        const l = lembrado() || (!nat && Notification.permission === 'granted' ? { alerta: true, resultado: true } : null);
        temResumo = typeof j.resumo === 'boolean';
        quero = { alerta: j.alerta, resultado: j.resultado, ...(temResumo && { resumo: j.resumo, resumoHora: j.resumoHora }) };
        // O sistema troca o endereço de tempos em tempos: cada vez que o app abre, confere e conta ao PC.
        if (algum(l) && Notification.permission === 'granted') await gravar(l, !algum(j));
      } catch (e) { if ([403, 404].includes(e.status)) velho = true; }
      ocupado = false;
      if ($('painel').open) desenha();
      convidar();
    },
    // Saiu deste celular: não chega mais nada dele.
    async esquecer(por) {
      pronto = velho = false; chave = ''; quero = { alerta: false, resultado: false };
      if (!da || !lembrado()) return;
      localStorage.removeItem(LEMBRA);
      if (por?.estado === 'ligado') await Promise.race([falar('DELETE', '/api/v1/avisos', null, por).catch(() => {}), new Promise((r) => setTimeout(r, 1500))]);
      await navigator.serviceWorker.ready.then((r) => r.pushManager.getSubscription()).then((s) => s?.unsubscribe()).catch(() => {});
    },
  };
})();

navigator.serviceWorker.addEventListener('message', async (e) => {
  if (e.data?.fe === 'ir') return void ir(e.data.ir);
  if (e.data?.fe !== 'pede') return;
  const { m, u, h, corpo } = e.data, volta = e.ports[0];
  try { const r = await pedir(m, u, h, corpo && new Uint8Array(corpo)); const b = r.corpo.slice().buffer; volta.postMessage({ status: r.status, headers: r.headers, corpo: b }, [b]); } catch (x) { volta.postMessage({ erro: x.message }); }
});
navigator.serviceWorker.startMessages?.();

/* ---------- em outro computador ---------- */
const SAIR = comp ? 'Sair desta conta' : 'Sair deste celular';
if (comp) {
  document.documentElement.classList.add('comp');
  $('entrar-t').textContent = 'Use aqui a conta que está em outro computador.';
  $('onde').innerHTML = 'No outro computador, abra o FasterEnough, clique em <b>Celular e PC</b> (ou <b>Celular</b>) no menu e gere um código. Ele precisa ficar ligado e com o programa aberto.';
  $('painel-t').textContent = 'Este computador';
  $('p-ajuda').textContent = 'Para mudar o que este computador pode fazer, abra essa mesma tela no outro PC.';
  $('p-sair').textContent = SAIR;
  for (const b of document.querySelectorAll('.voltar')) { b.hidden = false; b.onclick = () => comp.voltar(); }
  if (info.novidades.length) {
    const no = (tag, texto) => Object.assign(document.createElement(tag), { textContent: texto });
    for (const v of info.novidades) $('n-lista').append(no('h3', `Versão ${v.versao}`), ...v.itens.flatMap((i) => [no('b', i.titulo), no('p', i.texto)]));
    $('n-fecha').onclick = () => $('novas').close();
    $('novas').addEventListener('close', () => comp.viuNovidades());
    $('novas').showModal();
  }
}

/* ---------- botões ---------- */
const traco = (campo, corta) => campo.addEventListener('input', () => { if (campo.selectionStart !== campo.value.length) return; let s = campo.value.toUpperCase().replace(/[^A-Z0-9]/g, ''); if (corta === 'id') { if (s.length > 2 || s === 'FE') { if (!s.startsWith('FE')) s = `FE${s}`; s = `FE-${s.slice(2, 6)}${s.length > 6 ? `-${s.slice(6, 10)}` : ''}`; } } else s = s.slice(0, 4) + (s.length > 4 ? `-${s.slice(4, 8)}` : ''); if (campo.value.length > (campo.antes || 0)) campo.value = s; campo.antes = campo.value.length; });
traco($('id'), 'id'); traco($('codigo'));
$('id').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); $('codigo').focus(); } });
$('form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const b = $('ok');
  if (b.disabled) return;
  b.disabled = true; b.textContent = 'Entrando...'; $('erro').textContent = '';
  try {
    if (comp && lerId($('id').value) && lerId($('id').value) === await comp.meuId()) throw new Error('Este é o ID deste computador. Use o ID que aparece no outro.');
    const c = await parear({ cfg, id: $('id').value, codigo: $('codigo').value, nome: info ? `Computador ${info.nome}` : nat?.modelo() || (iphone ? 'iPhone' : /Android/.test(navigator.userAgent) ? 'Android' : 'Navegador') });
    await salvarConta(c);
    $('codigo').value = '';
    document.activeElement?.blur();
    usar(c);
  } catch (x) { $('erro').textContent = x.message; }
  b.disabled = false; b.textContent = 'Entrar';
});
$('tentar').onclick = async () => { const t = tunel; await t.desligar(); if (tunel === t) { t.apertos = 0; t.ligar(); } };
$('outro').onclick = () => sair();
$('p-fecha').onclick = () => $('painel').close();
$('p-sair').onclick = () => { if ($('p-sair').dataset.certeza) return sair(); $('p-sair').dataset.certeza = 1; $('p-sair').textContent = comp ? 'Clique de novo para sair' : 'Toque de novo para sair'; setTimeout(() => { delete $('p-sair').dataset.certeza; $('p-sair').textContent = SAIR; }, 4000); };

// Com o app fora da tela, a conexão descansa e volta na hora em que ele é aberto.
document.addEventListener('visibilitychange', () => { clearTimeout(dormir); if (!tunel) return; if (document.hidden) dormir = setTimeout(() => tunel?.desligar(), 45000); else tunel.ligar(); });
addEventListener('online', () => { if (tunel?.ativo && !tunel.canal.no) { tunel.canal.tentativa = 0; tunel.canal.abre(); } });

$('instalar').hidden = !(iphone && !instalado);
await navigator.serviceWorker.register('/sw.js', { scope: '/' });
await navigator.serviceWorker.ready;
if (!navigator.serviceWorker.controller) await new Promise((ok) => { navigator.serviceWorker.addEventListener('controllerchange', ok, { once: true }); setTimeout(ok, 3000); });
const tem = await lerConta();
if (tem) usar(tem); else mostrar('entrar');
