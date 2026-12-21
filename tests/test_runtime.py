"""Validate the bundled Python without relying on a developer PATH."""
import json
import os
from pathlib import Path
import subprocess
import tempfile
import unittest

from test_services import pdf_fixture

ROOT = Path(__file__).resolve().parents[1]
APP = Path(os.getenv("RESEARCHMATE_TEST_APP", ROOT / "dist/ResearchMate/ResearchMate.exe"))
PYTHON = APP.parent / "runtime/python.exe"


@unittest.skipUnless(PYTHON.exists(), "Build the Windows runtime first")
class RuntimeTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.home = Path(tmp.name)
        self.env = dict(os.environ, RESEARCHMATE_HOME=tmp.name, PATH=os.environ["SystemRoot"] + r"\System32")
        for name in ("RESEARCHMATE_PYTHON", "DEEPSEEK_API_KEY", "OPENAI_API_KEY", "CODEX_API_KEY"):
            self.env.pop(name, None)

    def invoke(self, *args, data=b""):
        result = subprocess.run([PYTHON, "-E", "-s", "-B", *args], cwd=self.home,
                                env=self.env, input=data, capture_output=True, timeout=45)
        self.assertEqual(result.returncode, 0, result.stderr.decode("utf-8", errors="replace"))
        return result.stdout

    def test_native_service(self):
        report = json.loads(self.invoke("-m","researchmate","check",data=b'{"provider":"local"}\n'))
        self.assertTrue(report["runtime"] and report["compatible"] and report["pdfium"])
        self.assertTrue(report["pdftotext"] and report["pdftoppm"])

    def test_extract_render_index(self):
        pdf_fixture(self.home / "test document.pdf")
        self.invoke("-c", """
from pathlib import Path
import struct, zlib
from researchmate import paper_sense as s
from researchmate.chat_papers import pdf_text, scan_page, batches
pdf = Path('test document.pdf')
assert b'randomized' in pdf_text(pdf,1,1)
assert 'randomized' in next(batches(pdf))[0]['text']
mime, image = scan_page(pdf,1)
assert mime == 'image/png' and image.startswith(b'\\x89PNG')
width, height = struct.unpack('>2I',image[16:24])
assert max(width,height) == 1800
size = struct.unpack('>I',image[33:37])[0]
assert len(zlib.decompress(image[41:41+size])) == height*(1+3*width)
profile = Path.cwd()
db = s.init(profile)
rev = s.revision(pdf)
with db:
    db.execute("INSERT INTO docs(id,title,path,rev) VALUES('test','Study',?,?)",(str(pdf),rev))
db.close()
s.index_pdf(profile,'test',pdf,rev)
answer,_,_ = s.context(profile,{'id':'test','rev':rev,'page':1},'randomized')
assert 'randomized' in answer
""")
