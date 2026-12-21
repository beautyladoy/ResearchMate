"""Convert user-selected papers into Codex text and image inputs."""
import base64
from pathlib import Path
import shutil
import subprocess
from xml.etree import ElementTree
import zipfile


def text_input(text):
    return {"type": "text", "text": text, "text_elements": []}


def poppler(tool, args):
    exe = shutil.which(tool)
    if not exe:
        raise ValueError("读取 PDF 需要 Poppler 或 TeX Live 自带的 " + tool)
    result = subprocess.run([exe, *args], stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                            timeout=120, creationflags=subprocess.CREATE_NO_WINDOW)
    if result.returncode:
        raise ValueError("无法打开 PDF，请检查密码或文件是否完整。")
    return result.stdout


def batches(path):
    """Yield bounded groups in reading order. Scan-only pages are sent as images."""
    path = Path(path)
    ext = path.suffix.lower()
    if ext == ".pdf":
        pages = poppler("pdftotext", ["-enc", "UTF-8", str(path), "-"]).decode("utf-8-sig").split("\f")
        if pages and not pages[-1].strip():
            pages.pop()
    elif ext == ".docx":
        with zipfile.ZipFile(path) as z:
            if z.getinfo("word/document.xml").file_size > 64 * 1024 * 1024:
                raise ValueError("Word 文档过大。")
            root = ElementTree.fromstring(z.read("word/document.xml"))
        ns = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"
        pages = ["\n".join("".join(t.text or "" for t in p.iter(ns+"t")) for p in root.iter(ns+"p"))]
    elif ext in (".txt", ".md"):
        data = path.read_bytes()
        if data.startswith((b"\xff\xfe", b"\xfe\xff")):
            pages = [data.decode("utf-16")]
        else:
            try:
                pages = [data.decode("utf-8-sig")]
            except UnicodeDecodeError:
                pages = [data.decode("gb18030")]
    else:
        raise ValueError("请选择 PDF、DOCX、TXT 或 Markdown 文件。")
    group, size, images = [], 0, 0
    for n, body in enumerate(pages, 1):
        prefix = f"《{path.name}》" + (f" 第 {n} 页" if ext == ".pdf" else "")
        if ext == ".pdf" and len(body.strip()) < 20:
            if group and (images >= 3 or size > 36000):
                yield group
                group, size, images = [], 0, 0
            jpg = poppler("pdftoppm", ["-f", str(n), "-l", str(n), "-singlefile", "-scale-to", "1800", "-jpeg", str(path)])
            if not jpg.startswith(b"\xff\xd8"):
                raise ValueError(f"无法读取扫描页 {n}。")
            group.extend([text_input(prefix), {"type": "image", "url": "data:image/jpeg;base64," + base64.b64encode(jpg).decode()}])
            images += 1
        else:
            for pos in range(0, len(body.strip()), 36000):
                fragment = body.strip()[pos:pos+36000]
                if size + len(fragment) > 40000 and group:
                    yield group
                    group, size, images = [], 0, 0
                group.append(text_input(prefix + "\n" + fragment))
                size += len(fragment)
    if group:
        yield group
