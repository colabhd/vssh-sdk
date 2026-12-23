'use strict';

// Quem este app é, e onde ele guarda as coisas. O par de `vssh/app.py`.
//
// O `vssh-app-run` exporta a identidade (`VSSH_APP_ID`) e o diretório de dados
// (`VSSH_APP_DATA_DIR`) ao subir o app; a versão vem do `vssh-app.json` instalado, que o portal
// reescreve com o hash do conteúdo ao instalar. Ler as três coisas daqui, e de lugar nenhum mais,
// é o que faz um app rodar igual sob o `vssh-app-run` e numa bancada que o sobe à mão.

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const MANIFESTO = 'vssh-app.json';

/**
 * O diretório do pacote instalado: o que tem o `vssh-app.json`.
 *
 * Sobe a partir do script principal e depois a partir do diretório corrente, que é o do pacote
 * quando o `vssh-app-run` lança. `null` quando não há manifesto em nenhum dos dois caminhos.
 */
function raiz() {
  const pontos = [];
  const principal = require.main?.filename || process.argv[1];
  if (principal) pontos.push(path.dirname(path.resolve(principal)));
  pontos.push(process.cwd());
  for (const inicio of pontos) {
    let d = inicio;
    for (;;) {
      if (fs.existsSync(path.join(d, MANIFESTO))) return d;
      const pai = path.dirname(d);
      if (pai === d) break;
      d = pai;
    }
  }
  return null;
}

/** O `vssh-app.json` instalado, como objeto. Vazio quando não há. */
function manifesto() {
  const r = raiz();
  if (!r) return {};
  try {
    const m = JSON.parse(fs.readFileSync(path.join(r, MANIFESTO), 'utf8'));
    return m && typeof m === 'object' && !Array.isArray(m) ? m : {};
  } catch {
    return {};
  }
}

/**
 * A `version` do pacote instalado, `dev` fora de um pacote. O instalador a reescreve como
 * `<semver>+g<hash do conteúdo>`, então um byte diferente é uma versão diferente.
 */
function versao() {
  return String(manifesto().version || 'dev');
}

/** O id do app: `VSSH_APP_ID`, ou o `id` do manifesto quando o ambiente não o exportou. */
function ident(env = process.env) {
  return String(env.VSSH_APP_ID || manifesto().id || 'app');
}

/**
 * O diretório de dados por usuário: `VSSH_APP_DATA_DIR`, ou `~/.vssh-apps/<id>/data`. Sobrevive
 * a reinstalação e a reinício, ao contrário do diretório do pacote.
 */
function dados(env = process.env) {
  if (env.VSSH_APP_DATA_DIR) return env.VSSH_APP_DATA_DIR;
  return path.join(env.HOME || os.homedir(), '.vssh-apps', ident(env), 'data');
}

/** O `env` que o portal escreve a cada start, na pasta de estado do app. */
function arquivoEnv(env) {
  if (env.VSSH_APP_DATA_DIR) return path.join(path.dirname(path.normalize(env.VSSH_APP_DATA_DIR)), 'env');
  if (env.VSSH_APP_ID && env.HOME) return path.join(env.HOME, '.vssh-apps', env.VSSH_APP_ID, 'env');
  return null;
}

/**
 * Relê a credencial do portal (`VSSH_PORTAL_URL` e `VSSH_PORTAL_TOKEN`) do `env` do app e a põe em
 * `env`. Devolve `true` quando o token mudou.
 *
 * Cada start do portal emite uma credencial nova, revoga a anterior e a grava no `env`, e um start
 * que encontra o backend de pé não o substitui. Esse backend fica com a credencial revogada no
 * ambiente do processo, e a fila, as métricas e o LLM a recebem de volta com 401. Quem recebe o 401
 * chama esta função, e com a credencial nova tenta mais uma vez.
 */
function relerCredencial(env = process.env) {
  const arquivo = arquivoEnv(env);
  if (!arquivo) return false;
  let texto;
  try { texto = fs.readFileSync(arquivo, 'utf8'); } catch { return false; }
  const valores = {};
  for (const linha of texto.split('\n')) {
    const i = linha.indexOf('=');
    const chave = i > 0 ? linha.slice(0, i) : '';
    if (chave === 'VSSH_PORTAL_URL' || chave === 'VSSH_PORTAL_TOKEN') valores[chave] = linha.slice(i + 1);
  }
  const token = valores.VSSH_PORTAL_TOKEN;
  if (!token || token === env.VSSH_PORTAL_TOKEN) return false;
  env.VSSH_PORTAL_TOKEN = token;
  if (valores.VSSH_PORTAL_URL) env.VSSH_PORTAL_URL = valores.VSSH_PORTAL_URL;
  return true;
}

/**
 * O endereço de um pedido, como `URL`. O caminho vem de quem chama, e `new URL('//', base)` lança:
 * a barra dupla no começo lê-se como o nome de um servidor. Aqui ela é um caminho.
 */
function urlDoPedido(req) {
  const alvo = req.url || '/';
  return new URL(alvo.startsWith('/') ? `http://app${alvo}` : 'http://app/');
}

module.exports = { ident, dados, raiz, manifesto, versao, relerCredencial, urlDoPedido };
