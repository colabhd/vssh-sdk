'use strict';

// A Lupa com a conexão que cai, num Chrome de verdade e com o backend dela de pé. A frente daqui
// serve os arquivos no papel do portal, e sabe recusar todo pedido, como uma rede que some. O que se
// mede é a imagem que aparece na volta e o arquivo que ficou no disco.

const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const zlib = require('node:zlib');
const { spawnSync } = require('node:child_process');
const { test, before, after } = require('node:test');

const { abrirNavegador, caminhoDoNavegador, motivoDoSkip } = require('../../scripts/navegador.cjs');

const ROOT = path.resolve(__dirname, '..', '..');
const APP = path.join(ROOT, 'examples', 'lupa');
const pular = !caminhoDoNavegador() ? motivoDoSkip()
  : spawnSync('python3', ['-c', 'import PIL']).status !== 0 ? 'sem python3 com o Pillow nesta máquina'
  : !fs.existsSync(path.join(ROOT, 'api', 'vssh.js')) ? 'sem o SDK web em api/' : false;

/** Um PNG preto de `w` por `h`. */
function png(w, h) {
  const bloco = (tipo, dados) => {
    const corpo = Buffer.concat([Buffer.from(tipo), dados]);
    const n = Buffer.alloc(4); n.writeUInt32BE(dados.length);
    const crc = Buffer.alloc(4); crc.writeUInt32BE(zlib.crc32(corpo));
    return Buffer.concat([n, corpo, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), bloco('IHDR', ihdr),
    bloco('IDAT', zlib.deflateSync(Buffer.alloc((w + 1) * h))), bloco('IEND', Buffer.alloc(0))]);
}
const largura = (arquivo) => fs.readFileSync(arquivo).readUInt32BE(16);

let tmp, navegador, backend, quadro, frente, pagina;
let cortado = false;
let engolir = '';   // o pedido desta rota chega ao app, e a resposta se perde

before(async () => {
  if (pular) return;
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lupa-queda-'));
  // A quinta fica longe da primeira, e a Lupa não a guarda de antemão.
  for (let i = 1; i <= 5; i++) fs.writeFileSync(path.join(tmp, `foto${i}.png`), png(300 + i, 200));
  const { subirBackend, subirFrente } = await import('../../scripts/janela-de-bancada.mjs');
  const manifesto = JSON.parse(fs.readFileSync(path.join(APP, 'vssh-app.json'), 'utf8'));
  const casa = path.join(tmp, 'casa');
  fs.mkdirSync(casa);
  backend = await subirBackend(APP, manifesto, casa, casa);
  quadro = await subirFrente(backend.url, 1000, 700, []);
  frente = http.createServer((req, res) => {
    if (cortado) { req.socket.destroy(); return; }
    const u = new URL(req.url, 'http://lupa');
    if (u.pathname.endsWith('/fs/read')) {
      res.writeHead(200, { 'content-type': 'image/png' });
      res.end(fs.readFileSync(u.searchParams.get('path')));
      return;
    }
    const pedido = http.request({
      host: '127.0.0.1', port: quadro.address().port, path: req.url, method: req.method, headers: req.headers,
    }, (r) => {
      if (engolir && u.pathname.endsWith(engolir)) { engolir = ''; cortado = true; r.resume(); req.socket.destroy(); return; }
      res.writeHead(r.statusCode, r.headers);
      r.pipe(res);
    });
    pedido.on('error', () => res.destroy());
    req.pipe(pedido);
  });
  await new Promise((ok) => frente.listen(0, '127.0.0.1', ok));
  navegador = await abrirNavegador();
  pagina = await navegador.novaPagina(
    `http://127.0.0.1:${frente.address().port}/app/?caminho=${encodeURIComponent(path.join(tmp, 'foto1.png'))}`);
});
after(async () => {
  await navegador?.fechar();
  for (const s of [frente, quadro]) { s?.closeAllConnections(); s?.close(); }
  backend?.proc.kill();
  if (tmp) fs.rmSync(tmp, { recursive: true, force: true });
});

const ate = async (medir, oQue) => {
  const fim = Date.now() + 30000;
  for (;;) {
    if (typeof medir === 'function' ? medir() : await pagina.avaliar(medir)) return;
    if (Date.now() > fim) assert.fail(`${oQue}: não aconteceu em 30 s. Aviso: ${await pagina.avaliar(AVISO)}`);
    await new Promise((r) => setTimeout(r, 50));
  }
};
const AVISO = "(document.getElementById('aviso').hidden ? '' : document.getElementById('aviso-t').textContent)";
const naTela = (w) => `!document.getElementById('visor').hidden && [...document.querySelectorAll('#visor img, #visor canvas')].some((e) => (e.naturalWidth || e.width) === ${w})`;
const tecla = (t) => pagina.avaliar(`document.dispatchEvent(new KeyboardEvent('keydown', { key: '${t}', bubbles: true })), true`);

test('a imagem escolhida durante a queda aparece quando a estação volta', { skip: pular }, async () => {
  await ate(naTela(301), 'a primeira imagem');
  await ate("document.getElementById('posicao').textContent === '1 de 5'", 'a lista da pasta');
  cortado = true;
  await tecla('End');
  await ate(`${AVISO}.startsWith('Sem conexão')`, 'o aviso da queda');
  cortado = false;
  await ate(`${AVISO} === '' && ${naTela(305)}`, 'a imagem na volta');
});

test('a rotação feita na queda é gravada na volta', { skip: pular }, async () => {
  const foto = path.join(tmp, 'foto5.png');
  cortado = true;
  await pagina.avaliar("document.getElementById('btn-girar').click(), true");
  await ate(`${AVISO}.includes('é gravada quando ela voltar')`, 'o aviso da rotação');
  assert.equal(largura(foto), 305);
  cortado = false;
  await ate(() => largura(foto) === 200, 'a rotação no disco');
  await ate(`${AVISO} === ''`, 'o aviso sair');
});

test('a rotação que gravou e perdeu a resposta não gira de novo', { skip: pular }, async () => {
  const foto = path.join(tmp, 'foto5.png');
  engolir = '/api/girar';
  await pagina.avaliar("document.getElementById('btn-girar').click(), true");
  await ate(`${AVISO}.includes('é gravada quando ela voltar')`, 'o aviso da rotação');
  assert.equal(largura(foto), 305, 'o primeiro pedido não chegou ao app');
  cortado = false;
  await ate(`${AVISO} === ''`, 'o aviso sair');
  assert.equal(largura(foto), 305, 'o arquivo girou duas vezes');
});
