// Conversa cifrada entre o PC e o celular. O mesmo arquivo roda nos dois lados (aqui e em celular/web/_fe/tunel.mjs).
// O servidor do meio (Supabase Realtime) só repassa pacotes: ele não tem a chave e não consegue ler nem mudar nada.
const S = globalThis.crypto.subtle;
const enc = new TextEncoder();
const dec = new TextDecoder();
export const bytes = (t) => enc.encode(t);
export const aleatorio = (n) => globalThis.crypto.getRandomValues(new Uint8Array(n));
export function b64(u) { let s = ''; for (let i = 0; i < u.length; i += 32768) s += String.fromCharCode(...u.subarray(i, i + 32768)); return btoa(s); }
export const deB64 = (t) => Uint8Array.from(atob(t), (c) => c.charCodeAt(0));
const hex = (u) => [...u].map((b) => b.toString(16).padStart(2, '0')).join('');
export function junta(...partes) { const l = partes.map((p) => (typeof p === 'string' ? enc.encode(p) : p)); const r = new Uint8Array(l.reduce((s, p) => s + p.length, 0)); let i = 0; for (const p of l) { r.set(p, i); i += p.length; } return r; }

/* ---------- ID e código ---------- */

// Sem 0, O, 1, I e L, que se confundem na tela.
const LETRAS = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
export function sorteio(n) { let s = ''; while (s.length < n) for (const b of aleatorio(n * 2)) if (b < 248 && s.length < n) s += LETRAS[b % 31]; return s; }
export const novoId = () => { const s = sorteio(8); return `FE-${s.slice(0, 4)}-${s.slice(4)}`; };
const limpo = (t) => String(t || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
// Aceita o ID escrito de qualquer jeito: "fe7k3m9qxt", "7K3M 9QXT"...
export function lerId(t) { let s = limpo(t); if (s.length === 10 && s.startsWith('FE')) s = s.slice(2); return /^[2-9A-HJKMNP-Z]{8}$/.test(s) ? `FE-${s.slice(0, 4)}-${s.slice(4)}` : null; }
export function lerCodigo(t) { const s = limpo(t); return /^[2-9A-HJKMNP-Z]{8}$/.test(s) ? s : null; }

/* ---------- chaves ---------- */

const importa = (bruto, alg, usos) => S.importKey('raw', bruto, alg, false, usos);
export async function hmac(chave, ...partes) {
  const k = chave instanceof Uint8Array ? await importa(chave, { name: 'HMAC', hash: 'SHA-256' }, ['sign']) : chave;
  return new Uint8Array(await S.sign('HMAC', k, junta(...partes)));
}
export function iguais(a, b) { if (!a || !b || a.length !== b.length) return false; let d = 0; for (let i = 0; i < a.length; i++) d |= a[i] ^ b[i]; return d === 0; }
async function deriva(chave, sal, info, n) {
  const k = chave instanceof Uint8Array ? await importa(chave, 'HKDF', ['deriveBits']) : chave;
  return new Uint8Array(await S.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt: sal, info: bytes(info) }, k, n * 8));
}
const aes = (bruto) => importa(bruto, 'AES-GCM', ['encrypt', 'decrypt']);

export const canalDoId = async (id) => `fe-par-${hex(new Uint8Array(await S.digest('SHA-256', bytes(`fasterenough|parear|${id}`)))).slice(0, 40)}`;
// O que cada lado guarda de um aparelho: duas chaves que o navegador não deixa ler de volta, e o canal só dele.
export async function chavesDoAparelho(kd) {
  const mac = await importa(kd, { name: 'HMAC', hash: 'SHA-256' }, ['sign']);
  return { mac, raiz: await importa(kd, 'HKDF', ['deriveBits']), canal: `fe-ap-${hex(await hmac(mac, 'canal')).slice(0, 40)}` };
}

// Troca de chaves do primeiro encontro. O código entra na conta, então quem só sabe o ID não passa.
export async function parDeChaves() { const p = await S.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, false, ['deriveBits']); return { priv: p.privateKey, pub: new Uint8Array(await S.exportKey('raw', p.publicKey)) }; }
export async function salDoCodigo(codigo, id) {
  const k = await importa(bytes(codigo), 'PBKDF2', ['deriveBits']);
  return new Uint8Array(await S.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: bytes(`fasterenough|${id}`), iterations: 600000 }, k, 256));
}
export async function segredoDoPar({ priv, deles, sal, id, pubFone, pubPc }) {
  const outra = await S.importKey('raw', deles, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const z = new Uint8Array(await S.deriveBits({ name: 'ECDH', public: outra }, priv, 256));
  const info = `par|${id}|${b64(pubFone)}|${b64(pubPc)}`;
  const r = await deriva(z, sal, info, 96);
  return { kmac: r.slice(0, 32), kd: r.slice(32, 64), kcx: await aes(r.slice(64, 96)) };
}
export async function fechar(kcx, obj) { const iv = aleatorio(12); return b64(junta(iv, new Uint8Array(await S.encrypt({ name: 'AES-GCM', iv }, kcx, bytes(JSON.stringify(obj)))))); }
export async function abrir(kcx, t) { const u = deB64(t); return JSON.parse(dec.decode(await S.decrypt({ name: 'AES-GCM', iv: u.subarray(0, 12) }, kcx, u.subarray(12)))); }

// Chaves novas a cada conexão: pacote gravado de uma conexão antiga não abre na seguinte.
export async function chavesDaSessao(raiz, nf, np) {
  const r = await deriva(raiz, junta(nf, np), 'sessao', 64);
  return { foneParaPc: await aes(r.slice(0, 32)), pcParaFone: await aes(r.slice(32)) };
}

/* ---------- pacotes ---------- */

const temGzip = typeof CompressionStream !== 'undefined';
const passa = async (u, fluxo) => new Uint8Array(await new Response(new Blob([u]).stream().pipeThrough(fluxo)).arrayBuffer());
const PEDACO = 140 * 1024; // cifrado e em base64 fica abaixo do limite de 256 KB do servidor
const TETO = 60 * 1024 * 1024;

// Várias mensagens curtas viajam no mesmo pacote, para gastar menos do limite do servidor.
function empacota(lista) {
  const partes = [];
  for (const [cab, corpo] of lista) { const j = bytes(JSON.stringify(cab)); const c = corpo || new Uint8Array(); const t = new Uint8Array(8); const v = new DataView(t.buffer); v.setUint32(0, j.length); v.setUint32(4, c.length); partes.push(t, j, c); }
  return junta(...partes);
}
function* desempacota(u) {
  const v = new DataView(u.buffer, u.byteOffset, u.byteLength);
  for (let i = 0; i < u.length;) { const j = v.getUint32(i), c = v.getUint32(i + 4); i += 8; if (i + j + c > u.length) throw new Error('pacote quebrado'); yield [JSON.parse(dec.decode(u.subarray(i, i + j))), u.slice(i + j, i + j + c)]; i += j + c; }
}

export class Sessao {
  constructor({ canal, topico, envia, recebe, aoReceber, intervalo = 15 }) {
    Object.assign(this, { canal, topico, envia, recebe, aoReceber, intervalo, seq: 0, msg: 0, maior: 0, vistos: new Set(), partes: new Map(), fila: [], saindo: null, espera: null, fim: false, enviados: 0 });
  }

  mandar(cab, corpo) {
    if (this.fim) return;
    this.fila.push([cab, corpo]);
    this.espera ||= setTimeout(() => { this.espera = null; const l = this.fila; this.fila = []; this.saindo = (this.saindo || Promise.resolve()).then(() => this.descarrega(l)).catch(() => {}); }, 12);
  }

  async descarrega(lista) {
    let u = empacota(lista), g = 0;
    if (temGzip && u.length > 400) { const z = await passa(u, new CompressionStream('gzip')); if (z.length < u.length * 0.95) { u = z; g = 1; } }
    const total = Math.max(1, Math.ceil(u.length / PEDACO)), id = ++this.msg;
    for (let i = 0; i < total && !this.fim; i++) {
      const cab = new Uint8Array(9), v = new DataView(cab.buffer);
      cab[0] = g; v.setUint32(1, id); v.setUint16(5, i); v.setUint16(7, total);
      const n = ++this.seq, iv = new Uint8Array(12);
      new DataView(iv.buffer).setBigUint64(4, BigInt(n));
      const cx = new Uint8Array(await S.encrypt({ name: 'AES-GCM', iv }, this.envia, junta(cab, u.subarray(i * PEDACO, (i + 1) * PEDACO))));
      this.canal.mandar(this.topico, { n, d: b64(cx) });
      this.enviados++;
      if (this.intervalo) await new Promise((r) => setTimeout(r, this.intervalo));
    }
  }

  // Devolve true só quando o pacote abre com a chave desta conexão e nunca foi visto.
  // Um de cada vez, na ordem em que chegaram.
  chegou(p) { const r = (this.entrada || Promise.resolve()).then(() => this.le(p)); this.entrada = r.catch(() => {}); return r; }

  async le(p) {
    if (this.fim || !Number.isSafeInteger(p?.n) || p.n < 1 || typeof p.d !== 'string') return false;
    if (this.vistos.has(p.n) || p.n <= this.maior - 2000) return false;
    const iv = new Uint8Array(12);
    new DataView(iv.buffer).setBigUint64(4, BigInt(p.n));
    let u;
    try { u = new Uint8Array(await S.decrypt({ name: 'AES-GCM', iv }, this.recebe, deB64(p.d))); } catch { return false; }
    if (this.fim) return false;
    this.vistos.add(p.n);
    this.maior = Math.max(this.maior, p.n);
    if (this.vistos.size > 3000) for (const n of this.vistos) if (n <= this.maior - 2000) this.vistos.delete(n);
    this.em = Date.now();
    const v = new DataView(u.buffer), id = v.getUint32(1), i = v.getUint16(5), total = v.getUint16(7);
    let tudo = u.subarray(9);
    if (total > 1) {
      for (const [k, m] of this.partes) if (Date.now() - m.em > 60000) this.partes.delete(k);
      const m = this.partes.get(id) || { em: 0, tem: 0, tam: 0, l: [] };
      this.partes.set(id, m);
      m.em = Date.now(); m.l[i] = tudo; m.tem++; m.tam += tudo.length;
      if (m.tam > TETO) { this.partes.delete(id); return true; }
      if (m.tem < total) return true;
      this.partes.delete(id);
      tudo = junta(...m.l);
    }
    if (u[0] & 1) tudo = await passa(tudo, new DecompressionStream('gzip'));
    if (this.fim) return false;
    for (const [cab, corpo] of desempacota(tudo)) this.aoReceber(cab, corpo);
    return true;
  }

  // Espera o que já estava na fila sair antes de fechar.
  async encerrar() { while (this.espera) await new Promise((r) => setTimeout(r, 5)); await this.saindo; this.fim = true; }
  cortar() { this.fim = true; clearTimeout(this.espera); }
}

/* ---------- servidor do meio ---------- */

export class Canal {
  constructor({ url, key, WS = globalThis.WebSocket, aoMudar = () => {} }) {
    Object.assign(this, { WS, aoMudar, topicos: new Map(), ws: null, no: false, vivo: false, tentativa: 0, ref: 0, erro: null });
    this.endereco = `${url.replace(/^http/, 'ws')}/realtime/v1/websocket?apikey=${encodeURIComponent(key)}&vsn=1.0.0`;
  }

  ligar() { if (!this.vivo) { this.vivo = true; this.tentativa = 0; this.abre(); } return this; }

  abre() {
    clearTimeout(this.volta);
    if (!this.vivo) return;
    const ws = new this.WS(this.endereco);
    this.ws = ws;
    this.sinal = Date.now();
    const prazo = setTimeout(() => this.caiu(ws), 12000);
    ws.onopen = () => {
      if (ws !== this.ws) return;
      clearTimeout(prazo);
      this.no = true; this.tentativa = 0; this.sinal = Date.now();
      for (const t of this.topicos.keys()) this.entra(t);
      this.bate = setInterval(() => { if (Date.now() - this.sinal > 50000) return this.caiu(ws); this.manda({ topic: 'phoenix', event: 'heartbeat', payload: {}, ref: String(++this.ref) }); }, 20000);
      this.bate.unref?.();
      this.aoMudar();
    };
    ws.onmessage = (e) => {
      if (ws !== this.ws) return;
      this.sinal = Date.now();
      let m; try { m = JSON.parse(e.data); } catch { return; }
      const nome = String(m.topic || '').replace(/^realtime:/, ''), t = this.topicos.get(nome);
      if (!t) return;
      if (m.event === 'phx_reply' && m.ref === t.ref) {
        t.dentro = m.payload?.status === 'ok';
        if (t.dentro) { this.erro = null; t.aoEntrar?.(); } else { this.erro = 'recusado'; this.denovo(nome); }
        this.aoMudar();
      } else if (m.event === 'broadcast') { try { Promise.resolve(t.aoReceber(m.payload?.payload)).catch(() => {}); } catch { /* pacote estranho */ } }
      else if ((m.event === 'phx_error' || m.event === 'phx_close') && (!m.ref || m.ref === t.join)) { t.dentro = false; this.aoMudar(); this.denovo(nome); }
    };
    ws.onclose = ws.onerror = () => { clearTimeout(prazo); this.caiu(ws); };
  }

  denovo(nome) { const t = this.topicos.get(nome); if (!t || t.volta) return; t.volta = setTimeout(() => { t.volta = null; if (this.no && this.topicos.has(nome) && !t.dentro) this.entra(nome); }, 5000); t.volta.unref?.(); }

  caiu(ws) {
    if (ws !== this.ws) return;
    this.ws = null; this.no = false;
    clearInterval(this.bate);
    try { ws.close(); } catch { /* já fechado */ }
    for (const t of this.topicos.values()) t.dentro = false;
    this.aoMudar();
    if (!this.vivo) return;
    this.volta = setTimeout(() => this.abre(), Math.min(30000, 1000 * 2 ** this.tentativa++) * (0.7 + Math.random() * 0.6));
  }

  manda(m) { if (this.ws?.readyState === 1) this.ws.send(JSON.stringify(m)); }
  entra(nome) { const t = this.topicos.get(nome); t.ref = t.join = String(++this.ref); this.manda({ topic: `realtime:${nome}`, event: 'phx_join', payload: { config: { broadcast: { self: false, ack: false }, presence: { enabled: false }, private: false } }, ref: t.ref, join_ref: t.join }); }

  escutar(nome, aoReceber, aoEntrar) { if (this.topicos.has(nome)) this.largar(nome); this.topicos.set(nome, { aoReceber, aoEntrar, dentro: false }); if (this.no) this.entra(nome); }
  largar(nome) { const t = this.topicos.get(nome); if (!t) return; clearTimeout(t.volta); this.topicos.delete(nome); if (this.no) this.manda({ topic: `realtime:${nome}`, event: 'phx_leave', payload: {}, ref: String(++this.ref), join_ref: t.join }); }
  dentro(nome) { return !!this.topicos.get(nome)?.dentro; }
  mandar(nome, payload) { const t = this.topicos.get(nome); if (t?.dentro) this.manda({ topic: `realtime:${nome}`, event: 'broadcast', payload: { type: 'broadcast', event: 'm', payload }, ref: String(++this.ref), join_ref: t.join }); }

  desligar() { this.vivo = false; clearTimeout(this.volta); const ws = this.ws; if (ws) this.caiu(ws); }
}
