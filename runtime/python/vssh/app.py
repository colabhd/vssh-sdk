"""
Quem este app é, e onde ele guarda as coisas.

O `vssh-app-run` exporta a identidade (`VSSH_APP_ID`) e o diretório de dados
(`VSSH_APP_DATA_DIR`) ao subir o app; a versão vem do `vssh-app.json` instalado, que o portal
reescreve com o hash do conteúdo ao instalar. Ler as três coisas daqui, e de lugar nenhum mais,
é o que faz um app rodar igual sob o `vssh-app-run` e numa bancada que o sobe à mão.
"""

import json
import os
import re
import sys

__all__ = ['ident', 'dados', 'raiz', 'manifesto', 'versao', 'reler_credencial']

_MANIFESTO = 'vssh-app.json'


def raiz():
    """O diretório do pacote instalado: o que tem o `vssh-app.json`.

    Sobe a partir do script principal (`backend/agente.py` está um nível abaixo do manifesto, e
    um entrypoint mais fundo também é achado), e depois a partir do diretório corrente, que é o
    do pacote quando o `vssh-app-run` lança. Devolve `None` quando não há manifesto em nenhum dos
    dois caminhos: é o caso de um script solto, e aí não há pacote de que falar.
    """
    pontos = []
    principal = sys.modules.get('__main__')
    arquivo = getattr(principal, '__file__', None) or (sys.argv[0] if sys.argv else '')
    if arquivo:
        pontos.append(os.path.dirname(os.path.abspath(arquivo)))
    pontos.append(os.getcwd())
    for inicio in pontos:
        d = inicio
        while True:
            if os.path.isfile(os.path.join(d, _MANIFESTO)):
                return d
            pai = os.path.dirname(d)
            if pai == d:
                break
            d = pai
    return None


def manifesto():
    """O `vssh-app.json` instalado, como dicionário. Vazio quando não há."""
    r = raiz()
    if not r:
        return {}
    try:
        with open(os.path.join(r, _MANIFESTO), encoding='utf-8') as f:
            m = json.load(f)
        return m if isinstance(m, dict) else {}
    except (OSError, ValueError):
        return {}


def versao():
    """A `version` do pacote instalado, `dev` fora de um pacote.

    É o que o `/saude` responde e o que o portal compara com a versão que ele tem na imagem: o
    instalador a reescreve como `<semver>+g<hash do conteúdo>`, então um byte diferente é uma
    versão diferente.
    """
    return str(manifesto().get('version') or 'dev')


def ident(env=None):
    """O id do app: `VSSH_APP_ID`, ou o `id` do manifesto quando o ambiente não o exportou."""
    env = os.environ if env is None else env
    return str(env.get('VSSH_APP_ID') or manifesto().get('id') or 'app')


def dados(env=None):
    """O diretório de dados por usuário: `VSSH_APP_DATA_DIR`, ou `~/.vssh-apps/<id>/data`.

    Sobrevive a reinstalação e a reinício, ao contrário do diretório do pacote, que o portal
    troca inteiro a cada versão. É onde um app guarda o que não pode perder.
    """
    env = os.environ if env is None else env
    declarado = env.get('VSSH_APP_DATA_DIR')
    if declarado:
        return declarado
    return os.path.join(env.get('HOME') or os.path.expanduser('~'), '.vssh-apps', ident(env), 'data')


def _arquivo_env(env):
    """O `env` que o portal escreve a cada start, na pasta de estado do app: a que tem o diretório
    de dados, ou `~/.vssh-apps/<id>/`."""
    dados_ = env.get('VSSH_APP_DATA_DIR')
    if dados_:
        return os.path.join(os.path.dirname(os.path.normpath(dados_)), 'env')
    if env.get('VSSH_APP_ID') and env.get('HOME'):
        return os.path.join(env['HOME'], '.vssh-apps', env['VSSH_APP_ID'], 'env')
    return None


# Um disco antigo tem nomes em Latin-1. O Python guarda cada byte deles que não é UTF-8 como um
# substituto solto (U+DC80 a U+DCFF), que não cabe em JSON nem em URL. O agente do sistema os manda
# ao shell como caracteres de uso privado (`ops/comum.py`), e é assim que o caminho chega a um app.
_PRIVADO = 0x10FD80
_PARA_FORA = {0xDC80 + i: chr(_PRIVADO + i) for i in range(128)}
_PARA_DENTRO = {_PRIVADO + i: chr(0xDC80 + i) for i in range(128)}


def caminho_para_fora(texto):
    """Um caminho do disco como o ambiente o escreve: em JSON, numa URL ou na tela."""
    return texto if texto.isascii() else texto.translate(_PARA_FORA)


def caminho_para_dentro(texto):
    """Um caminho que veio do ambiente, pronto para o `open` e o `os.stat`."""
    return texto if texto.isascii() else texto.translate(_PARA_DENTRO)


def _utf8(texto):
    """Os bytes UTF-8 de `texto`. Um nome de arquivo que não é UTF-8 chega do `os.listdir` com
    substitutos soltos (`\\udcff`), que o `encode` recusa; eles saem como U+FFFD, que é o que o Node
    escreve no lugar."""
    try:
        return texto.encode('utf-8')
    except UnicodeEncodeError:
        return re.sub('[\ud800-\udfff]', '\ufffd', texto).encode('utf-8')


def reler_credencial(env=None):
    """Relê a credencial do portal (`VSSH_PORTAL_URL` e `VSSH_PORTAL_TOKEN`) do `env` do app e a
    põe em `env`. Devolve `True` quando o token mudou.

    Cada start do portal emite uma credencial nova, revoga a anterior e a grava no `env`, e um start
    que encontra o backend de pé não o substitui. Esse backend fica com a credencial revogada no
    ambiente do processo, e a fila, as métricas e o LLM a recebem de volta com 401. Quem recebe o
    401 chama esta função, e com a credencial nova tenta mais uma vez.
    """
    env = os.environ if env is None else env
    arquivo = _arquivo_env(env)
    if not arquivo:
        return False
    valores = {}
    try:
        with open(arquivo, encoding='utf-8') as f:
            for linha in f:
                chave, igual, valor = linha.rstrip('\n').partition('=')
                if igual and chave in ('VSSH_PORTAL_URL', 'VSSH_PORTAL_TOKEN'):
                    valores[chave] = valor
    except OSError:
        return False
    token = valores.get('VSSH_PORTAL_TOKEN')
    if not token or token == env.get('VSSH_PORTAL_TOKEN'):
        return False
    env['VSSH_PORTAL_TOKEN'] = token
    if valores.get('VSSH_PORTAL_URL'):
        env['VSSH_PORTAL_URL'] = valores['VSSH_PORTAL_URL']
    return True
