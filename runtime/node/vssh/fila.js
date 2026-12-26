'use strict';

// A fila de processamento: delegar um container ao cluster. O par de `vssh/fila.py`.
//
// O app declara `recursos.fila: true` no manifesto e recebe do portal, a cada subida,
// `VSSH_PORTAL_URL` e `VSSH_PORTAL_TOKEN`. É com esse par que tudo aqui fala com `/api/fila/*`.
// Sem ele, `disponivel()` diz o motivo e `submeter()` rejeita com `ErroDaFila`.
//
//   const { fila } = require('vssh');
//   const id = await fila.submeter({ imagem: 'ghcr.io/colabhd/ffmpeg:7', comando: ['ffmpeg', ...],
//     entradas: { 'v.mp4': '/home/ana/v.mp4' }, saidas: ['v.webm'], gpu: { quantidade: 1 } });
//   const final = await fila.acompanhar(id, (evento, job) => console.log(evento, job.estado));
//   if (final.estado === 'concluido') await fila.baixar(id, '/home/ana/saida');
//
// Estados: `declarado`, `enviado`, `na_fila`, `rodando`, e os finais `concluido`, `falhou`
// (`motivo`: `prazo`, `imagem`, `memoria`, `espera`, `entrada:<nome>`, `codigo:<n>`, `sumiu`) e
// `cancelado`.
//
// O Job do cluster ignora o ENTRYPOINT da imagem, e por isso o `comando` vai inteiro; a imagem
// precisa de bash e de curl ou python3. O comando roda num diretório com `entradas/` e `saidas/`.
//
// Um trabalho que imprime linhas de `vssh/progresso` no stdout tem o progresso lido pelo portal:
// o `aoEvento` de `acompanhar` recebe `progresso` com o job, e `job.progresso` traz `feito`,
// `total` e `etapa`. Quem já baixou as saídas chama `remover` para o dado sair do S3 na hora.
//
// Um app que baixa da internet pede a vez antes de começar, porque a saída do servidor é uma só. Ele
// renova o pedido a cada poucos segundos, enquanto espera e enquanto baixa, e o solta no fim:
//
//   let v = await fila.pedirVezDeBaixar('t1', 600_000_000);
//   while (!v.vaga) { await pausa(5000); v = await fila.baterVezDeBaixar(v.id); }
//   ...                                        // baixa, chamando baterVezDeBaixar a cada 15 s
//   await fila.soltarVezDeBaixar(v.id);

const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const https = require('node:https');
const { relerCredencial } = require('./app.js');

// Os tempos são de silêncio no socket, e não de duração: um envio de gigabytes anda enquanto os
// bytes andam, e para quando o outro lado fica mudo por esse tanto. O SSE do portal manda um
// comentário a cada 15 s, e quatro batidas perdidas dizem que a conexão morreu sem avisar. `pausa`
// é o intervalo entre duas tentativas de voltar a seguir um job quando o portal não responde.
const TEMPOS = { http: 60_000, sse: 60_000, pausa: 5_000 };

class ErroDaFila extends Error {
  constructor(status, mensagem, extra = {}) { super(mensagem); this.status = status; this.mensagem = mensagem; this.extra = extra; }
}

function credencial(env = process.env) {
  const url = (env.VSSH_PORTAL_URL || '').replace(/\/+$/, '');
  const token = env.VSSH_PORTAL_TOKEN || '';
  return url && token ? { url, token } : null;
}

function modulo(url) { return url.startsWith('https:') ? https : http; }

/**
 * O corpo de um erro que não veio em JSON, quando ele serve de mensagem. A página de erro de quem
 * fica na frente do portal é HTML, e o motivo de um trabalho vai para uma notificação.
 */
function textoCurto(texto) {
  const t = texto.trim();
  return t.startsWith('<') ? '' : t.slice(0, 300);
}

/** Um pedido ao portal. Com `stream`, resolve com a resposta crua (para SSE). */
// O SDK se apresenta pelo nome, como o de Python: o portal fica atrás do Cloudflare, e a regra de
// bots dele julga pelo User-Agent. O Node não manda nenhum, e passa; o nome diz no log quem chamou.
const AGENTE = 'vssh-sdk-fila/node';

// Um 401 relê a credencial do `env` do app (`app.relerCredencial`), e com uma credencial nova o
// pedido vai mais uma vez.
function pedir(metodo, rota, opcoes = {}) {
  return pedirUmaVez(metodo, rota, opcoes).catch((e) => {
    if (e.status !== 401 || !relerCredencial(opcoes.env || process.env)) throw e;
    return pedirUmaVez(metodo, rota, opcoes);
  });
}

function pedirUmaVez(metodo, rota, { corpo, env, stream = false } = {}) {
  const cred = credencial(env);
  if (!cred) return Promise.reject(new ErroDaFila(0, 'o app não tem credencial da fila: declare recursos.fila no manifesto e reinicie o app'));
  const dados = corpo === undefined ? null : Buffer.from(JSON.stringify(corpo), 'utf8');
  const u = new URL(cred.url + '/api/fila' + rota);
  return new Promise((resolve, reject) => {
    const req = modulo(u.href).request(u, {
      method: metodo,
      headers: {
        authorization: `Bearer ${cred.token}`, accept: 'application/json', 'user-agent': AGENTE,
        ...(dados ? { 'content-type': 'application/json', 'content-length': String(dados.length) } : {}),
      },
      timeout: stream ? TEMPOS.sse : TEMPOS.http,
    }, (res) => {
      if (stream && res.statusCode === 200) { resolve(res); return; }
      const pedacos = [];
      res.on('data', (d) => pedacos.push(d));
      // Uma resposta cortada no meio não tem `end`: sem isto a promessa ficaria pendente.
      res.on('error', (e) => reject(new ErroDaFila(0, `o portal não respondeu: ${e.message}`)));
      res.on('end', () => {
        const texto = Buffer.concat(pedacos).toString('utf8');
        let j = null; try { j = texto ? JSON.parse(texto) : null; } catch { /* texto cru */ }
        if (res.statusCode >= 200 && res.statusCode < 300) { resolve(j); return; }
        const { error, ...extra } = j && typeof j === 'object' && !Array.isArray(j) ? j : {};
        reject(new ErroDaFila(res.statusCode, error || textoCurto(texto) || `o portal respondeu ${res.statusCode}`, extra));
      });
    });
    req.on('timeout', () => req.destroy(new Error('o portal não respondeu a tempo')));
    req.on('error', (e) => reject(new ErroDaFila(0, `o portal não respondeu: ${e.message}`)));
    if (dados) req.write(dados);
    req.end();
  });
}

/** Nunca rejeita: sem credencial, ou com o portal fora, responde `disponivel: false` com o motivo. */
async function disponivel(env = process.env) {
  const vazio = { cluster: null, gpus: [], quotas: {}, uso: {} };
  if (!credencial(env)) return { disponivel: false, motivo: 'o app não declarou recursos.fila no manifesto (ou ainda não foi reiniciado)', ...vazio };
  try {
    const r = await pedir('GET', '', { env });
    return { disponivel: !!r.disponivel, motivo: r.motivo ?? null, cluster: r.cluster ?? null, gpus: r.gpus || [], quotas: r.quotas || {}, uso: r.uso || {} };
  } catch (e) {
    return { disponivel: false, motivo: e.mensagem || e.message, ...vazio };
  }
}

function entradasDe(trabalho) {
  const bruto = trabalho.entradas || {};
  const pares = Array.isArray(bruto) ? bruto.map((c) => [path.basename(c), c]) : Object.entries(bruto);
  const vistos = new Set();
  for (const [nome, caminho] of pares) {
    if (vistos.has(nome)) throw new ErroDaFila(400, `duas entradas com o mesmo nome: ${nome}`);
    vistos.add(nome);
    if (!fs.existsSync(caminho) || !fs.statSync(caminho).isFile()) throw new ErroDaFila(400, `entrada não encontrada: ${caminho}`);
  }
  return pares;
}

function avisar(aoProgresso, evento) {
  if (!aoProgresso) return;
  try { aoProgresso(evento); } catch (e) { console.warn(`[vssh.fila] aoProgresso falhou: ${e.message}`); }
}

/**
 * Sobe uma entrada. Com `aoProgresso`, avisa `{ fase: 'enviando', nome, arquivo, enviados, total }`
 * no máximo uma vez por segundo enquanto os bytes saem, e `{ fase: 'entrada', nome, arquivo, bytes }`
 * quando o S3 aceita o arquivo.
 */
function subir(url, caminho, aoProgresso, nome = path.basename(caminho)) {
  const tamanho = fs.statSync(caminho).size;
  const u = new URL(url);
  let enviados = 0;
  let aviso = Date.now();
  return new Promise((resolve, reject) => {
    const req = modulo(u.href).request(u, {
      method: 'PUT', timeout: TEMPOS.http,
      headers: { 'content-length': String(tamanho), 'content-type': 'application/octet-stream' },
    }, (res) => {
      res.resume();
      res.on('error', (e) => reject(new ErroDaFila(0, `o S3 não respondeu ao subir ${caminho}: ${e.message}`)));
      res.on('end', () => (res.statusCode >= 200 && res.statusCode < 300)
        ? resolve(tamanho)
        : reject(new ErroDaFila(res.statusCode, `o S3 recusou a entrada ${caminho} (${res.statusCode})`)));
    });
    req.on('timeout', () => req.destroy(new Error(`nenhum byte em ${TEMPOS.http / 1000} s`)));
    req.on('error', (e) => reject(new ErroDaFila(0, `o S3 não respondeu ao subir ${caminho}: ${e.message}`)));
    const leitura = fs.createReadStream(caminho).on('error', reject);
    if (aoProgresso) {
      leitura.on('data', (bloco) => {
        enviados += bloco.length;
        if (Date.now() - aviso < 1000) return;
        aviso = Date.now();
        avisar(aoProgresso, { fase: 'enviando', nome, arquivo: caminho, enviados, total: tamanho });
      });
    }
    leitura.pipe(req);
  });
}

/**
 * Declara, sobe as entradas e inicia. Resolve com o id do job. `trabalho` leva `imagem`,
 * `comando`, `args`, `env`, `entradas` (objeto nome → caminho, ou lista de caminhos), `saidas`,
 * `gpu`, `cpu`, `memoria`, `disco`, `prazo`, `estimativaS` (quanto o comando deve rodar, em
 * segundos, de onde sai o início estimado de quem espera atrás), `nome`, `abrir` (onde o clique no aviso de fim leva,
 * um caminho dentro do app) e `saidasAoVivo` (cada saída sobe assim que aparece em `saidas/`, e
 * `baixar` a alcança com o job rodando; o comando a escreve fora e a renomeia para dentro).
 */
async function submeter(trabalho, aoProgresso, env = process.env) {
  const pares = entradasDe(trabalho);
  const { entradas: _ignorado, ...pedido } = trabalho;
  pedido.entradas = pares.map(([nome]) => nome);
  const decl = await pedir('POST', '/jobs', { corpo: pedido, env });
  const urls = Object.fromEntries((decl.entradas || []).map((e) => [e.nome, e.url]));
  try {
    for (const [nome, caminho] of pares) {
      if (decl.maxEntradaBytes && fs.statSync(caminho).size > decl.maxEntradaBytes) {
        throw new ErroDaFila(413, `a entrada ${caminho} passa do teto de ${decl.maxEntradaBytes} bytes`);
      }
      const bytes = await subir(urls[nome], caminho, aoProgresso, nome);
      avisar(aoProgresso, { fase: 'entrada', nome, arquivo: caminho, bytes });
    }
    await pedir('POST', `/jobs/${decl.id}/iniciar`, { env });
  } catch (e) {
    await pedir('DELETE', `/jobs/${decl.id}`, { env }).catch(() => {});
    throw e;
  }
  return decl.id;
}

const estado = (id, env = process.env) => pedir('GET', `/jobs/${id}`, { env });

/**
 * Itera `{ evento, dados }` de um SSE do portal até ele fechar, ou até ficar mudo por `TEMPOS.sse`:
 * quem segue o job reabre, e o portal manda o estado atual ao conectar.
 */
async function* eventos(rota, env) {
  const res = await pedir('GET', rota, { env, stream: true });
  res.setEncoding('utf8');   // um acento pode cair na divisa entre dois pedaços
  let resto = '';
  try {
    for await (const pedaco of res) {
      resto += pedaco;
      const blocos = resto.split('\n\n');
      resto = blocos.pop();
      for (const b of blocos) {
        const evento = /^event: (.+)$/m.exec(b)?.[1];
        const dados = /^data: (.+)$/m.exec(b)?.[1];
        if (!evento) continue;
        let j = null; try { j = dados ? JSON.parse(dados) : null; } catch { /* sem dados */ }
        yield { evento, dados: j };
      }
    }
  } catch { /* o silêncio passou do tempo, ou a conexão caiu */ } finally { res.destroy(); }
}

const FINAIS = new Set(['concluido', 'falhou', 'cancelado']);

/**
 * Segue o job até um estado final e resolve com ele. `aoEvento(evento, job)` a cada mudança.
 * Enquanto o portal não responde (um deploy, a rede), a tentativa se repete; uma recusa dele (o job
 * que não existe, a credencial revogada) rejeita.
 */
async function acompanhar(id, aoEvento, env = process.env) {
  for (;;) {
    let final = null;
    let atual;
    try {
      for await (const { evento, dados } of eventos(`/jobs/${id}/eventos`, env)) {
        if (aoEvento && dados) { try { aoEvento(evento, dados); } catch { /* do app */ } }
        if (FINAIS.has(evento)) final = dados;
      }
      if (final) return final;
      atual = await estado(id, env);
    } catch (e) {
      if (e instanceof ErroDaFila && e.status > 0 && e.status < 500) throw e;
      await new Promise((r) => setTimeout(r, TEMPOS.pausa));
      continue;
    }
    if (FINAIS.has(atual.estado)) return atual;
    // O SSE fechou com o job em curso. A pausa vale aqui também: um portal que fecha cada conexão
    // assim que a abre receberia um laço de pedidos.
    await new Promise((r) => setTimeout(r, TEMPOS.pausa));
  }
}

/** As linhas do container principal, como iterador assíncrono. */
async function* log(id, env = process.env) {
  for await (const { evento, dados } of eventos(`/jobs/${id}/log`, env)) {
    if (evento === 'linha' && dados) yield dados.linha || '';
    else if (evento === 'error' && dados) throw new ErroDaFila(0, dados.error || 'erro no log');
  }
}

async function cancelar(id, env = process.env) {
  const r = await pedir('POST', `/jobs/${id}/cancelar`, { env });
  return !!(r && r.success);
}

/**
 * Baixa as saídas para `destino` e resolve com os caminhos gravados. Num job com `saidasAoVivo`,
 * também com ele rodando: as que já subiram.
 */
async function baixar(id, destino, nomes, env = process.env) {
  const r = await pedir('GET', `/jobs/${id}/saidas`, { env });
  fs.mkdirSync(destino, { recursive: true });
  const gravados = [];
  for (const s of r.saidas || []) {
    if (nomes && !nomes.includes(s.nome)) continue;
    const caminho = path.join(destino, s.nome);
    // A saída desce com outro nome e toma o dela inteira: um download cortado não deixa no destino um
    // arquivo pela metade com cara de pronto.
    const parcial = `${caminho}.${process.pid}.parcial`;
    try {
      await new Promise((resolve, reject) => {
        const u = new URL(s.url);
        const req = modulo(u.href).get(u, { timeout: TEMPOS.http }, (res) => {
          if (res.statusCode !== 200) { res.resume(); reject(new ErroDaFila(res.statusCode, `o S3 recusou a saída ${s.nome} (${res.statusCode})`)); return; }
          const f = fs.createWriteStream(parcial);
          res.pipe(f);
          f.on('finish', resolve);
          f.on('error', reject);
          res.on('error', (e) => { f.destroy(); reject(new ErroDaFila(0, `o S3 não respondeu ao baixar ${s.nome}: ${e.message}`)); });
        });
        req.on('timeout', () => req.destroy(new Error(`nenhum byte em ${TEMPOS.http / 1000} s`)));
        req.on('error', (e) => reject(new ErroDaFila(0, `o S3 não respondeu ao baixar ${s.nome}: ${e.message}`)));
      });
      fs.renameSync(parcial, caminho);
    } catch (e) {
      fs.rmSync(parcial, { force: true });
      throw e;
    }
    gravados.push(caminho);
  }
  return gravados;
}

async function listar(env = process.env) {
  const r = await pedir('GET', '/jobs', { env });
  return (r && r.jobs) || [];
}

/**
 * Apaga do S3 as entradas e as saídas de um job terminado, sem esperar a faxina da retenção. Serve
 * a quem já baixou o que precisava e não quer o dado no cluster nem mais um minuto. Um job em
 * curso responde 409: cancele antes.
 */
async function remover(id, env = process.env) {
  const r = await pedir('DELETE', `/jobs/${id}`, { env });
  return !!(r && r.removido);
}

/**
 * Pede a vez de baixar da internet neste servidor: a saída é uma só, e o portal reveza as vagas entre
 * as pessoas. `ident` é o nome que o app dá ao download (1 a 64 letras, números, `.`, `-`, `_` ou
 * `:`), e `tamanhoPrevisto`, em bytes, dá o prazo da vaga. Resolve com `{ id, vaga, posicao, prazoS }`:
 * com a vaga, ou a posição na espera (1 é o próximo). Rejeita com `ErroDaFila`, com `status` 0 quando
 * o portal não respondeu e 503 quando a vez está fora.
 */
function pedirVezDeBaixar(ident, tamanhoPrevisto, env = process.env) {
  return pedir('POST', '/downloads', { corpo: { ident, ...(tamanhoPrevisto ? { tamanhoPrevisto } : {}) }, env });
}

/**
 * Renova o pedido (o `id` que `pedirVezDeBaixar` deu) e resolve com a vez de agora. Um pedido que
 * venceu (sem renovação por 60 s, ou passado o prazo da vaga) rejeita com `status` 404: peça de novo, e
 * o novo pedido entra no fim da fila.
 */
const baterVezDeBaixar = (id, env = process.env) => pedir('POST', `/downloads/${id}/batimento`, { corpo: {}, env });

/** Solta a vaga, ou desiste da espera. Soltar o que já não existe não é erro. */
async function soltarVezDeBaixar(id, env = process.env) {
  await pedir('DELETE', `/downloads/${id}`, { env });
}

module.exports = {
  ErroDaFila, TEMPOS, disponivel, submeter, estado, acompanhar, log, cancelar, remover, baixar, listar,
  pedirVezDeBaixar, baterVezDeBaixar, soltarVezDeBaixar,
};
