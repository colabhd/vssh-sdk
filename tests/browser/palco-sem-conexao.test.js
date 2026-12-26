'use strict';

// O Palco com a conexão que cai no meio da mídia, num Chrome de verdade e com o backend dele de pé.
//
// A frente daqui serve o arquivo com Range, no papel do portal, e sabe cair: corta o que está no
// cano e recusa todo pedido, como uma rede que some. O que se mede é o que a pessoa vê e ouve: o
// aviso, e o tempo da mídia que continua do ponto em que parou.

const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { test, before, after } = require('node:test');

const { abrirNavegador, caminhoDoNavegador, motivoDoSkip } = require('../../scripts/navegador.cjs');

const ROOT = path.resolve(__dirname, '..', '..');
const APP = path.join(ROOT, 'examples', 'palco');

const tem = (programa, opcao) => !spawnSync(programa, [opcao], { stdio: 'ignore' }).error;
const pular = !caminhoDoNavegador() ? motivoDoSkip()
  : !tem('python3', '--version') ? 'sem python3 nesta máquina'
  : !tem('ffprobe', '-version') || !tem('ffmpeg', '-version') ? 'sem o ffmpeg nesta máquina'
  : !fs.existsSync(path.join(ROOT, 'api', 'vssh.js')) ? 'sem o SDK web em api/' : false;

// Poucos segundos de som por vez: o navegador fica com pouco na frente, e a queda chega logo.
const PEDACO = 600 * 1024;
const PEDACO_DO_CANO = 120 * 1024;

let tmp, som, noCano, navegador, backend, quadro, frente, pagina;
let cortado = false;
let inteiro = false;
const abertos = new Set();

function servirOSom(req, res) {
  const { size } = fs.statSync(som);
  const m = /^bytes=(\d+)-/.exec(req.headers.range || '');
  const de = m ? Number(m[1]) : 0;
  res.writeHead(206, {
    'content-type': 'audio/flac', 'accept-ranges': 'bytes', 'content-length': size - de,
    'content-range': `bytes ${de}-${size - 1}/${size}`,
  });
  const fim = inteiro ? size - 1 : Math.min(size - 1, de + PEDACO);
  // Sem `end`: o resto do arquivo fica prometido, e a conexão aberta, até a queda.
  fs.createReadStream(som, { start: de, end: fim }).pipe(res, { end: inteiro });
}

const cair = () => { cortado = true; for (const s of abertos) s.destroy(); };

before(async () => {
  if (pular) return;
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'palco-queda-'));
  som = path.join(tmp, 'Música.flac');
  // O Chrome toca FLAC, e o arquivo vai direto; o WAV passa pelo cano, por ffmpeg.
  fs.mkdirSync(path.join(tmp, 'cano'));
  noCano = path.join(tmp, 'cano', 'gravação.wav');
  for (const destino of [som, noCano]) {
    const r = spawnSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'anoisesrc=d=60:r=48000', '-ac', '2', destino]);
    assert.equal(r.status, 0, String(r.stderr));
  }
  const { subirBackend, subirFrente } = await import('../../scripts/janela-de-bancada.mjs');
  const manifesto = JSON.parse(fs.readFileSync(path.join(APP, 'vssh-app.json'), 'utf8'));
  backend = await subirBackend(APP, manifesto, tmp, tmp);
  quadro = await subirFrente(backend.url, 1000, 700, []);
  frente = http.createServer((req, res) => {
    if (cortado) { req.socket.destroy(); return; }
    if (new URL(req.url, 'http://palco').pathname.endsWith('/fs/read')) { servirOSom(req, res); return; }
    const pedido = http.request({
      host: '127.0.0.1', port: quadro.address().port, path: req.url, method: req.method, headers: req.headers,
    }, (resposta) => {
      res.writeHead(resposta.statusCode, resposta.headers);
      if (inteiro || !req.url.includes('/api/fluxo')) { resposta.pipe(res); return; }
      let falta = PEDACO_DO_CANO;
      resposta.on('data', (d) => { if (falta > 0) res.write(d.subarray(0, falta)); falta -= d.length; });
    });
    pedido.on('error', () => res.destroy());
    req.pipe(pedido);
  });
  frente.on('connection', (s) => { abertos.add(s); s.on('close', () => abertos.delete(s)); });
  await new Promise((ok) => frente.listen(0, '127.0.0.1', ok));
  navegador = await abrirNavegador();
});

after(async () => {
  await navegador?.fechar();
  for (const s of abertos) s.destroy();
  frente?.close();
  quadro?.close();
  backend?.proc?.kill();
  if (tmp) fs.rmSync(tmp, { recursive: true, force: true });
});

const abrirNoPalco = async (arquivo) => {
  cortado = false;
  inteiro = false;
  pagina = await navegador.novaPagina(
    `http://127.0.0.1:${frente.address().port}/app/?caminho=${encodeURIComponent(arquivo)}`);
};
const POSICAO = "document.querySelector('[data-tuff-tempo-atual]').textContent.split(':').reduce((a, n) => a * 60 + Number(n), 0)";

const ate = async (expressao, oQue) => {
  const fim = Date.now() + 30000;
  for (;;) {
    const v = await pagina.avaliar(expressao);
    if (v) return v;
    if (Date.now() > fim) assert.fail(`${oQue}: não aconteceu em 30 s. Aviso: ${await pagina.avaliar("document.getElementById('aviso-t').textContent")}`);
    await new Promise((r) => setTimeout(r, 60));
  }
};
const AVISO = "(document.getElementById('aviso').hidden ? '' : document.getElementById('aviso-t').textContent)";

for (const [caminho, qual] of [['direto', () => som], ['pelo cano', () => noCano]]) {
  test(`a música que parou numa queda avisa, e continua do mesmo ponto quando a estação volta (${caminho})`, { skip: pular }, async () => {
    await abrirNoPalco(qual());
    await ate("document.getElementById('video').readyState >= 2", 'a música aberta');
    await pagina.avaliar("(() => { const v = document.getElementById('video'); v.muted = true; v.play(); return true; })()");
    await ate("document.getElementById('video').currentTime > 1", 'a música tocando');
    cair();
    await ate(`${AVISO}.startsWith('Sem conexão')`, 'o aviso da queda');
    const parou = await pagina.avaliar(POSICAO);
    assert.ok(parou >= 1, `a posição se perdeu na queda: ${parou}`);

    cortado = false;
    inteiro = true;
    await ate(`${AVISO} === '' && ${POSICAO} > ${parou + 1}`, 'a volta da música');
    const agora = await pagina.avaliar(POSICAO);
    assert.ok(agora < parou + 15, `a música voltou em outro ponto: parou em ${parou}, está em ${agora}`);
  });
}

test('um arquivo aberto durante a queda abre quando a estação volta', { skip: pular }, async () => {
  await abrirNoPalco(som);
  await ate("document.querySelector('.fila-item')", 'a fila da pasta');
  cair();
  await pagina.avaliar(`document.querySelector('.fila-item').dispatchEvent(new MouseEvent('dblclick', { bubbles: true })), true`);
  await ate(`${AVISO}.startsWith('Sem conexão')`, 'o aviso da queda');
  cortado = false;
  await ate(`${AVISO} === '' && document.getElementById('video').readyState >= 2`, 'o arquivo aberto');
});
