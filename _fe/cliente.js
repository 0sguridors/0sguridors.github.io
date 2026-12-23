// Lado do celular: entra com ID e código, guarda a chave e leva os pedidos da tela até o PC.
import { Canal, Sessao, abrir, aleatorio, b64, canalDoId, chavesDaSessao, chavesDoAparelho, deB64, fechar, hmac, iguais, lerCodigo, lerId, parDeChaves, salDoCodigo, segredoDoPar } from './tunel.js';

const dorme = (ms) => new Promise((r) => setTimeout(r, ms));

export async function parear({ cfg, id: idEscrito, codigo: codigoEscrito, nome, WS, espera = 12000 }) {
  const id = lerId(idEscrito), codigo = lerCodigo(codigoEscrito);
  if (!id) throw new Error('Confira o ID. Ele é assim: FE-7K3M-9QXT.');
  if (!codigo) throw new Error('Confira o código. São 8 letras e números.');
  const canal = new Canal({ ...cfg, ...(WS ? { WS } : {}) });
  const topico = await canalDoId(id), s = b64(aleatorio(12)), meu = await parDeChaves(), sal = await salDoCodigo(codigo, id);
  let relogio;
  try {
    return await new Promise((ok, erro) => {
      let seg, fase = 0;
      relogio = setTimeout(() => erro(new Error(!canal.no ? 'Sem internet no celular. Confira e tente de novo.' : 'O PC não respondeu. Confira o ID e se o código ainda está aberto na tela do PC.')), espera);
      const oi = async () => { for (let i = 0; i < 3 && !fase; i++) { canal.mandar(topico, { t: 'oi', s, pub: b64(meu.pub) }); await dorme(3000); } };
      canal.escutar(topico, async (p) => {
        if (p?.s !== s) return;
        try {
          if (p.t === 'pc' && !fase) {
            fase = 1;
            const pubPc = deB64(p.pub);
            seg = await segredoDoPar({ priv: meu.priv, deles: pubPc, sal, id, pubFone: meu.pub, pubPc });
            canal.mandar(topico, { t: 'prova', s, mac: b64(await hmac(seg.kmac, 'fone')), cx: await fechar(seg.kcx, { nome }) });
          } else if (p.t === 'nao' && fase === 1) erro(new Error('Código errado. Olhe de novo na tela do PC.'));
          else if (p.t === 'ok' && fase === 1) {
            if (!iguais(await hmac(seg.kmac, 'pc'), deB64(p.mac))) return erro(new Error('Não consegui confirmar que é o seu PC. Gere outro código e tente de novo.'));
            fase = 2;
            const { pc } = await abrir(seg.kcx, p.cx);
            ok({ id, pc, ...(await chavesDoAparelho(seg.kd)) });
          }
        } catch (e) { erro(e); }
      }, oi);
      canal.ligar();
    });
  } finally { clearTimeout(relogio); setTimeout(() => canal.desligar(), 300); }
}

export class Tunel {
  constructor({ cfg, conta, WS, aoMudar = () => {}, aoSair = () => {}, aoConectar = async () => {}, prazo = 45000 }) {
    Object.assign(this, { conta, aoMudar, aoSair, aoConectar, prazo, estado: 'conectando', pedidos: new Map(), n: 0, enviadas: 0, andando: 0, fila: [] });
    this.canal = new Canal({ ...cfg, ...(WS ? { WS } : {}), aoMudar: () => { if (!this.canal.no && this.ativo) this.perdeu('sem internet'); } });
  }

  ligar() {
    if (this.ativo) return;
    this.ativo = true;
    this.muda('conectando');
    this.canal.escutar(this.conta.canal, (p) => this.pacote(p), () => this.aperta());
    this.canal.ligar();
    this.pulso = setInterval(() => this.vigia(), 5000);
  }

  async desligar(motivo = 'pausa') {
    if (!this.ativo) return;
    this.ativo = false;
    clearInterval(this.pulso); clearTimeout(this.denovo);
    const s = this.sessao;
    this.sessao = null;
    this.solta('O celular desconectou do PC.');
    if (s) { s.mandar({ t: 'tchau' }); await Promise.race([s.encerrar(), dorme(500)]); }
    if (!this.ativo) this.canal.desligar();
    this.muda(motivo);
  }

  muda(e) { if (this.estado === e) return; this.estado = e; this.aoMudar(e); }
  solta(erro) { for (const p of this.pedidos.values()) p.falha(new Error(erro)); this.pedidos.clear(); }
  perdeu(e) { this.sessao?.cortar(); this.sessao = null; this.nova = null; this.solta('A conexão com o PC caiu. Confira no app antes de repetir.'); this.muda(e); }

  // Aperto de mão: cada conexão começa com números novos dos dois lados.
  async aperta() {
    clearTimeout(this.denovo);
    if (!this.ativo || this.sessao) return;
    this.apertos = (this.apertos || 0) + 1;
    const nf = aleatorio(16);
    this.nf = b64(nf);
    this.canal.mandar(this.conta.canal, { t: 'a', nf: this.nf, mac: b64(await hmac(this.conta.mac, 'a', nf)) });
    if (this.apertos > 2) this.muda('pc fora');
    this.denovo = setTimeout(() => this.aperta(), Math.min(15000, 2500 * this.apertos));
  }

  async pacote(p) {
    if (p?.t === 'b') {
      if (p.nf !== this.nf || this.sessao) return;
      const nf = deB64(p.nf), np = deB64(p.np);
      if (!iguais(await hmac(this.conta.mac, 'b', nf, np), deB64(p.mac)) || this.nf !== p.nf || !this.ativo) return;
      this.nf = null;
      clearTimeout(this.denovo);
      const k = await chavesDaSessao(this.conta.raiz, nf, np);
      const s = this.nova = this.sessao = new Sessao({ canal: this.canal, topico: this.conta.canal, envia: k.foneParaPc, recebe: k.pcParaFone, aoReceber: (cab, corpo) => this.chegou(s, cab, corpo) });
      s.em = Date.now();
      s.mandar({ t: 'oi' });
      return;
    }
    if (p?.d) await this.sessao?.chegou(p);
  }

  async chegou(s, cab, corpo) {
    if (this.sessao !== s) return;
    const p = this.pedidos.get(cab.i);
    if (cab.t === 'oi') { this.apertos = 0; this.modo = cab.modo; this.versao = cab.versao; if (cab.pc) this.pc = cab.pc; await this.aoConectar(cab); if (this.sessao === s) this.muda('ligado'); }
    else if (cab.t === 'modo') { this.modo = cab.modo; this.aoMudar(this.estado); }
    else if (cab.t === 'removido') { await this.desligar('removido'); this.aoSair(); }
    else if (cab.t === 'res') p?.res(cab, corpo);
    else if (cab.t === 'par') p?.par?.(corpo);
    else if (cab.t === 'fim') p?.fim?.();
  }

  vigia() {
    const s = this.sessao;
    if (!s) return;
    const calado = Date.now() - s.em;
    if (calado > 25000 && !s.ping) { s.ping = Date.now(); s.mandar({ t: 'ping' }); }
    else if (s.ping && calado < 25000) s.ping = 0;
    else if (s.ping && Date.now() - s.ping > 12000) { this.perdeu('pc fora'); this.apertos = 1; this.aperta(); }
  }

  // Até 24 pedidos de cada vez; o resto espera a vez. A primeira abertura pede uns 60 arquivos juntos e o PC recusa mais de 40.
  async pedir(metodo, caminho, headers, corpo, op = {}) {
    if (op.fluxo) return this.enviar(metodo, caminho, headers, corpo, op);
    if (this.andando >= 24) await new Promise((ok) => this.fila.push(ok)); else this.andando++;
    try { return await this.enviar(metodo, caminho, headers, corpo, op); } finally { const p = this.fila.shift(); if (p) p(); else this.andando--; }
  }

  // Resposta inteira: { status, headers, corpo }. Com "fluxo", chama "pedaco" a cada parte até acabar.
  enviar(metodo, caminho, headers = {}, corpo = null, { sinal, fluxo } = {}) {
    return new Promise((ok, erro) => {
      const s = this.sessao;
      if (!s || this.estado !== 'ligado') return erro(new Error('Sem conexão com o PC agora.'));
      if (sinal?.aborted) return erro(new DOMException('cancelado', 'AbortError'));
      const i = ++this.n;
      const limpa = () => { clearTimeout(t); this.pedidos.delete(i); sinal?.removeEventListener('abort', corta); };
      const corta = () => { limpa(); this.sessao?.mandar({ t: 'larga', i }); erro(new DOMException('cancelado', 'AbortError')); fluxo?.fim?.(); };
      const demora = metodo === 'GET' ? this.prazo : 180000;
      const t = setTimeout(() => { limpa(); s.mandar({ t: 'larga', i }); erro(new Error('O PC demorou para responder. Confira no app antes de repetir.')); }, demora);
      sinal?.addEventListener('abort', corta);
      this.pedidos.set(i, {
        falha: (e) => { limpa(); erro(e); fluxo?.fim?.(); },
        res: (cab, dados) => { clearTimeout(t); if (!cab.fluxo) limpa(); ok({ status: cab.s, headers: cab.h || {}, corpo: dados }); },
        par: (dados) => fluxo?.pedaco?.(dados),
        fim: () => { limpa(); fluxo?.fim?.(); },
      });
      this.enviadas++;
      s.mandar({ t: 'pede', i, m: metodo, u: caminho, h: headers }, corpo);
    });
  }
}
