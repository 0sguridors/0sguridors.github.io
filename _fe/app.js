// App do celular: tela de entrada, conexão com o PC e a tela do programa dentro do quadro.
import { Tunel, parear } from './cliente.js';

const $ = (s) => document.getElementById(s);
const nat = window.FEAndroid;
const cfg = await (await fetch('/_fe/servidor.json')).json();
const iphone = /iPhone|iPad|iPod/.test(navigator.userAgent);
const instalado = matchMedia('(display-mode: standalone)').matches || navigator.standalone;

/* ---------- a chave fica guardada no celular e o navegador não deixa ninguém ler de volta ---------- */
const banco = new Promise((ok, erro) => { const r = indexedDB.open('fasterenough', 1); r.onupgradeneeded = () => r.result.createObjectStore('conta'); r.onsuccess = () => ok(r.result); r.onerror = () => erro(r.error); });
const guarda = async (modo, fn) => { const t = (await banco).transaction('conta', modo), r = fn(t.objectStore('conta')); return new Promise((ok, erro) => { t.oncomplete = () => ok(r.result); t.onerror = () => erro(t.error); }); };
const lerConta = () => guarda('readonly', (s) => s.get('eu'));
const salvarConta = (c) => guarda('readwrite', (s) => s.put(c, 'eu'));
const apagarConta = () => guarda('readwrite', (s) => s.delete('eu'));

let conta = null, tunel = null, aberta = false, esperando = [], dormir = null, sumir = null;

// iPhone: altura do relógio, quando a página passa por trás dele. Zero nos outros casos.
const topo = () => parseFloat(getComputedStyle($('topo')).paddingTop) || 0;
new ResizeObserver(() => document.documentElement.classList.toggle('sob', topo() > 0)).observe($('topo'));

function mostrar(qual) { document.documentElement.classList.toggle('dentro', qual === 'tela'); for (const n of ['entrar', 'espera', 'tela']) $(n).hidden = n !== qual; if (qual !== 'tela') $('faixa').hidden = true; }
function espera(titulo, detalhe = '', botoes = false) { mostrar('espera'); $('espera-t').textContent = titulo; $('espera-d').textContent = detalhe; $('tentar').hidden = $('outro').hidden = !botoes; }
function faixa(t, bom) { clearTimeout(sumir); $('faixa').textContent = t || ''; $('faixa').className = bom ? 'bom' : ''; $('faixa').hidden = !t; if (bom) sumir = setTimeout(situacao, 3000); }

const FORA = ['Seu PC não respondeu', 'Confira se ele está ligado, com internet, com o FasterEnough aberto e o acesso pelo celular ligado. Se este celular foi removido no PC, toque em “Entrar com outro ID” e use um código novo.'];
function situacao() {
  if (!conta) return;
  const e = tunel.estado;
  if (!aberta) {
    if (e === 'sem internet') espera('Sem internet no celular', 'Assim que ela voltar, eu conecto sozinho.', true);
    else if (e === 'pc fora') espera(...FORA, true);
    else espera('Conectando ao seu PC...');
  } else faixa(e === 'ligado' ? '' : e === 'sem internet' ? 'Sem internet. O que está na tela pode estar atrasado.' : e === 'pc fora' ? 'Seu PC não está respondendo. O que está na tela pode estar atrasado.' : 'Reconectando ao PC...');
}

// Programa do PC atualizado: joga fora as telas guardadas e abre as novas.
async function conectou({ versao, pc }) {
  const meta = await caches.open('fe-meta'), antes = await (await meta.match('/versao'))?.text();
  if (antes !== versao) {
    await meta.put('/versao', new Response(versao));
    for (const k of await caches.keys()) if (k.startsWith('fe-pc-') && k !== `fe-pc-${versao}`) await caches.delete(k);
  }
  if (pc && pc !== conta.pc) { conta.pc = pc; await salvarConta(conta); }
  if (!aberta || (antes && antes !== versao)) setTimeout(abrirTela);
}

function abrirTela() {
  if (!conta) return;
  aberta = true;
  mostrar('tela');
  const t = $('tela');
  if (t.src) t.contentWindow.location.reload(); else t.src = '/';
  situacao();
}

function usar(c) {
  conta = c;
  tunel = new Tunel({ cfg, conta: c, aoConectar: conectou, aoSair: () => sair('Este celular foi removido no PC. Para voltar, peça um código novo lá.'), aoMudar: (e) => { situacao(); if (e === 'ligado') { const l = esperando; esperando = []; l.forEach((f) => f()); if (aberta) $('tela').contentWindow.feVoltou?.(); } } });
  situacao();
  tunel.ligar();
}

async function sair(aviso = '') {
  const t = tunel;
  conta = null; tunel = null; aberta = false;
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
  pedir,
  quandoLigar: (f) => { if (tunel?.estado === 'ligado') f(); else esperando.push(f); },
  aviso: (t) => faixa(t, true),
  painel: () => { if (!conta) return; $('p-id').textContent = conta.id; $('p-pc').textContent = conta.pc || 'Seu PC'; $('p-modo').textContent = tunel.modo === 'ver' ? 'Só ver' : 'Ver e mexer'; $('painel').showModal(); },
};

navigator.serviceWorker.addEventListener('message', async (e) => {
  if (e.data?.fe !== 'pede') return;
  const { m, u, h, corpo } = e.data, volta = e.ports[0];
  try { const r = await pedir(m, u, h, corpo && new Uint8Array(corpo)); const b = r.corpo.slice().buffer; volta.postMessage({ status: r.status, headers: r.headers, corpo: b }, [b]); } catch (x) { volta.postMessage({ erro: x.message }); }
});
navigator.serviceWorker.startMessages?.();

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
    const c = await parear({ cfg, id: $('id').value, codigo: $('codigo').value, nome: nat?.modelo() || (iphone ? 'iPhone' : /Android/.test(navigator.userAgent) ? 'Android' : 'Navegador') });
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
$('p-sair').onclick = () => { if ($('p-sair').dataset.certeza) return sair(); $('p-sair').dataset.certeza = 1; $('p-sair').textContent = 'Toque de novo para sair'; setTimeout(() => { delete $('p-sair').dataset.certeza; $('p-sair').textContent = 'Sair deste celular'; }, 4000); };

// Com o app fora da tela, a conexão descansa e volta na hora em que ele é aberto.
document.addEventListener('visibilitychange', () => { clearTimeout(dormir); if (!tunel) return; if (document.hidden) dormir = setTimeout(() => tunel?.desligar(), 45000); else tunel.ligar(); });
addEventListener('online', () => { if (tunel?.ativo && !tunel.canal.no) { tunel.canal.tentativa = 0; tunel.canal.abre(); } });

$('instalar').hidden = !(iphone && !instalado);
await navigator.serviceWorker.register('/sw.js', { scope: '/' });
await navigator.serviceWorker.ready;
if (!navigator.serviceWorker.controller) await new Promise((ok) => { navigator.serviceWorker.addEventListener('controllerchange', ok, { once: true }); setTimeout(ok, 3000); });
const tem = await lerConta();
if (tem) usar(tem); else mostrar('entrar');
