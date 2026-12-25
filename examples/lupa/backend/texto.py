"""O texto de uma página escaneada ou de uma foto, lido na estação pelo Tesseract.

A resposta traz as linhas com a posição de cada palavra, em frações da largura e da altura da
imagem, para a página da Lupa pôr o texto por cima do desenho em qualquer zoom.

Ler uma página A4 custa perto de 2 s de um processador. Cada leitura fica no cache das miniaturas,
com a data do arquivo na chave, roda com a prioridade mais baixa, e para quando quem a pediu fecha
a conexão. O programa é opcional: a ficha do arquivo diz se a estação o tem, e sem ele a Lupa não
oferece a leitura.
"""

import io
import json
import os
import shutil
import subprocess
import threading

import miniaturas
import paginas
from miniaturas import SemFerramenta

#: O lado maior da imagem que vai ao Tesseract. Numa página A4 dá uns 200 pontos por polegada, a
#: resolução em que uma letra de corpo 8 ainda se lê.
LADO_DA_PAGINA = 2400
#: Uma foto traz a página inclinada e com margem em volta, e a letra ocupa menos dela.
LADO_DA_FOTO = 3500
#: Abaixo disto é uma captura de tela, com letra de 12 pixels, e o Tesseract a lê melhor em dobro.
LADO_PEQUENO = 1600
#: Uma palavra com confiança menor é sujeira do papel ou pedaço de figura.
CONFIANCA = 30
JUNTAS = 2
#: Os idiomas que a leitura usa, na ordem, entre os que a estação tem.
IDIOMAS = ("por", "eng", "spa")

_vagas = threading.BoundedSemaphore(JUNTAS)
_idiomas = None


def disponivel():
    return shutil.which("tesseract") is not None


def _idiomas_da_estacao():
    global _idiomas
    if _idiomas is None:
        try:
            r = subprocess.run(["tesseract", "--list-langs"], capture_output=True, text=True, timeout=10)
        except FileNotFoundError as e:
            raise SemFerramenta("tesseract-ocr") from e
        tem = set((r.stdout + r.stderr).split())
        _idiomas = "+".join(i for i in IDIOMAS if i in tem)
    if not _idiomas:
        raise SemFerramenta("tesseract-ocr-por")
    return _idiomas


def _imagem_da_pagina(caminho, n, desistiu):
    dados = paginas.executar(
        ["pdftoppm", "-f", str(n), "-l", str(n), "-singlefile", "-cropbox",
         "-scale-to", str(LADO_DA_PAGINA), "-gray", caminho], "poppler-utils", desistiu)
    if not dados.startswith(b"P5"):
        raise ValueError("o pdftoppm não desenhou a página")
    return dados


def _imagem_da_foto(caminho):
    try:
        from PIL import Image, ImageOps
    except ImportError as e:
        raise SemFerramenta("python3-pil") from e
    try:
        with Image.open(caminho) as im:
            im.draft("L", (LADO_DA_FOTO, LADO_DA_FOTO))
            im = ImageOps.exif_transpose(im)
            if "A" in im.getbands() or "transparency" in im.info:
                # O que é transparente aparece sobre branco: em preto, a letra preta some.
                im = im.convert("RGBA")
                im = Image.alpha_composite(Image.new("RGBA", im.size, "white"), im)
            im = im.convert("L")
            im.thumbnail((LADO_DA_FOTO, LADO_DA_FOTO))
            if max(im.size) < LADO_PEQUENO:
                im = im.resize((im.width * 2, im.height * 2), Image.LANCZOS)
            saida = io.BytesIO()
            im.save(saida, "PPM")
            return saida.getvalue()
    except SemFerramenta:
        raise
    except Exception as e:  # noqa: BLE001  o Pillow lança de tudo num arquivo torto
        raise ValueError(str(e)[:300]) from e


def _linhas(tsv):
    """As linhas do TSV do Tesseract: `{p, y, h, palavras: [[x, w, texto], …]}`, em frações."""
    largura = altura = 1
    linhas, atual, paragrafo = [], None, None
    contagem = -1
    for registro in tsv.split("\n")[1:]:
        c = registro.split("\t")
        if len(c) < 12:
            continue
        nivel = c[0]
        x, y, w, h = (int(v) for v in c[6:10])
        if nivel == "1":
            largura, altura = max(1, w), max(1, h)
        elif nivel == "4":
            atual = {"y": round(y / altura, 5), "h": round(h / altura, 5), "palavras": []}
            chave = (c[2], c[3])
        elif nivel == "5" and atual is not None and float(c[10]) >= CONFIANCA and c[11].strip():
            if not atual["palavras"]:
                if chave != paragrafo:
                    paragrafo = chave
                    contagem += 1
                atual["p"] = contagem
                linhas.append(atual)
            atual["palavras"].append([round(x / largura, 5), round(w / largura, 5), c[11].strip()])
    # Uma linha sem letra nem número é a borda de uma tabela ou uma mancha.
    return [ln for ln in linhas if any(ch.isalnum() for p in ln["palavras"] for ch in p[2])]


def _do_cache(destino):
    try:
        with open(destino, "rb") as fh:
            dados = fh.read()
        os.utime(destino)   # a poda conta a partir do último uso
        return dados
    except OSError:
        return None


def ler(caminho, n, desistiu=lambda: False):
    """O JSON `{linhas}` da página `n` de um PDF, ou da imagem inteira quando `n` é `None`.

    Lança `SemFerramenta`, `paginas.Desistiu`, ou `ValueError` quando a imagem não sai.
    """
    k = miniaturas.chave(caminho, os.stat(caminho), f"texto-{n or 0}")
    destino = os.path.join(miniaturas.PASTA, k[:2], k + ".json")
    guardado = _do_cache(destino)
    if guardado is not None:
        return guardado
    idiomas = _idiomas_da_estacao()
    with paginas.vaga(_vagas, desistiu):
        # Quem esperou a vez pode ter esperado por esta mesma página.
        guardado = _do_cache(destino)
        if guardado is not None:
            return guardado
        imagem = _imagem_da_pagina(caminho, n, desistiu) if n else _imagem_da_foto(caminho)
        tsv = paginas.executar(
            ["nice", "-n", "19", "tesseract", "-", "-", "--dpi", "200", "-l", idiomas, "tsv"],
            "tesseract-ocr", desistiu, entrada=imagem, env={**os.environ, "OMP_THREAD_LIMIT": "1"})
    dados = json.dumps({"linhas": _linhas(tsv.decode("utf-8", "replace"))},
                       ensure_ascii=False, separators=(",", ":")).encode("utf-8")

    def escrever(tmp):
        with open(tmp, "wb") as fh:
            fh.write(dados)
    miniaturas.gravar(destino, escrever)
    return dados
