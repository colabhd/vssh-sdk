'use strict';

// Um navegador de verdade, sem dependência npm nenhuma, para a bancada de navegador
// (`tests/browser/`) e para o palco de um app (`scripts/palco-do-app.mjs`).
//
// O menor cliente de Chrome DevTools Protocol que serve: acha um Chrome/Edge já instalado, sobe
// headless numa porta efêmera, abre uma aba e avalia expressões nela. Node >= 22 traz `WebSocket`
// nativo e `fetch`, então não falta nada. É a cópia do cliente que o repositório do sistema usa
// na bancada dele. Os testes avaliam JavaScript numa plataforma real e leem o resultado; o palco
// usa o `enviar` cru para o resto do protocolo (o tamanho da tela, o clique, a captura).
//
// Não baixa navegador. Se não houver um instalado, `caminhoDoNavegador()` devolve `null`, e quem
// depende dele se pula em vez de falhar por ausência de ambiente. O runner ubuntu do GitHub
// Actions já traz Chrome. Mora em `scripts/` porque o publish de um app faz checkout só de
// `scripts/` e `api/` deste repositório.

const { spawn } = require('node:child_process');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');

// ── Achar o navegador ─────────────────────────────────────────────────────────

function candidatos() {
  const env = process.env;
  const lista = [env.VSSH_TEST_CHROME, env.CHROME_PATH].filter(Boolean);

  if (process.platform === 'win32') {
    const raizes = [env.PROGRAMFILES, env['PROGRAMFILES(X86)'], env.LOCALAPPDATA].filter(Boolean);
    for (const r of raizes) {
      lista.push(path.join(r, 'Google', 'Chrome', 'Application', 'chrome.exe'));
      lista.push(path.join(r, 'Microsoft', 'Edge', 'Application', 'msedge.exe'));
    }
  } else if (process.platform === 'darwin') {
    lista.push('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome');
    lista.push('/Applications/Chromium.app/Contents/MacOS/Chromium');
    lista.push('/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge');
  } else {
    lista.push('/usr/bin/google-chrome', '/usr/bin/google-chrome-stable');
    lista.push('/usr/bin/chromium', '/usr/bin/chromium-browser', '/snap/bin/chromium');
    lista.push('/usr/bin/microsoft-edge');
  }
  return lista;
}

let cacheCaminho;

/** Caminho de um Chrome/Edge instalado, ou `null`. O resultado é memorizado. */
function caminhoDoNavegador() {
  if (cacheCaminho !== undefined) return cacheCaminho;
  cacheCaminho = candidatos().find((c) => { try { return fs.statSync(c).isFile(); } catch { return false; } }) || null;
  return cacheCaminho;
}

/** Mensagem de skip pronta, para `t.skip(...)`. */
function motivoDoSkip() {
  return 'nenhum Chrome/Edge encontrado — defina VSSH_TEST_CHROME para apontar um';
}

// ── O canal CDP ───────────────────────────────────────────────────────────────

class Sessao {
  constructor(ws) {
    this._ws = ws;
    this._seq = 0;
    this._pendentes = new Map();
    this._esperas = new Map();
    /** Tudo que a página escreveu no console, na ordem. */
    this.console = [];
    /** Exceções não capturadas na página. Um teste que ignora isto mede menos do que pensa. */
    this.excecoes = [];

    ws.addEventListener('message', (ev) => {
      let msg;
      try { msg = JSON.parse(ev.data); } catch { return; }

      if (msg.id !== undefined) {
        const p = this._pendentes.get(msg.id);
        if (!p) return;
        this._pendentes.delete(msg.id);
        if (msg.error) p.rejeitar(new Error(`CDP ${msg.error.code}: ${msg.error.message}`));
        else p.resolver(msg.result);
        return;
      }

      if (msg.method === 'Runtime.consoleAPICalled') {
        const texto = (msg.params.args || []).map(descrever).join(' ');
        this.console.push({ tipo: msg.params.type, texto });
      } else if (msg.method === 'Runtime.exceptionThrown') {
        this.excecoes.push(textoDaExcecao(msg.params.exceptionDetails));
      }

      const espera = this._esperas.get(msg.method);
      if (espera) { this._esperas.delete(msg.method); espera(msg.params); }
    });

    // Um socket que morre no meio deixaria toda chamada em aberto pendurada até o timeout do
    // runner — sem dizer o porquê. Rejeitar explicitamente troca "o teste travou" por uma causa.
    const derrubar = () => {
      for (const p of this._pendentes.values()) p.rejeitar(new Error('conexão com o navegador caiu'));
      this._pendentes.clear();
    };
    ws.addEventListener('close', derrubar);
    ws.addEventListener('error', derrubar);
  }

  /**
   * Promessa que resolve na próxima ocorrência de um evento do protocolo. Tem de ser criada
   * ANTES do comando que a dispara — ligar o ouvinte depois é a corrida clássica.
   */
  esperarEvento(method, timeoutMs = 15000) {
    return new Promise((resolver, rejeitar) => {
      const prazo = setTimeout(() => {
        this._esperas.delete(method);
        rejeitar(new Error(`o evento ${method} não chegou em ${timeoutMs}ms`));
      }, timeoutMs);
      this._esperas.set(method, (params) => { clearTimeout(prazo); resolver(params); });
    });
  }

  enviar(method, params = {}) {
    const id = ++this._seq;
    return new Promise((resolver, rejeitar) => {
      this._pendentes.set(id, { resolver, rejeitar });
      this._ws.send(JSON.stringify({ id, method, params }));
    });
  }

  /**
   * Avalia uma expressão na página e devolve o valor por cópia.
   *
   * `awaitPromise` está ligado: uma expressão `async` devolve o valor resolvido, não a promessa.
   * Uma exceção na página vira exceção aqui, com a stack da página junto — sem isso, um erro no
   * código avaliado apareceria como `undefined` e o teste falharia dizendo a coisa errada.
   */
  async avaliar(expressao) {
    const r = await this.enviar('Runtime.evaluate', {
      expression: expressao,
      awaitPromise: true,
      returnByValue: true,
      userGesture: true,   // `requestPermission()` consulta navigator.userActivation
    });
    if (r.exceptionDetails) throw new Error(textoDaExcecao(r.exceptionDetails));
    return r.result?.value;
  }

  /** Descarta o que o console e as exceções acumularam. Útil entre etapas de um mesmo teste. */
  limparRegistros() { this.console.length = 0; this.excecoes.length = 0; }
}

function descrever(arg) {
  if (arg.value !== undefined) return typeof arg.value === 'string' ? arg.value : JSON.stringify(arg.value);
  return arg.description || arg.type;
}

function textoDaExcecao(d) {
  if (!d) return 'exceção sem detalhes';
  const desc = d.exception?.description || d.exception?.value || d.text;
  return String(desc || 'exceção').split('\n').slice(0, 6).join('\n');
}

// ── Subir e derrubar ──────────────────────────────────────────────────────────

const ARGS = [
  '--headless=new',
  '--disable-gpu',
  '--no-sandbox',                    // o runner do CI roda como root; sem isto o Chrome recusa subir
  '--disable-dev-shm-usage',
  '--no-first-run',
  '--no-default-browser-check',
  '--disable-extensions',
  '--disable-background-networking',
  '--remote-debugging-port=0',       // porta efêmera: duas suítes em paralelo não brigam
  // A página que sai fica fora do cache de voltar: guardada nele, ela continua no processo, e a
  // contagem de nós da página seguinte leva junto o que a anterior deixou preso.
  '--disable-back-forward-cache',
];

// O perfil da placa de vídeo, que a bancada de um app escolhe (`scripts/vssh-bancada.mjs`). Sem
// perfil o Chrome sobe sem placa, como sempre. `software` liga o SwiftShader, a placa por software
// de um runner sem GPU, com o WebGL que um app de desenho mede; `padrao` deixa o Chrome usar a
// placa da máquina, quando ela tem uma.
const PLACAS = {
  software: (args) => [...args, '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
  padrao: (args) => args.filter((a) => a !== '--disable-gpu'),
};

class Navegador {
  constructor(proc, dirTemp, wsUrl) {
    this._proc = proc;
    this._dirTemp = dirTemp;
    this._wsUrl = wsUrl;
    this._sessoes = [];
  }

  /**
   * Abre uma aba nova e devolve a `Sessao` conectada a ela, com `Runtime` já habilitado.
   *
   * O default é `about:blank`, que basta para avaliar JavaScript. Quem precisar de
   * armazenamento — IndexedDB, localStorage, cookies — tem de passar uma URL de `servirOrigem()`:
   * `about:blank` é ORIGEM OPACA, e o Chrome nega o IndexedDB ali com um `SecurityError` que
   * parece defeito da biblioteca sob teste e não é.
   */
  async novaPagina(url = 'about:blank') {
    // `PUT /json/new` (o Chrome recusa POST/GET aqui desde a 111) devolve o alvo já com o
    // webSocketDebuggerUrl da aba — conectar direto nela dispensa a dança de
    // Target.attachToTarget/sessionId, que é a metade do CDP que não precisamos.
    const base = this._wsUrl.replace(/^ws:\/\/([^/]+)\/.*$/, 'http://$1');
    const res = await fetch(`${base}/json/new?about:blank`, { method: 'PUT' });
    if (!res.ok) throw new Error(`não consegui abrir uma aba: HTTP ${res.status}`);
    const alvo = await res.json();

    const ws = new WebSocket(alvo.webSocketDebuggerUrl);
    await new Promise((ok, erro) => {
      ws.addEventListener('open', ok, { once: true });
      ws.addEventListener('error', () => erro(new Error('não consegui conectar na aba')), { once: true });
    });

    const s = new Sessao(ws);
    await s.enviar('Runtime.enable');
    // Navegar DEPOIS de conectar, e esperar o `load`. Criar o alvo já na URL final seria uma
    // corrida: o primeiro `avaliar()` poderia rodar no documento `about:blank` que ainda não foi
    // trocado, e o teste mediria a origem errada sem nenhum sinal disso.
    if (url !== 'about:blank') {
      await s.enviar('Page.enable');
      const carregou = s.esperarEvento('Page.loadEventFired');
      await s.enviar('Page.navigate', { url });
      await carregou;
      s.limparRegistros();
    }
    this._sessoes.push(s);
    return s;
  }

  async fechar() {
    for (const s of this._sessoes) { try { s._ws.close(); } catch { /* já caiu */ } }
    this._proc.kill();
    // Esperar a saída antes de apagar o perfil: no Windows o diretório fica travado enquanto o
    // processo vive, e o rm falharia com EBUSY.
    await new Promise((ok) => { this._proc.once('exit', ok); setTimeout(ok, 3000).unref?.(); });
    await apagarPerfil(this._dirTemp);
  }
}

/**
 * Apaga o perfil temporário, com três tentativas.
 *
 * O `exit` do processo pai não garante que os filhos dele já soltaram os arquivos, e no Windows um
 * handle ainda aberto faz o `rm` falhar. Uma tentativa só deixava um perfil de dezenas de MB no
 * TEMP a cada execução — foram nove antes de alguém reparar.
 */
async function apagarPerfil(dir) {
  for (let i = 0; i < 3; i++) {
    try { fs.rmSync(dir, { recursive: true, force: true }); return; } catch { /* ainda travado */ }
    await new Promise((ok) => { setTimeout(ok, 200).unref?.(); });
  }
}

/** O tempo ocupado e o total de cada núcleo, do `/proc/stat`. */
function tempoDosNucleos() {
  const r = new Map();
  for (const linha of fs.readFileSync('/proc/stat', 'utf8').split('\n')) {
    const m = /^cpu(\d+) (.*)$/.exec(linha);
    if (!m) continue;
    const v = m[2].trim().split(/\s+/).map(Number);
    const total = v.reduce((a, b) => a + b, 0);
    r.set(Number(m[1]), { ocupado: total - v[3] - (v[4] || 0), total });
  }
  return r;
}

/**
 * Os `n` núcleos menos ocupados da afinidade deste processo, medidos num segundo. Num nó de runners
 * sem cpuset, vários jobs da bancada sobem ao mesmo tempo, e prender todos aos primeiros núcleos
 * os poria na mesma fila; o sorteio desempata os núcleos igualmente livres, para dois jobs que
 * medem no mesmo segundo não escolherem os mesmos.
 */
function nucleosLivres(n) {
  if (process.platform !== 'linux') throw new Error('prender o navegador a núcleos pede o Linux');
  const r = require('node:child_process').spawnSync('taskset', ['-pc', String(process.pid)], { encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`o taskset não respondeu a afinidade deste processo: ${r.error?.message || r.stderr}`);
  const lista = r.stdout.split(':').pop().trim().split(',').flatMap((faixa) => {
    const [a, b = a] = faixa.split('-').map(Number);
    return Array.from({ length: b - a + 1 }, (_, i) => a + i);
  });
  if (lista.length < n) throw new Error(`este processo pode usar ${lista.length} núcleos, e o pedido foi de ${n}`);
  const antes = tempoDosNucleos();
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 1000);
  const depois = tempoDosNucleos();
  const uso = (c) => {
    const a = antes.get(c), d = depois.get(c);
    return a && d && d.total > a.total ? (d.ocupado - a.ocupado) / (d.total - a.total) : 1;
  };
  // Um núcleo com até 10% de uso conta como livre; entre os livres, a ordem é sorteada.
  return lista.map((c) => ({ c, uso: Math.round(uso(c) * 10), sorte: Math.random() }))
    .sort((x, y) => x.uso - y.uso || x.sorte - y.sorte)
    .slice(0, n).map((x) => x.c).sort((a, b) => a - b);
}

/**
 * Sobe um navegador headless. Lança se não houver nenhum instalado — quem quer pular em vez de
 * falhar deve checar `caminhoDoNavegador()` antes.
 *
 * O prazo é generoso e configurável por `VSSH_TEST_CHROME_TIMEOUT` porque a máquina onde isto mais
 * aperta é a que menos se controla: num runner compartilhado, com os arquivos de teste rodando em
 * paralelo, um Chrome frio pode levar mais que os 20 s que este número já foi.
 */
async function abrirNavegador({ timeoutMs = Number(process.env.VSSH_TEST_CHROME_TIMEOUT) || 45000, placa = null, nucleos = null } = {}) {
  const exe = caminhoDoNavegador();
  if (!exe) throw new Error(motivoDoSkip());
  if (placa && !PLACAS[placa]) throw new Error(`placa desconhecida: ${placa} (software ou padrao)`);
  const args = placa ? PLACAS[placa](ARGS) : ARGS;
  // `nucleos` prende o navegador inteiro, com os workers e o processo da placa, aos núcleos menos
  // ocupados que este processo pode usar, como num aparelho de dois núcleos: o estrangulamento do CDP
  // só alcança a thread da página, e um worker que disputa a CPU com os decodificadores só se vê
  // assim. O `taskset` troca de programa no mesmo processo, e o pid continua o do navegador.
  const prender = nucleos ? ['taskset', '-c', nucleosLivres(nucleos).join(',')] : [];
  const dirTemp = fs.mkdtempSync(path.join(os.tmpdir(), 'vssh-cdp-'));
  const linha = [...prender, exe, ...args, `--user-data-dir=${dirTemp}`, 'about:blank'];
  const proc = spawn(linha[0], linha.slice(1), {
    stdio: ['ignore', 'ignore', 'pipe'],
  });

  // Falhar aqui NÃO pode deixar o processo vivo. Isto já custou uma investigação: no CI o Chrome
  // não anunciou o DevTools, a promessa abaixo rejeitou, e o processo continuou de pé segurando o
  // event loop — o job não falhou, FICOU RODANDO até o teto do Actions. Um erro que não termina é
  // pior que um erro: ele não diz nem que houve erro.
  const encerrar = async () => {
    const vivo = proc.exitCode === null && proc.signalCode === null;
    try { proc.kill('SIGKILL'); } catch { /* já morreu */ }
    // Esperar a saída antes de apagar o perfil, pelo mesmo motivo de `fechar()`: no Windows o
    // diretório fica travado enquanto o processo vive, e o rm falha com EBUSY deixando lixo no
    // TEMP a cada falha. Se ele já saiu, não há o que esperar.
    if (vivo) await new Promise((ok) => { proc.once('exit', ok); setTimeout(ok, 3000).unref?.(); });
    await apagarPerfil(dirTemp);
  };

  // A porta efêmera só é conhecida por uma linha no stderr: `DevTools listening on ws://...`.
  const wsUrl = await new Promise((resolver, rejeitar) => {
    let buffer = '';
    // Quem lê a falha precisa saber QUAL binário não subiu: a lista de candidatos tem quatro
    // caminhos, e "o Chrome não subiu" sem o caminho manda a pessoa investigar o Chrome errado.
    const comContexto = (msg) => new Error(`${msg}\nbinário: ${exe}\nstderr:\n${buffer.slice(-1500) || '(vazio)'}`);
    const prazo = setTimeout(() => {
      rejeitar(comContexto(`o navegador não anunciou o DevTools em ${timeoutMs}ms`));
    }, timeoutMs);

    proc.stderr.setEncoding('utf8');
    proc.stderr.on('data', (pedaco) => {
      buffer += pedaco;
      const m = buffer.match(/DevTools listening on (ws:\/\/\S+)/);
      if (!m) return;
      clearTimeout(prazo);
      resolver(m[1]);
    });
    proc.once('error', (e) => { clearTimeout(prazo); rejeitar(comContexto(`falha ao lançar: ${e.message}`)); });
    proc.once('exit', (code, sinal) => {
      clearTimeout(prazo);
      rejeitar(comContexto(`o navegador saiu (código ${code}, sinal ${sinal}) antes de subir`));
    });
  }).catch(async (err) => { await encerrar(); throw err; });

  return new Navegador(proc, dirTemp, wsUrl);
}

// ── Uma origem de verdade, quando o teste precisa de armazenamento ────────────

/**
 * Sobe um HTTP local que serve uma página em branco em qualquer caminho, e devolve
 * `{ url, fechar() }`.
 *
 * Existe por um motivo só, e é bom que fique escrito: `about:blank` tem ORIGEM OPACA, e o Chrome
 * recusa IndexedDB/localStorage/cookies ali. O erro que chega é um `SecurityError` lançado de
 * dentro da biblioteca sob teste — indistinguível de um defeito dela. Um servidor de dez linhas
 * troca esse falso positivo por uma origem `http://127.0.0.1:<porta>` comum.
 */
/*
 * As "portas ruins" do padrão Fetch acima de 1024 — as do IRC, do H.323, do SIP… —, que o navegador
 * RECUSA carregar (`ERR_UNSAFE_PORT`) e o `fetch` do Node recusa pedir. Um `listen(0)` recebe a porta que
 * o sistema sorteia, e no Windows a faixa dinâmica começa baixo o bastante para cair numa delas de vez
 * em quando: o teste mediria uma página que nem carregou, e sozinho o arquivo passaria.
 */
const PORTAS_PROIBIDAS = new Set([
  1719, 1720, 1723, 2049, 3659, 4045, 4190, 5060, 5061, 6000, 6566,
  6665, 6666, 6667, 6668, 6669, 6679, 6697, 10080,
]);

async function servirOrigem(rota) {
  const srv = http.createServer((req, res) => {
    // A rota opcional vem primeiro e pode responder o que quiser; devolver algo falso indica
    // "não é minha" e cai na página em branco. É o que permite a um teste servir a API que a
    // biblioteca sob teste chama, em vez de deixá-la bater numa página HTML e fatiar o `<!doctype`.
    if (rota && rota(req, res)) return;
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    res.end('<!doctype html><meta charset="utf-8"><title>teste</title>');
  });
  for (let tentativa = 0; ; tentativa++) {
    await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
    if (!PORTAS_PROIBIDAS.has(srv.address().port) || tentativa >= 19) break;
    await new Promise((ok) => srv.close(ok));
  }
  const { port } = srv.address();
  return {
    url: `http://127.0.0.1:${port}/`,
    fechar: () => new Promise((ok) => srv.close(ok)),
  };
}

module.exports = { abrirNavegador, caminhoDoNavegador, motivoDoSkip, servirOrigem };
