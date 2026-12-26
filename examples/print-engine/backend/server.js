'use strict';

// Motor de impressão, `provides: ["print/v1"]`.
//
// ─── O contrato ─────────────────────────────────────────────────────────────
//
//   GET  /saude            → 200, do portão do runtime. Não olha o chromium: a sondagem segura o
//                            clique de quem abre o app, e a falta dele é resposta do
//                            `/capabilities`.
//   GET  /capabilities     → { capability: "print/v1", ok, motivo }. É aqui que se descobre se há um
//                            chromium, quando alguém precisa da resposta.
//   POST /render           → { origem, destino? } → { ok, caminho } | { ok: false, motivo, detalhe? }
//
// ─── O PDF fica no servidor ─────────────────────────────────────────────────
//
// O arquivo não viaja, como num trabalho de `lp`: um PDF de 200 páginas devolvido pela rede desfaria
// o destino que este motor existe para oferecer, porque imprimir no navegador já é o caminho de quem
// quer o arquivo na própria máquina. O ambiente abre o caminho devolvido no visualizador, e quem quer
// baixá-lo o baixa pelo gerenciador de arquivos.
//
// Sem `destino`, o PDF nasce ao lado do original com um nome livre: `relatorio.pdf`, e
// `relatorio (2).pdf` quando o primeiro já existe. Um arquivo da pessoa nunca é substituído por um
// nome que ela não escolheu. Um `destino` pedido é gravado como veio.
//
// ─── Por que chromium ───────────────────────────────────────────────────────
//
// A promessa é a fidelidade ao que a pessoa viu, e o que ela viu foi desenhado por um navegador.
// Outro renderizador diverge no CSS de impressão (`@page`, quebras, `print-color-adjust`), e a
// divergência só aparece depois de imprimir.

const http = require('node:http');
const { execFile } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const { app, servidor } = require('vssh');

/**
 * Os nomes com que um navegador da família chromium se apresenta, na ordem de preferência. Todos
 * aceitam `--headless=new --print-to-pdf`. A lista e o `requiredPackages` do manifesto dizem a mesma
 * coisa: o manifesto decide se o app instala, e a lista decide se ele renderiza.
 */
const CANDIDATOS = [
  'chromium', 'chromium-browser',
  'google-chrome', 'google-chrome-stable',
  'microsoft-edge', 'microsoft-edge-stable',
];

/** O navegador deste servidor, ou `''`. Só o achado fica guardado: um que instalem depois serve. */
let binario = '';
function acharChromium() {
  if (binario && fs.existsSync(binario)) return binario;
  binario = '';
  for (const nome of CANDIDATOS) {
    for (const dir of (process.env.PATH || '').split(path.delimiter)) {
      const p = path.join(dir, nome);
      try { fs.accessSync(p, fs.constants.X_OK); binario = p; return p; } catch { /* próximo */ }
    }
  }
  return '';
}

/**
 * As extensões que o chromium abre e imprime com fidelidade. As outras ele abre mesmo assim, e
 * imprime a tela de download ou de erro: um PDF de uma página que parece ter dado certo.
 */
const RENDERIZAVEIS = /\.(html?|xhtml|md|txt|log|csv|svg|pdf|png|jpe?g|gif|webp)$/i;

const MAX_CORPO = 64 * 1024;
const MAX_NOMES = 1000;

/** Os bytes do corpo, ou `null` quando passam do teto. O resto do corpo é lido e jogado fora. */
async function lerCorpo(req) {
  const partes = [];
  let total = 0;
  for await (const p of req) {
    total += p.length;
    if (total <= MAX_CORPO) partes.push(p);
  }
  return total > MAX_CORPO ? null : Buffer.concat(partes);
}

/**
 * Põe o PDF pronto ao lado do original com o primeiro nome livre. O `COPYFILE_EXCL` faz o próprio
 * sistema de arquivos recusar o nome ocupado, então duas impressões do mesmo arquivo ao mesmo tempo
 * ficam com nomes diferentes.
 */
function guardarAoLado(pronto, origem) {
  const { dir, name } = path.parse(origem);
  for (let n = 1; n <= MAX_NOMES; n++) {
    const destino = path.join(dir, n === 1 ? `${name}.pdf` : `${name} (${n}).pdf`);
    try { fs.copyFileSync(pronto, destino, fs.constants.COPYFILE_EXCL); return destino; } catch (err) {
      if (err.code === 'EEXIST') continue;
      // Com o disco cheio no meio da cópia, o nome é desta impressão e guarda meio PDF.
      if (err.code === 'ENOSPC' || err.code === 'EDQUOT') fs.rmSync(destino, { force: true });
      throw err;
    }
  }
  throw new Error(`todos os nomes de ${name}.pdf até (${MAX_NOMES}) estão ocupados`);
}

/**
 * Põe o PDF em `destino`, que a pessoa escolheu e pode já existir. A cópia se completa ao lado e
 * troca de nome no fim: com o disco cheio, o arquivo que estava lá continua inteiro. Um link segue
 * apontando para o mesmo arquivo. Um arquivo de outra conta, um com mais de um nome e um numa pasta
 * em que a pessoa não cria nada recebem a cópia por cima: outro arquivo no lugar dele tiraria a
 * pessoa dona, ou o outro nome, do que foi gravado.
 */
function porNoDestino(pronto, destino) {
  let alvo = destino;
  let st = null;
  try { alvo = fs.realpathSync(destino); st = fs.statSync(alvo); } catch { /* não existe ainda */ }
  if (st && (st.uid !== process.getuid() || st.nlink > 1)) { fs.copyFileSync(pronto, alvo); return; }
  const temporario = path.join(path.dirname(alvo), `.impressao-${process.pid}-${Date.now().toString(36)}.tmp`);
  try {
    fs.copyFileSync(pronto, temporario, fs.constants.COPYFILE_EXCL);
    if (st) fs.chmodSync(temporario, st.mode & 0o777);
    fs.renameSync(temporario, alvo);
  } catch (err) {
    fs.rmSync(temporario, { force: true });
    if (err.code !== 'EACCES' && err.code !== 'EPERM') throw err;
    fs.copyFileSync(pronto, alvo);
  }
}

/** Roda o chromium e resolve com o que ele disse: `null` sem erro, ou a última linha do stderr. */
function imprimir(bin, origem, perfil, saida) {
  const args = [
    '--headless=new',
    '--disable-gpu',
    // Sem um perfil dado, o chromium usa um em `~/.config`, que num servidor sem sessão gráfica
    // pode não existir. Um por impressão, porque o chromium trava o perfil: duas janelas mandando
    // imprimir juntas disputariam o mesmo.
    `--user-data-dir=${perfil}`,
    '--no-first-run',
    '--no-sandbox',
    // O mesmo pedido com os dois nomes: o segundo é o dos chromium anteriores ao primeiro.
    '--no-pdf-header-footer',
    '--print-to-pdf-no-header',
    `--print-to-pdf=${saida}`,
    // `pathToFileURL` escapa o `#`, o `?` e o `%` do nome, que num `file://` colado à mão viram
    // fragmento, consulta e escape.
    pathToFileURL(origem).href,
  ];
  return new Promise((resolve) => {
    execFile(bin, args, { timeout: 60000 }, (err, _saida, stderr) => {
      if (!err) { resolve(null); return; }
      resolve(String(stderr || err.message || '').trim().split('\n').filter(Boolean).pop() || 'sem detalhe');
    });
  });
}

async function renderizar(origem, destino) {
  // Um PDF já é o que esta rota entrega. O chromium o imprimiria pela tela do visualizador dele.
  if (/\.pdf$/i.test(origem)) {
    if (destino && path.resolve(destino) !== path.resolve(origem)) porNoDestino(origem, destino);
    return { ok: true, caminho: destino || origem };
  }

  const bin = acharChromium();
  if (!bin) return { ok: false, motivo: 'sem-chromium' };

  // O PDF nasce numa pasta só desta impressão, e só vai para o destino depois de conferido: um
  // arquivo que já estava no destino não passa pelo resultado de uma impressão que falhou.
  const base = app.dados();
  fs.mkdirSync(base, { recursive: true });
  const pasta = fs.mkdtempSync(path.join(base, 'impressao-'));
  try {
    const pronto = path.join(pasta, 'saida.pdf');
    const falha = await imprimir(bin, origem, path.join(pasta, 'perfil'), pronto);
    if (falha !== null) return { ok: false, motivo: 'falhou', detalhe: falha.slice(0, 300) };
    // O chromium sai com 0 mesmo quando não escreveu nada.
    if (!fs.statSync(pronto, { throwIfNoEntry: false })?.size) return { ok: false, motivo: 'vazio' };
    if (!destino) return { ok: true, caminho: guardarAoLado(pronto, origem) };
    porNoDestino(pronto, destino);
    return { ok: true, caminho: destino };
  } finally {
    fs.rmSync(pasta, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
}

async function atenderRender(req) {
  const bruto = await lerCorpo(req);
  if (!bruto) return [413, { ok: false, motivo: 'corpo grande demais' }];
  let corpo;
  try { corpo = JSON.parse(bruto.toString('utf8') || '{}'); } catch { corpo = null; }
  if (!corpo || typeof corpo !== 'object') return [400, { ok: false, motivo: 'json' }];

  const origem = String(corpo.origem || '');
  if (!origem.startsWith('/') || origem.includes('\0')) return [400, { ok: false, motivo: 'caminho-invalido' }];
  if (!RENDERIZAVEIS.test(origem)) return [400, { ok: false, motivo: 'tipo-nao-suportado' }];
  if (!fs.statSync(origem, { throwIfNoEntry: false })?.isFile()) return [404, { ok: false, motivo: 'nao-encontrado' }];

  const destino = corpo.destino ? String(corpo.destino) : null;
  if (destino && (!destino.startsWith('/') || destino.includes('\0') || !/\.pdf$/i.test(destino))) {
    return [400, { ok: false, motivo: 'destino-invalido' }];
  }

  // Nenhuma permissão se confere aqui, por decisão: o processo roda como a pessoa, e alcança o que
  // ela alcança com um terminal. Uma camada própria seria uma segunda noção de quem pode o quê.
  try {
    return [200, await renderizar(origem, destino)];
  } catch (err) {
    // A pasta sem permissão de escrita e o disco cheio chegam aqui, com a frase do sistema.
    return [200, { ok: false, motivo: 'falhou', detalhe: String(err.message).slice(0, 300) }];
  }
}

// O portão recusa quem não traz o token do ambiente e responde o `/saude`.
const server = http.createServer(servidor.portao(async (req, res) => {
  const caminho = (req.url || '').split('?')[0];
  try {
    if (caminho === '/capabilities') {
      const bin = acharChromium();
      servidor.responderJson(res, 200, {
        capability: 'print/v1',
        ok: !!bin,
        // O `requiredPackages` recusa a instalação sem um deles; isto cobre o servidor em que
        // alguém o removeu depois.
        motivo: bin ? null
          : `nenhum navegador da família chromium encontrado nesta estação. Qualquer um destes serve: ${CANDIDATOS.join(', ')} (apt-get install -y chromium)`,
      });
      return;
    }
    if (caminho === '/render' && req.method === 'POST') {
      servidor.responderJson(res, ...await atenderRender(req));
      return;
    }
    servidor.responderJson(res, 404, { erro: 'rota' });
  } catch (err) {
    servidor.registrar(`${caminho}: ${err.message}`);
    if (!res.headersSent) servidor.responderJson(res, 500, { ok: false, motivo: 'falhou', detalhe: String(err.message).slice(0, 300) });
    else res.destroy();
  }
}));

servidor.escutar(server).catch((err) => {
  // Outra instância já atende neste socket, e para o lifecycle sair com 0 é estar de pé.
  if (err.code === servidor.JA_ESCUTANDO) process.exit(0);
  servidor.registrar(`não consegui escutar: ${err.message}`);
  process.exit(1);
});
