"""As páginas de um PDF pesado, desenhadas na estação.

Um documento escaneado traz uma foto de vários megabytes por página, e desenhá-la no navegador custa
baixar a foto inteira e abri-la em dezenas de megabytes de memória. Aqui o `pdftoppm` lê do disco só
a página pedida e a entrega no tamanho da tela, em JPEG. A página da Lupa decide quais documentos
passam por aqui (`frontend/paginas-da-estacao.js`), e o texto, os links e a busca continuam no
pdf.js.

O pedido traz o tamanho da página inteira na tela e o recorte que a pessoa vê: com o zoom alto, só o
recorte é desenhado. A resposta não vai para o disco, porque o navegador já a guarda pela URL.
"""

import subprocess
import threading
import time

from miniaturas import SemFerramenta

#: O maior recorte que um pedido desenha, em pixels. Um canvas do pdf.js fica abaixo disto.
PIXELS = 40_000_000
#: O maior lado da página inteira. Acima dele o recorte ainda seria pequeno, e o desenho não.
LADO = 60_000
#: Quantas páginas a estação desenha ao mesmo tempo para esta pessoa.
JUNTAS = 3
PRAZO_S = 60

_vagas = threading.BoundedSemaphore(JUNTAS)


class Desistiu(Exception):
    """Quem pediu a página fechou a conexão antes de ela ficar pronta."""


def medidas(n, largura, altura, recorte):
    """`(n, largura, altura, (x, y, w, h))` em inteiros, ou `ValueError` quando não formam um pedido."""
    n, largura, altura = int(n), int(largura), int(altura)
    x, y, w, h = [int(v) for v in recorte.split(",")] if recorte else (0, 0, largura, altura)
    if n < 1 or not (0 < largura <= LADO and 0 < altura <= LADO):
        raise ValueError("página ou tamanho fora do limite")
    if x < 0 or y < 0 or w < 1 or h < 1 or w * h > PIXELS:
        raise ValueError("recorte fora do limite")
    return n, largura, altura, (x, y, w, h)


def desenhar(caminho, n, largura, altura, recorte, desistiu=lambda: False):
    """O JPEG do `recorte` da página `n`, com a página inteira em `largura` x `altura` pixels.

    `desistiu()` é perguntado enquanto o pedido espera a vez e enquanto o `pdftoppm` roda: quem
    rola depressa por um documento deixa páginas para trás, e elas não seguram a vaga da que está na
    tela. Lança `SemFerramenta`, `Desistiu`, ou `ValueError` quando a página não sai.
    """
    x, y, w, h = recorte
    while not _vagas.acquire(timeout=0.05):
        if desistiu():
            raise Desistiu()
    try:
        if desistiu():
            raise Desistiu()
        # `-cropbox` é a caixa que o pdf.js mostra. O `pdftoppm` sem ela usa a do papel, e a página
        # sairia deslocada do texto que se seleciona por cima.
        try:
            proc = subprocess.Popen(
                ["pdftoppm", "-f", str(n), "-l", str(n), "-singlefile", "-cropbox",
                 "-scale-to-x", str(largura), "-scale-to-y", str(altura),
                 "-x", str(x), "-y", str(y), "-W", str(w), "-H", str(h),
                 "-jpeg", "-jpegopt", "quality=85", caminho],
                stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
        except FileNotFoundError as e:
            raise SemFerramenta("poppler-utils") from e
        fim = time.monotonic() + PRAZO_S
        while True:
            try:
                dados, erro = proc.communicate(timeout=0.1)
                break
            except subprocess.TimeoutExpired:
                saiu = desistiu()
                if not saiu and time.monotonic() < fim:
                    continue
                proc.kill()
                proc.communicate()
                if saiu:
                    raise Desistiu() from None
                raise ValueError(f"a página {n} passou de {PRAZO_S} s") from None
    finally:
        _vagas.release()
    if proc.returncode != 0 or not dados.startswith(b"\xff\xd8"):
        raise ValueError(erro.decode("utf-8", "replace")[-300:] or "o pdftoppm não desenhou a página")
    return dados
