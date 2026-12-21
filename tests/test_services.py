"""Local fixtures only. No account, network or user database required."""
import asyncio
import json
from pathlib import Path
import shutil
import tempfile
import unittest
from unittest.mock import patch
import uuid
from researchmate import chat_papers, codex_chat, paper_sense


def pdf_fixture(path):
    stream = b"BT /F1 14 Tf 36 700 Td (ResearchMate randomized experimental design) Tj ET"
    nodes = [
        b"<< /Type /Catalog /Pages 2 0 R >>",
        b"<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
        b"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 600 800] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
        b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
        b"<< /Length %d >>\nstream\n" % len(stream) + stream + b"\nendstream"
    ]
    data = bytearray(b"%PDF-1.4\n")
    offsets = []
    for i, node in enumerate(nodes, 1):
        offsets.append(len(data))
        data.extend(b"%d 0 obj\n" % i + node + b"\nendobj\n")
    xref = len(data)
    data.extend(b"xref\n0 6\n0000000000 65535 f \n")
    for n in offsets:
        data.extend(b"%010d 00000 n \n" % n)
    data.extend(b"trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n%d\n%%%%EOF\n" % xref)
    path.write_bytes(data)


class Services(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.home = Path(tmp.name)

    @unittest.skipUnless(shutil.which('pdftotext'), 'Install pdftotext for PDF integration')
    def test_index_and_stale_document(self):
        pdf = self.home / 'paper.pdf'
        pdf_fixture(pdf)
        rev = paper_sense.revision(pdf)
        db = paper_sense.init(self.home)
        with db:
            db.execute("INSERT INTO docs(id,title,path,rev) VALUES('fixture','Paper',?,?)", (str(pdf),rev))
        db.close()
        paper_sense.index_pdf(self.home,'fixture',pdf,rev)
        selection = dict(id='fixture',rev=rev,page=1)
        text,_,_ = paper_sense.context(self.home,selection,'experimental design')
        self.assertIn("randomized",text)
        self.assertIn('randomized',next(chat_papers.batches(pdf))[0]['text'])
        pdf.write_bytes(b"modified")
        with self.assertRaises(ValueError):
            paper_sense.context(self.home,selection,'question')

    def test_chat_protocol(self):
        async def exercise():
            thread = str(uuid.uuid4())
            class FakeClient:
                floating = True
                def __init__(self, folder): pass
                async def start(self,*args): return thread
                async def turn(self,inputs,delta,progress=None): delta("test reply")
                async def rpc(self,*args): pass
                async def close(self): pass
            import queue
            requests = queue.Queue()
            requests.put(b'{"type":"chatSend","question":"unit test","files":[]}')
            events = []
            class Output:
                def write(self,line):
                    event = json.loads(line)
                    events.append(event)
                    if event['type'] in ('chatDone','chatError'):
                        requests.put(None)
                def flush(self): pass
            with patch.object(codex_chat,'Client',FakeClient), patch.object(codex_chat.config,'APP_DIR',self.home):
                await asyncio.wait_for(codex_chat.run(iter(requests.get,None),Output(),self.home),5)
            self.assertEqual(events[-1]['type'],'chatDone',events)
            self.assertIn('chatDelta',[e['type'] for e in events])
            log = self.home / 'floating-chats' / (thread+'.jsonl')
            self.assertEqual(json.loads(log.read_text('utf8').splitlines()[-1])['text'],'test reply')
        asyncio.run(exercise())

    def test_attachment_bounds(self):
        note = self.home/'sample.md'
        note.write_text('x'*75000,encoding='utf8')
        chunks = [[part['text'].split('\n',1)[1] for part in group] for group in chat_papers.batches(note)]
        self.assertTrue(all(sum(map(len,group)) <= 40000 for group in chunks))
        self.assertEqual(''.join(part for group in chunks for part in group),'x'*75000)
        with self.assertRaises(ValueError):
            codex_chat.image_inputs(['data:image/png;base64,AAAA'])

if __name__=='__main__':
    unittest.main()
