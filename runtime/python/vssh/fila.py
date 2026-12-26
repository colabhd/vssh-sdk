"""
A fila de processamento: delegar um container ao cluster, em vez de rodá-lo aqui.

O app declara `recursos.fila: true` no manifesto e recebe do portal, a cada subida,
`VSSH_PORTAL_URL` e `VSSH_PORTAL_TOKEN`: a URL pública do portal e a identidade deste app diante
dele. É com esse par que tudo aqui fala com `/api/fila/*`. Sem ele, `disponivel()` diz o motivo e
`submeter()` levanta `ErroDaFila`; um servidor com a fila desligada responde o mesmo, pela mesma
pergunta. O app pergunta antes de prometer um botão.

O trabalho é um container: a imagem do app, o comando, arquivos de entrada da estação e os nomes
das saídas que ele vai escrever em `saidas/`. O portal escolhe o sítio pela placa pedida e roda a
imagem como um Job do cluster, que ignora o ENTRYPOINT: o comando vai inteiro, e a imagem precisa
de bash e de curl ou python3. O comando roda num diretório com `entradas/` e `saidas/`, e
`VSSH_ENTRADAS` e `VSSH_SAIDAS` têm os caminhos absolutos. Os arquivos viajam pelo S3 do cluster,
por URLs que o portal assina; este módulo sobe as entradas e baixa as saídas com `urllib`, em
stream.

    from vssh import fila

    if fila.disponivel()['disponivel']:
        ident = fila.submeter({
            'nome': 'transcodificar',
            'imagem': 'ghcr.io/colabhd/ffmpeg:7',
            'comando': ['ffmpeg', '-i', 'entradas/v.mp4', 'saidas/v.webm'],
            'entradas': {'v.mp4': '/home/ana/videos/v.mp4'},
            'saidas': ['v.webm'],
            'gpu': {'quantidade': 1, 'memoriaMinGiB': 20},
            'cpu': '4', 'memoria': '8Gi', 'prazo': 3600,
        })
        final = fila.acompanhar(ident, ao_evento=lambda ev, job: print(ev, job['estado']))
        if final['estado'] == 'concluido':
            fila.baixar(ident, '/home/ana/videos/saida')

Estados de um job: `declarado`, `enviado`, `na_fila`, `rodando`, e os finais `concluido`,
`falhou` (com `motivo`: `prazo`, `imagem`, `memoria`, `espera`, `entrada:<nome>`, `codigo:<n>`,
`sumiu`) e `cancelado`. Dentro do container, `VSSH_ENTRADAS` e `VSSH_SAIDAS` apontam os dois
diretórios, e o diretório de trabalho é o pai deles.

Um trabalho que imprime linhas de `vssh.progresso` no stdout tem o progresso lido pelo portal: o
`ao_evento` de `acompanhar` recebe `progresso` com o job, e `job['progresso']` traz `feito`,
`total` e `etapa`. Quem já baixou as saídas chama `remover` para o dado sair do S3 na hora.

A vez de baixar: um app que baixa da internet (o Escriba baixando um vídeo) pede a vez ao portal
antes de começar, porque a saída do servidor é uma só e os downloads de todas as contas a dividem.
O portal concede as vagas do servidor revezando entre as pessoas (`docs/api/fila.md`). O app
renova o pedido a cada poucos segundos, enquanto espera e enquanto baixa, e o solta no fim; um
pedido sem renovação por 60 s vence, e uma vaga dura no máximo o dobro do download previsto.

    v = fila.pedir_vez_de_baixar('t1', tamanho_previsto=600_000_000)
    while not v['vaga']:
        time.sleep(5)
        v = fila.bater_vez_de_baixar(v['id'])     # {'id', 'vaga', 'posicao', 'prazoS'}
    ...                                           # baixa, chamando bater_vez_de_baixar a cada 15 s
    fila.soltar_vez_de_baixar(v['id'])

Só biblioteca padrão, como o resto do pacote.
"""

import http.client
import json
import os
import time
import urllib.error
import urllib.request

from . import app as _app

__all__ = ['ErroDaFila', 'disponivel', 'submeter', 'estado', 'acompanhar', 'log', 'cancelar', 'remover', 'baixar', 'listar',
           'pedir_vez_de_baixar', 'bater_vez_de_baixar', 'soltar_vez_de_baixar']

BLOCO = 4 * 1024 * 1024
# Os tempos são de silêncio no socket, e não de duração: um envio de gigabytes anda enquanto os
# bytes andam, e para quando o outro lado fica mudo por esse tanto. O SSE do portal manda um
# comentário a cada 15 s, e quatro batidas perdidas dizem que a conexão morreu sem avisar.
_TEMPO_HTTP = 60
_TEMPO_DE_SSE = 60
# A pausa entre duas tentativas de voltar a seguir um job, quando o portal não responde.
_PAUSA_DE_RECONEXAO_S = 5
# O que a rede faz com uma conexão já aberta: o silêncio que passou do tempo, a queda, a resposta
# cortada. Um erro do disco local fica de fora, porque não é o S3 que ele acusa.
_QUEDA = (TimeoutError, ConnectionError, http.client.HTTPException)


def _porque(e):
    return str(e) or type(e).__name__


class ErroDaFila(Exception):
    """Uma recusa do portal (`status`, `mensagem`) ou a ausência da credencial (`status` 0)."""

    def __init__(self, status, mensagem, extra=None):
        super().__init__(mensagem)
        self.status = status
        self.mensagem = mensagem
        self.extra = extra or {}


def _credencial(env=None):
    env = os.environ if env is None else env
    url = (env.get('VSSH_PORTAL_URL') or '').rstrip('/')
    token = env.get('VSSH_PORTAL_TOKEN') or ''
    if not url or not token:
        return None
    return url, token


# O SDK se apresenta pelo nome. O portal fica atrás do Cloudflare, e a regra de bots dele
# recusa o `Python-urllib/3.x` que o urllib manda por padrão (erro 1010, "browser signature
# banned"); um nome próprio passa, e diz no log do portal quem chamou.
_AGENTE = 'vssh-sdk-fila/python'


def _texto_curto(texto):
    """O corpo de um erro que não veio em JSON, quando ele serve de mensagem. A página de erro de quem
    fica na frente do portal é HTML, e o motivo de um trabalho vai para uma notificação."""
    t = texto.strip()
    return '' if t.startswith('<') else t[:300]


def _pedir(metodo, rota, corpo=None, env=None, stream=False):
    """Um pedido ao portal. Um 401 relê a credencial do `env` do app (`app.reler_credencial`), e
    com uma credencial nova o pedido vai mais uma vez."""
    try:
        return _pedir_uma_vez(metodo, rota, corpo, env, stream)
    except ErroDaFila as e:
        if e.status != 401 or not _app.reler_credencial(env):
            raise
    return _pedir_uma_vez(metodo, rota, corpo, env, stream)


def _pedir_uma_vez(metodo, rota, corpo=None, env=None, stream=False):
    cred = _credencial(env)
    if not cred:
        raise ErroDaFila(0, 'o app não tem credencial da fila: declare recursos.fila no manifesto e reinicie o app')
    url, token = cred
    dados = None
    cabecalhos = {'Authorization': 'Bearer ' + token, 'Accept': 'application/json', 'User-Agent': _AGENTE}
    if corpo is not None:
        dados = json.dumps(corpo).encode('utf-8')
        cabecalhos['Content-Type'] = 'application/json'
    req = urllib.request.Request(url + '/api/fila' + rota, data=dados, method=metodo, headers=cabecalhos)
    try:
        r = urllib.request.urlopen(req, timeout=_TEMPO_DE_SSE if stream else _TEMPO_HTTP)
        if stream:
            return r
        with r:
            texto = r.read().decode('utf-8')
    except urllib.error.HTTPError as e:
        texto = e.read().decode('utf-8', 'replace')
        try:
            j = json.loads(texto)
        except ValueError:
            j = {}
        j = j if isinstance(j, dict) else {}
        raise ErroDaFila(e.code, j.get('error') or _texto_curto(texto) or 'o portal respondeu %d' % e.code,
                         {k: v for k, v in j.items() if k != 'error'})
    except urllib.error.URLError as e:
        raise ErroDaFila(0, 'o portal não respondeu: %s' % e.reason)
    except (OSError, http.client.HTTPException) as e:
        raise ErroDaFila(0, 'o portal não respondeu: %s' % _porque(e))
    try:
        return json.loads(texto) if texto else None
    except ValueError:
        raise ErroDaFila(0, 'o portal respondeu algo que não é JSON: %s' % texto[:200])


def disponivel(env=None):
    """`{'disponivel': bool, 'motivo': str | None, 'cluster': str | None, 'gpus': [...], 'quotas': {...}, 'uso': {...}}`.

    Nunca levanta: sem credencial, ou com o portal fora, responde `disponivel: False` com o motivo.
    """
    if not _credencial(env):
        return {'disponivel': False, 'motivo': 'o app não declarou recursos.fila no manifesto (ou ainda não foi reiniciado)',
                'cluster': None, 'gpus': [], 'quotas': {}, 'uso': {}}
    try:
        r = _pedir('GET', '', env=env)
    except ErroDaFila as e:
        return {'disponivel': False, 'motivo': e.mensagem, 'cluster': None, 'gpus': [], 'quotas': {}, 'uso': {}}
    return {
        'disponivel': bool(r.get('disponivel')),
        'motivo': r.get('motivo'),
        'cluster': r.get('cluster'),
        'gpus': r.get('gpus') or [],
        'quotas': r.get('quotas') or {},
        'uso': r.get('uso') or {},
    }


def _entradas_de(trabalho):
    """`{'nome': caminho}` ou `[caminho, ...]` (nome = basename; colisão levanta)."""
    bruto = trabalho.get('entradas') or {}
    if isinstance(bruto, dict):
        pares = list(bruto.items())
    else:
        pares = [(os.path.basename(c), c) for c in bruto]
    vistos = set()
    for nome, caminho in pares:
        if nome in vistos:
            raise ErroDaFila(400, 'duas entradas com o mesmo nome: %s' % nome)
        vistos.add(nome)
        if not os.path.isfile(caminho):
            raise ErroDaFila(400, 'entrada não encontrada: %s' % caminho)
    return pares


class _Contado:
    """O arquivo que sobe, contando os bytes que o `http.client` lê dele para o socket."""

    def __init__(self, f, ao_ler):
        self._f, self._ao_ler = f, ao_ler

    def read(self, n=-1):
        bloco = self._f.read(n)
        if bloco:
            self._ao_ler(len(bloco))
        return bloco


def _avisar(ao_progresso, evento):
    if ao_progresso:
        try:
            ao_progresso(evento)
        except Exception as e:  # o app que ouve não derruba o envio
            print('[vssh.fila] ao_progresso falhou: %s' % e)


def _subir(url, caminho, ao_progresso=None, nome=None):
    """Sobe uma entrada. Com `ao_progresso`, avisa `{'fase': 'enviando', 'nome', 'arquivo',
    'enviados', 'total'}` no máximo uma vez por segundo enquanto os bytes saem, e `{'fase':
    'entrada', 'nome', 'arquivo', 'bytes'}` quando o S3 aceita o arquivo."""
    tamanho = os.path.getsize(caminho)
    nome = nome or os.path.basename(caminho)
    conta = {'enviados': 0, 'aviso': time.monotonic()}

    def ao_ler(n):
        conta['enviados'] += n
        agora = time.monotonic()
        if agora - conta['aviso'] >= 1.0:
            conta['aviso'] = agora
            _avisar(ao_progresso, {'fase': 'enviando', 'nome': nome, 'arquivo': caminho,
                                   'enviados': conta['enviados'], 'total': tamanho})

    with open(caminho, 'rb') as f:
        req = urllib.request.Request(url, data=_Contado(f, ao_ler) if ao_progresso else f, method='PUT',
                                     headers={'Content-Length': str(tamanho), 'Content-Type': 'application/octet-stream'})
        try:
            with urllib.request.urlopen(req, timeout=_TEMPO_HTTP) as r:
                if r.status not in (200, 201, 204):
                    raise ErroDaFila(r.status, 'o S3 recusou a entrada %s' % caminho)
        except urllib.error.HTTPError as e:
            raise ErroDaFila(e.code, 'o S3 recusou a entrada %s (%d)' % (caminho, e.code))
        except urllib.error.URLError as e:
            raise ErroDaFila(0, 'o S3 não respondeu ao subir %s: %s' % (caminho, e.reason))
        except _QUEDA as e:
            raise ErroDaFila(0, 'o S3 não respondeu ao subir %s: %s' % (caminho, _porque(e)))
    _avisar(ao_progresso, {'fase': 'entrada', 'nome': nome, 'arquivo': caminho, 'bytes': tamanho})


def submeter(trabalho, ao_progresso=None, env=None):
    """Declara, sobe as entradas e inicia. Devolve o id do job.

    `trabalho` leva `imagem` e `comando` (obrigatórios), `args`, `env`, `entradas` (dict nome →
    caminho, ou lista de caminhos), `saidas` (nomes em `saidas/`), `gpu` (`{'quantidade', 'tipo'}`,
    com `tipo` um tipo ou uma lista, ou `{'quantidade', 'memoriaMinGiB'}`), `cpu`, `memoria`,
    `disco`, `prazo` (segundos de execução), `estimativaS` (quanto o comando deve
    rodar, em segundos, de onde sai o início estimado de quem espera atrás), `nome`, `abrir` (onde o clique no
    aviso de fim leva, um caminho dentro do app) e `saidasAoVivo` (cada saída sobe
    assim que aparece em `saidas/`, e `baixar` a alcança com o job rodando; o
    comando a escreve fora e a renomeia para dentro). O que o portal recusa vem
    como `ErroDaFila` com a mensagem dele, antes de qualquer byte subir.
    """
    pares = _entradas_de(trabalho)
    pedido = {k: v for k, v in trabalho.items() if k != 'entradas'}
    pedido['entradas'] = [nome for nome, _ in pares]
    decl = _pedir('POST', '/jobs', pedido, env=env)
    ident = decl['id']
    urls = {e['nome']: e['url'] for e in decl.get('entradas', [])}
    teto = decl.get('maxEntradaBytes')
    try:
        for nome, caminho in pares:
            if teto and os.path.getsize(caminho) > teto:
                raise ErroDaFila(413, 'a entrada %s passa do teto de %d bytes' % (caminho, teto))
            _subir(urls[nome], caminho, ao_progresso, nome)
        _pedir('POST', '/jobs/%s/iniciar' % ident, env=env)
    except Exception:
        # O que ficou declarado não pode contar na cota de quem nem chegou a submeter.
        try:
            _pedir('DELETE', '/jobs/%s' % ident, env=env)
        except ErroDaFila:
            pass
        raise
    return ident


def estado(ident, env=None):
    """O job como o portal o vê: `id`, `estado`, `motivo`, `saidas`, `faltantes`, datas."""
    return _pedir('GET', '/jobs/%s' % ident, env=env)


def _eventos(rota, env=None):
    """Itera `(evento, dados)` de um SSE do portal até ele fechar, ou até ficar mudo por
    `_TEMPO_DE_SSE`: quem segue o job reabre, e o portal manda o estado atual ao conectar."""
    r = _pedir('GET', rota, env=env, stream=True)
    with r:
        evento, linhas = None, []
        try:
            for crua in r:
                linha = crua.decode('utf-8').rstrip('\r\n')
                if linha == '':
                    if evento is not None:
                        try:
                            dados = json.loads(''.join(linhas)) if linhas else None
                        except ValueError:
                            dados = None
                        yield evento, dados
                    evento, linhas = None, []
                    continue
                if linha.startswith(':'):
                    continue
                if linha.startswith('event:'):
                    evento = linha[6:].strip()
                elif linha.startswith('data:'):
                    linhas.append(linha[5:].strip())
        except (OSError, http.client.HTTPException):
            return


def acompanhar(ident, ao_evento=None, env=None):
    """Segue o job até um estado final e o devolve. `ao_evento(evento, job)` a cada mudança.

    Um blip de rede entre o app e o portal não é o fim do job: o SSE reabre e continua do estado
    atual, que o portal manda ao conectar. Enquanto o portal não responde (um deploy, a rede), a
    tentativa se repete; uma recusa dele (o job que não existe, a credencial revogada) levanta.
    """
    while True:
        final = None
        try:
            for evento, dados in _eventos('/jobs/%s/eventos' % ident, env=env):
                if ao_evento and dados is not None:
                    try:
                        ao_evento(evento, dados)
                    except Exception:
                        pass
                if evento in ('concluido', 'falhou', 'cancelado'):
                    final = dados
            if final is not None:
                return final
            atual = estado(ident, env=env)
        except ErroDaFila as e:
            if 0 < e.status < 500:
                raise
            time.sleep(_PAUSA_DE_RECONEXAO_S)
            continue
        if atual.get('estado') in ('concluido', 'falhou', 'cancelado'):
            return atual
        # O SSE fechou com o job em curso. A pausa vale aqui também: um portal que fecha cada conexão
        # assim que a abre receberia um laço de pedidos.
        time.sleep(_PAUSA_DE_RECONEXAO_S)


def log(ident, env=None):
    """As linhas do container principal, como iterador; segue o pod enquanto ele vive."""
    for evento, dados in _eventos('/jobs/%s/log' % ident, env=env):
        if evento == 'linha' and dados:
            yield dados.get('linha', '')
        elif evento == 'error' and dados:
            raise ErroDaFila(0, dados.get('error') or 'erro no log')


def cancelar(ident, env=None):
    """Cancela; `True` quando o portal aceitou (um job já terminado também responde `True`)."""
    r = _pedir('POST', '/jobs/%s/cancelar' % ident, env=env)
    return bool(r and r.get('success'))


def remover(ident, env=None):
    """Apaga do S3 as entradas e as saídas de um job terminado, sem esperar a faxina da retenção.
    Serve a quem já baixou o que precisava e não quer o dado no cluster nem mais um minuto. Um job
    em curso responde 409: cancele antes."""
    r = _pedir('DELETE', '/jobs/%s' % ident, env=env)
    return bool(r and r.get('removido'))


def baixar(ident, destino, nomes=None, env=None):
    """Baixa as saídas para `destino` (criado se preciso) e devolve os caminhos gravados. Num job
    com `saidasAoVivo`, também com ele rodando: as que já subiram."""
    r = _pedir('GET', '/jobs/%s/saidas' % ident, env=env)
    os.makedirs(destino, exist_ok=True)
    gravados = []
    for s in r.get('saidas', []):
        if nomes is not None and s['nome'] not in nomes:
            continue
        caminho = os.path.join(destino, s['nome'])
        # A saída desce com outro nome e toma o dela inteira: um download cortado não deixa no destino
        # um arquivo pela metade com cara de pronto.
        parcial = '%s.%d.parcial' % (caminho, os.getpid())
        try:
            with urllib.request.urlopen(s['url'], timeout=_TEMPO_HTTP) as resp, open(parcial, 'wb') as f:
                total = resp.headers.get('Content-Length')
                recebidos = 0
                while True:
                    b = resp.read(BLOCO)
                    if not b:
                        break
                    recebidos += len(b)
                    f.write(b)
            # O `read(n)` do `http.client` devolve vazio numa conexão que caiu, como no fim do corpo.
            if total and total.isdigit() and recebidos < int(total):
                raise ConnectionError('a conexão caiu com %d de %s bytes' % (recebidos, total))
            os.replace(parcial, caminho)
        except urllib.error.HTTPError as e:
            raise ErroDaFila(e.code, 'o S3 recusou a saída %s (%d)' % (s['nome'], e.code))
        except urllib.error.URLError as e:
            raise ErroDaFila(0, 'o S3 não respondeu ao baixar %s: %s' % (s['nome'], e.reason))
        except _QUEDA as e:
            raise ErroDaFila(0, 'o S3 não respondeu ao baixar %s: %s' % (s['nome'], _porque(e)))
        finally:
            try:
                os.unlink(parcial)
            except OSError:
                pass   # já tomou o nome dela
        gravados.append(caminho)
    return gravados


def listar(env=None):
    """Os jobs deste app para este usuário, do mais novo ao mais velho."""
    r = _pedir('GET', '/jobs', env=env)
    return r.get('jobs', []) if r else []


def pedir_vez_de_baixar(ident, tamanho_previsto=None, env=None):
    """Pede a vez de baixar no servidor. `ident` é o nome que o app dá ao download (1 a 64 letras,
    números, `.`, `-`, `_` ou `:`), e `tamanho_previsto`, em bytes, dá o prazo da vaga. Devolve
    `{'id', 'vaga', 'posicao', 'prazoS'}`: com a vaga, ou a posição na espera (1 é o próximo).
    Levanta `ErroDaFila`, com `status` 0 quando o portal não respondeu e 503 quando a vez está fora."""
    corpo = {'ident': ident}
    if tamanho_previsto:
        corpo['tamanhoPrevisto'] = tamanho_previsto
    return _pedir('POST', '/downloads', corpo, env=env)


def bater_vez_de_baixar(id_do_pedido, env=None):
    """Renova o pedido (o `id` que `pedir_vez_de_baixar` devolveu) e devolve a vez de agora. Um pedido
    que venceu (sem renovação por 60 s, ou passado o prazo da vaga) levanta `ErroDaFila` com `status`
    404: peça de novo, e o novo pedido entra no fim da fila."""
    return _pedir('POST', '/downloads/%s/batimento' % id_do_pedido, {}, env=env)


def soltar_vez_de_baixar(id_do_pedido, env=None):
    """Solta a vaga, ou desiste da espera. Soltar o que já não existe não é erro."""
    _pedir('DELETE', '/downloads/%s' % id_do_pedido, env=env)
