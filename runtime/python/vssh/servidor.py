"""
O servidor HTTP de um app de backend: onde ele escuta, quem ele atende, como ele se anuncia.

Todo app de backend faz as mesmas quatro coisas antes de fazer a dele, e cada uma tem uma
armadilha que só aparece num servidor de verdade:

  1. Escuta no socket unix de `$VSSH_APP_SOCKET` (`~/.vssh-apps/<id>/app.sock`). Uma porta TCP
     em loopback é alcançável por qualquer conta Linux da máquina; um socket num diretório 0700
     faz por permissão de arquivo o que a conferência de token só promete. O arquivo de socket
     sobrevive ao processo, então o `bind()` seguinte tropeça no inode de uma encarnação
     anterior, e o modo do arquivo vem do umask, então um umask frouxo cria o socket 0755.
  2. Atende só quem traz o `X-Vssh-App-Token` do portal. O socket já é 0600, mas outro processo
     do mesmo usuário o alcança, e um app que sabe apagar arquivos ou abrir um shell não pode
     falar com quem não se identifica. O 403 do portão leva `X-Vssh-Token: recusado`, e é esse
     marcador que o separa dos 403 da aplicação ("Permissão negada", "Senha incorreta"): um 403
     marcado diz que o pedido nem foi despachado, então quem chama reconcilia o token e repete
     sem repetir um efeito.
  3. Responde `GET /saude` com `{ok, versao, pid}`, mais o que o app acrescentar. É o healthcheck
     do manifesto e a sondagem do portal.
  4. Escreve no log com o nome do app na frente, para o `run.log` dizer quem falou.

O `--tcp host:porta` na linha de comando troca o socket por uma porta, e existe para a bancada:
o Python do Windows não tem `AF_UNIX`, e é de lá que os testes sobem o app.

    from vssh import servidor

    class Pedido(servidor.Pedido):
        def atender(self, metodo):
            ...  # o que é do app; o portão e o /saude já passaram

    sys.exit(servidor.escutar(Pedido, sys.argv[1:]))
"""

import errno
import gzip
import hmac
import http.client
import http.server
import json
import os
import socket
import socketserver
import sys
import threading
import traceback
from datetime import datetime, timezone

from . import app as _app

__all__ = [
    'Pedido', 'escutar', 'endereco_do_ambiente', 'limpar_socket_orfao', 'ErroDeEndereco',
    'registrar', 'criar_log', 'pedir',
]

SEM_ENDERECO = 'SEM_ENDERECO'
SERVIDOR_ANTIGO = 'SERVIDOR_ANTIGO'
JA_ESCUTANDO = 'JA_ESCUTANDO'


# ── O log ─────────────────────────────────────────────────────────────────────────────────────

def registrar(mensagem, nome=None):
    """Uma linha no stderr com o nome do app na frente. O `run.log` é de todos os processos do
    app, e a linha sem dono é a que ninguém consegue atribuir."""
    sys.stderr.write('[%s] %s\n' % (nome or _app.ident(), mensagem))
    sys.stderr.flush()


def criar_log(arquivo='app.log', stdout=True, env=None):
    """Devolve `log(evento, detalhe=None)`, que escreve NDJSON em `<dados>/<arquivo>`.

    O `run.log` do lifecycle é rotacionado a cada start; este sobrevive a reinício, mora no
    diretório de dados e é lido por máquina: uma linha por evento, com a operação e o caminho
    que falharam, que é o que um frame minificado no console do navegador nunca diz. O retorno
    carrega `.caminho`, porque a primeira pergunta de quem depura é onde ele está.
    """
    diretorio = _app.dados(env)
    caminho = os.path.join(diretorio, arquivo)
    # O `http.server` atende cada pedido numa thread, e duas falhas ao mesmo tempo escrevem ao
    # mesmo tempo; sem a tranca, uma linha entra no meio da outra justamente no incidente em que
    # há muitas falhas juntas.
    tranca = threading.Lock()
    estado = {'arquivo': None}

    def log(evento, detalhe=None):
        entrada = {
            'ts': datetime.now(timezone.utc).isoformat(timespec='milliseconds').replace('+00:00', 'Z'),
            'event': evento,
        }
        if detalhe:
            entrada.update(detalhe)
        # `default=str` para um objeto que não serializa (um `Path`, uma exceção) virar texto em
        # vez de derrubar o log; separadores compactos porque é o que o lado Node escreve, e um
        # `grep` que funciona num tem de funcionar no outro.
        linha = json.dumps(entrada, ensure_ascii=False, default=str, separators=(',', ':')) + '\n'
        linha = _app._utf8(linha).decode('utf-8')
        if stdout:
            sys.stdout.write(linha)
            sys.stdout.flush()
        with tranca:
            try:
                if estado['arquivo'] is None:
                    os.makedirs(diretorio, exist_ok=True)
                    estado['arquivo'] = open(caminho, 'a', encoding='utf-8')
                estado['arquivo'].write(linha)
                estado['arquivo'].flush()
            except OSError:
                pass  # se nem o log grava, seguir servindo vale mais que morrer pelo diagnóstico

    log.caminho = caminho
    return log


# ── O endereço ────────────────────────────────────────────────────────────────────────────────

class ErroDeEndereco(RuntimeError):
    """Falha ao descobrir ou tomar o endereço deste app. O `codigo` é contrato; a mensagem é
    para gente."""

    def __init__(self, mensagem, codigo):
        super().__init__(mensagem)
        self.codigo = codigo


def endereco_do_ambiente(env=None):
    """O caminho do socket que o lifecycle mandou (`VSSH_APP_SOCKET`).

    Um `VSSH_APP_PORT` presente e sozinho é um servidor cujo `vssh-app-run` é antigo demais, e a
    mensagem diz isso pelo nome: o conserto é no provisionamento, e procurá-lo dentro do app é o
    que custa a tarde de quem depura.
    """
    env = os.environ if env is None else env
    caminho = (env.get('VSSH_APP_SOCKET') or '').strip()
    if caminho:
        return caminho
    if (env.get('VSSH_APP_PORT') or '').strip():
        raise ErroDeEndereco(
            'Veio VSSH_APP_PORT, mas não VSSH_APP_SOCKET: o vssh-app-run deste servidor é antigo. '
            'O endereço de um app é um socket unix; atualize os binários de infra do servidor.',
            SERVIDOR_ANTIGO)
    raise ErroDeEndereco(
        'VSSH_APP_SOCKET não definido (ou use --tcp host:porta na bancada).', SEM_ENDERECO)


class _ConexaoDoSocket(http.client.HTTPConnection):
    def __init__(self, caminho, prazo):
        super().__init__('localhost', timeout=prazo)
        self._caminho = caminho

    def connect(self):
        self.sock = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
        self.sock.settimeout(self.timeout)
        self.sock.connect(self._caminho)


def pedir(rota, metodo='GET', corpo=None, cabecalhos=None, env=None, prazo=30):
    """Um pedido ao backend do próprio app, no socket do lifecycle e com o token dele.

    É por aqui que um comando do app (`contributes.comandos`) conversa com o backend: o
    `vssh-app-comando` põe `VSSH_APP_SOCKET` e `VSSH_APP_TOKEN` no ambiente do comando, como o
    `vssh-app-run` põe no do backend. Um `dict` ou uma `list` em `corpo` vai como JSON, com os
    separadores compactos dos dois runtimes; `bytes` e `str` vão como vieram. Devolve
    `(status, cabecalhos, bytes)`, com os nomes dos cabeçalhos em minúsculas.
    """
    env = os.environ if env is None else env
    caminho = endereco_do_ambiente(env)
    h = {k: v for k, v in (cabecalhos or {}).items()}
    token = env.get('VSSH_APP_TOKEN', '')
    if token:
        h['X-Vssh-App-Token'] = token
    if isinstance(corpo, (dict, list)):
        corpo = json.dumps(corpo, ensure_ascii=False, separators=(',', ':')).encode('utf-8')
        h.setdefault('Content-Type', 'application/json')
    elif isinstance(corpo, str):
        corpo = corpo.encode('utf-8')
    conexao = _ConexaoDoSocket(caminho, prazo)
    try:
        conexao.request(metodo, rota, body=corpo, headers=h)
        r = conexao.getresponse()
        return r.status, {k.lower(): v for k, v in r.getheaders()}, r.read()
    finally:
        conexao.close()


def limpar_socket_orfao(caminho):
    """Remove um socket que existe e que ninguém atende. Devolve `inexistente`, `vivo` ou
    `removido`.

    A checagem é uma tentativa de conexão, e nunca um `exists`: apagar pelo simples fato de o
    arquivo existir mataria a instância que está atendendo agora, e o sintoma ("o app reinicia
    sozinho quando alguém o abre duas vezes") não aponta para cá.
    """
    if not os.path.lexists(caminho):
        return 'inexistente'
    familia = getattr(socket, 'AF_UNIX', None)
    if familia is None:
        return 'inexistente'
    sonda = socket.socket(familia, socket.SOCK_STREAM)
    sonda.settimeout(2.0)
    try:
        sonda.connect(caminho)
        return 'vivo'
    except socket.timeout:
        return 'vivo'   # alguém aceitou e travou: de pé, só ocupado
    except OSError as e:
        if e.errno == errno.EAGAIN:
            return 'vivo'   # a fila de conexões cheia: há quem escute, e o socket é dele
        try:
            os.unlink(caminho)
            return 'removido'
        except FileNotFoundError:
            return 'inexistente'
    finally:
        sonda.close()


# ── Os servidores ─────────────────────────────────────────────────────────────────────────────

class _Comum(socketserver.ThreadingMixIn):
    """Uma thread por conexão, e um cliente que some não vira traceback no `run.log`."""
    daemon_threads = True
    request_queue_size = 64

    def handle_error(self, request, client_address):
        # Fechar a aba no meio de um SSE, ou desistir de um download, é o gatilho mais comum e o
        # mais inocente. Qualquer outra exceção continua indo ao stderr com o traceback inteiro:
        # um defeito de verdade não aprende a se esconder atrás desta conveniência.
        erro = sys.exc_info()[1]
        if isinstance(erro, (ConnectionError, TimeoutError)):
            return
        super().handle_error(request, client_address)


class _ServidorUnix(_Comum, socketserver.TCPServer):
    """HTTP sobre socket unix."""
    address_family = getattr(socket, 'AF_UNIX', None)   # inexistente no Python do Windows (bancada)
    allow_reuse_address = False

    def server_bind(self):
        caminho = self.server_address
        antigo = os.umask(0o077)
        try:
            self.socket.bind(caminho)
        finally:
            os.umask(antigo)
        # O diretório 0700 já protege; isto é a segunda defesa, para o dia em que ele mudar de
        # modo por outra razão.
        os.chmod(caminho, 0o600)

    def get_request(self):
        # Num `AF_UNIX` o endereço do par é a string vazia, e o `BaseHTTPRequestHandler` supõe
        # uma tupla `(host, porta)`: o `address_string()` da stdlib quebra dentro do tratamento
        # de um pedido que ia bem. A tupla diz o que há do outro lado, que é nada.
        conexao, _ = super().get_request()
        return conexao, ('socket-unix', 0)


class _ServidorTcp(_Comum, http.server.HTTPServer):
    """Só para a bancada: o Python do Windows não tem AF_UNIX."""
    allow_reuse_address = True


class _Contado:
    """O `rfile` de um pedido com corpo, contando o que o app leu dele. O que sobrar é lido e
    descartado depois da resposta (`Pedido._descartar_o_corpo`)."""

    def __init__(self, f):
        self._f = f
        self.lidos = 0

    def _contar(self, dados):
        self.lidos += len(dados)
        return dados

    def read(self, *a):
        return self._contar(self._f.read(*a))

    def read1(self, *a):
        return self._contar(self._f.read1(*a))

    def readline(self, *a):
        return self._contar(self._f.readline(*a))

    def readlines(self, *a):
        linhas = self._f.readlines(*a)
        self.lidos += sum(len(x) for x in linhas)
        return linhas

    def readinto(self, b):
        n = self._f.readinto(b)
        self.lidos += n or 0
        return n

    def readinto1(self, b):
        n = self._f.readinto1(b)
        self.lidos += n or 0
        return n

    def __iter__(self):
        return self

    def __next__(self):
        linha = self.readline()
        if not linha:
            raise StopIteration
        return linha

    def __getattr__(self, nome):
        return getattr(self._f, nome)


# ── O handler base ────────────────────────────────────────────────────────────────────────────

# Um JSON grande sai comprimido daqui para quem aceita gzip. Entre a estação e o navegador há o túnel
# até o portal e o enlace do portal até a borda, e só da borda em diante alguém comprimiria: uma
# transcrição de 3 h são 2 MB nesses dois trechos, e 0,4 MB em gzip. Abaixo do piso a compressão não
# poupa um pacote que se note, e o nível 5 custa 25 ms em 2 MB.
COMPRIMIR_DE = 8 * 1024
NIVEL_DO_GZIP = 5


def _aceita_gzip(aceita):
    """O `Accept-Encoding` pede gzip? `gzip;q=0` é a recusa dele, e `*` vale para o que não foi dito."""
    pesos = {}
    for parte in (aceita or '').split(','):
        nome, *parametros = [x.strip().lower() for x in parte.split(';')]
        peso = 1.0
        for x in parametros:
            if x.startswith('q='):
                try:
                    peso = float(x[2:])
                except ValueError:
                    peso = 0.0
        pesos[nome] = peso
    return pesos.get('gzip', pesos.get('*', 0.0)) > 0


class Pedido(http.server.BaseHTTPRequestHandler):
    """HTTP/1.1 com keep-alive, log calado por pedido, o portão de token e o `/saude`.

    O app herda e implementa `atender(metodo)`; quando ele é chamado, o portão já passou e o
    `/saude` já foi respondido. `saude()` devolve o dicionário do healthcheck, e o app o estende
    com o que sabe de si (`sessoes`, `processos`). `cabecalhos_fixos` vai em toda resposta que
    esta classe monta, e `recusa` é a frase do 403 do portão.
    """
    protocol_version = 'HTTP/1.1'
    sys_version = ''
    server_version = 'vssh-app'
    cabecalhos_fixos = {}
    recusa = 'Sem autorização.'

    # Entre um pedido e o seguinte de uma conexão keep-alive, a thread dela só espera a próxima
    # linha, e o cliente (o agente HTTP do proxy do portal) guarda conexões ociosas no pool dele.
    # Passado este prazo sem pedido, a conexão fecha e a thread sai junto. O prazo vale só na
    # espera pelo pedido: um SSE ou um terminal depois do `101` correm sem ele.
    #
    # Toda resposta anuncia o prazo em `Keep-Alive: timeout=<s>`, e o `http.Agent` do Node larga a
    # conexão parada um segundo antes dele. Quem guarda a conexão fecha antes de quem serve: o
    # fechamento do app leva uma ida pelo túnel até chegar ao portal, e um pedido que saísse nesse
    # intervalo encontraria a conexão já fechada do outro lado.
    conexao_ociosa_s = float(os.environ.get('VSSH_CONEXAO_OCIOSA_S') or 300)

    # Quanto o servidor espera por um pedaço do corpo que o app não quis ler.
    descarte_s = 10.0
    # Um corpo maior que isto não vale a leitura: a conexão fecha.
    descarte_max = 64 * 1024 * 1024
    _respondeu = False

    def send_response(self, code, message=None):
        self._respondeu = True
        super().send_response(code, message)
        if code != 101:
            self.send_header('Keep-Alive', 'timeout=%d' % int(self.conexao_ociosa_s))

    def handle(self):
        self.close_connection = False
        while not self.close_connection:
            if not self._chegou_pedido():
                return
            self.handle_one_request()

    def _chegou_pedido(self):
        try:
            self.connection.settimeout(self.conexao_ociosa_s)
            try:
                return bool(self.rfile.peek(1))
            finally:
                self.connection.settimeout(None)
        except (OSError, ValueError):
            return False

    # Uma linha por pedido é ruído num log que ninguém lê; erro sai pelo `log_error`.
    def log_message(self, fmt, *args):
        pass

    def log_error(self, fmt, *args):
        registrar(fmt % args, getattr(self.server, 'nome', None))

    def do_GET(self):     self._receber('GET')
    def do_HEAD(self):    self._receber('HEAD')
    def do_POST(self):    self._receber('POST')
    def do_PUT(self):     self._receber('PUT')
    def do_PATCH(self):   self._receber('PATCH')
    def do_DELETE(self):  self._receber('DELETE')
    def do_OPTIONS(self): self._receber('OPTIONS')

    # `token`, `nome` e `versao` são do servidor que `escutar` monta; um handler posto num
    # servidor montado à mão cai nos padrões do ambiente em vez de quebrar no primeiro pedido.
    def _receber(self, metodo):
        token = getattr(self.server, 'token', None)
        if token is None:
            token = os.environ.get('VSSH_APP_TOKEN', '')
        # `compare_digest` leva o mesmo tempo para qualquer palpite; um `!=` sairia no primeiro
        # byte diferente e contaria ao vizinho de loopback quantos bytes ele já acertou.
        # Em bytes, porque ele recusa um texto com acento, e o cabeçalho é de quem chama.
        recebido = self.headers.get('X-Vssh-App-Token', '')
        if token and not hmac.compare_digest(recebido.encode('utf-8', 'replace'), token.encode('utf-8', 'replace')):
            # O corpo do pedido recusado fica sem ler, e numa conexão keep-alive ele seria lido como
            # o começo do pedido seguinte: o pedido que o portal refaz com o token novo receberia
            # um 400 do `http.server`. A recusa fecha a conexão.
            self.close_connection = True
            self.responder_json(403, {'error': self.recusa}, {'X-Vssh-Token': 'recusado'})
            return
        if metodo == 'GET' and self.path.partition('?')[0] == '/saude':
            self.responder_json(200, self.saude())
            return
        self._respondeu = False
        rfile, contado = self.rfile, None
        em_pedacos = 'chunked' in (self.headers.get('Transfer-Encoding') or '').lower()
        try:
            tamanho = 0 if em_pedacos else max(0, int(self.headers.get('Content-Length') or 0))
        except ValueError:
            tamanho = 0
            self.close_connection = True   # sem saber onde o corpo acaba, não há pedido seguinte
        if em_pedacos or tamanho:
            contado = self.rfile = _Contado(rfile)
        try:
            self.atender(metodo)
        except (ConnectionError, TimeoutError):
            raise   # o cliente foi embora
        except Exception:
            # Um erro que o app não tratou vira uma resposta, com a pilha no `run.log`. Com a
            # resposta já começada não há status a mandar, e o corte diz que ela não chegou ao fim.
            self.close_connection = True
            registrar('%s %s: %s' % (metodo, self.path.partition('?')[0], traceback.format_exc().rstrip()),
                      getattr(self.server, 'nome', None))
            if not self._respondeu:
                self.responder_json(500, {'error': 'O app encontrou um erro inesperado.'})
        finally:
            self.rfile = rfile
        if contado is not None and not self.close_connection:
            self._descartar_o_corpo(em_pedacos, tamanho - contado.lidos, contado.lidos)

    def _descartar_o_corpo(self, em_pedacos, falta, lidos):
        """Lê e descarta o corpo que o app respondeu sem ler (um 404 a um POST, uma recusa pelo
        tamanho). Numa conexão keep-alive ele seria lido como o começo do pedido seguinte, que é de
        outra tela e receberia um erro sem causa."""
        try:
            self.connection.settimeout(self.descarte_s)
            try:
                if em_pedacos:
                    if lidos:
                        return   # o app começou a ler, e só ele sabe onde parou
                    while True:
                        tamanho = int(self.rfile.readline(65537).split(b';', 1)[0].strip() or b'0', 16)
                        if tamanho <= 0:
                            break
                        if not self._pular(tamanho + 2):   # o pedaço e o CRLF dele
                            return
                    while self.rfile.readline(65537) not in (b'\r\n', b'\n', b''):
                        pass
                elif falta > self.descarte_max:
                    self.close_connection = True
                elif falta > 0:
                    self._pular(falta)
            finally:
                self.connection.settimeout(None)
        except (OSError, ValueError):
            self.close_connection = True

    def _pular(self, falta):
        while falta > 0:
            pedaco = self.rfile.read(min(64 * 1024, falta))
            if not pedaco:
                self.close_connection = True
                return False
            falta -= len(pedaco)
        return True

    def saude(self):
        """O que o healthcheck responde. Estenda com o que este app sabe de si."""
        versao = getattr(self.server, 'versao', None) or _app.versao()
        return {'ok': True, 'versao': versao, 'pid': os.getpid()}

    def atender(self, metodo):
        """O que é do app. O padrão responde 404 a tudo."""
        self.responder_json(404, {'error': 'Rota desconhecida.'})

    def comprimir(self, corpo, cabecalhos=()):
        """`(corpo, cabeçalhos)` de um JSON já serializado, em gzip quando ele passa do piso e quem
        pediu aceita. `cabecalhos` são os da resposta: um corpo que já tem `Content-Encoding` fica
        como está. Quem monta a própria resposta passa por aqui."""
        if len(corpo) < COMPRIMIR_DE or any(k.lower() == 'content-encoding' for k in cabecalhos):
            return corpo, {}
        extra = {'Vary': 'Accept-Encoding'}
        if _aceita_gzip(self.headers.get('Accept-Encoding')):
            corpo = gzip.compress(corpo, NIVEL_DO_GZIP, mtime=0)
            extra['Content-Encoding'] = 'gzip'
        return corpo, extra

    def responder_json(self, status, obj, cabecalhos=None):
        corpo = _app._utf8(json.dumps(obj, ensure_ascii=False, separators=(',', ':')))
        corpo, da_compressao = self.comprimir(corpo, (*self.cabecalhos_fixos, *(cabecalhos or {})))
        self.send_response(status)
        self.send_header('Content-Type', 'application/json; charset=utf-8')
        for k, v in da_compressao.items():
            self.send_header(k, v)
        self.send_header('Content-Length', str(len(corpo)))
        for k, v in self.cabecalhos_fixos.items():
            self.send_header(k, v)
        for k, v in (cabecalhos or {}).items():
            self.send_header(k, v)
        if self.close_connection:
            self.send_header('Connection', 'close')
        self.end_headers()
        if self.command != 'HEAD':
            self.wfile.write(corpo)
        self.wfile.flush()


# ── Subir ─────────────────────────────────────────────────────────────────────────────────────

def _opcao(argv, nome):
    for i, a in enumerate(argv):
        if a == nome and i + 1 < len(argv):
            return argv[i + 1]
    return None


def escutar(pedido, argv=None, nome=None):
    """Sobe o servidor com o handler `pedido` e atende até o processo acabar.

    Devolve o código de saída: `0` no fim normal e também quando outra instância já atende no
    socket (o lifecycle lê `0` como "está de pé"); `2` quando não há onde escutar. A linha
    `[<nome>] versão <v> escutando em <onde>` no stdout é o que a bancada lê para descobrir a
    porta, e o que o `run.log` mostra de um app que subiu.
    """
    argv = sys.argv[1:] if argv is None else argv
    nome = nome or _app.ident()
    versao = _app.versao()

    tcp = _opcao(argv, '--tcp')
    if tcp:
        host, porta = tcp.rsplit(':', 1)
        srv = _ServidorTcp((host, int(porta)), pedido)
        onde = '%s:%d' % (host, srv.server_address[1])
    else:
        try:
            caminho = endereco_do_ambiente()
        except ErroDeEndereco as e:
            registrar(str(e), nome)
            return 2
        diretorio = os.path.dirname(caminho)
        if diretorio:
            os.makedirs(diretorio, mode=0o700, exist_ok=True)
        # O `vssh-app-run` já sondou o socket antes de subir; quem roda o app à mão chega aqui
        # direto, e a sondagem se repete porque custa nada e nunca derruba quem está atendendo.
        if limpar_socket_orfao(caminho) == 'vivo':
            registrar('já há um backend atendendo em %s.' % caminho, nome)
            return 0
        srv = _ServidorUnix(caminho, pedido)
        onde = caminho

    srv.nome = nome
    srv.versao = versao
    srv.token = os.environ.get('VSSH_APP_TOKEN', '')
    sys.stdout.write('[%s] versão %s escutando em %s\n' % (nome, versao, onde))
    sys.stdout.flush()
    try:
        srv.serve_forever(poll_interval=0.5)
    except KeyboardInterrupt:
        pass
    finally:
        srv.server_close()
    return 0
