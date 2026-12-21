"""Exercise the direct API paths without contacting a provider or reading credentials."""
import asyncio
from io import BytesIO
import json
from pathlib import Path
import queue
import tempfile
import unittest
from unittest.mock import patch
import urllib.error

from researchmate import codex_chat, config, diagnostics, providers


class ProviderTests(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.home = Path(folder.name)
        location = patch.object(config, "APP_DIR", self.home)
        location.start()
        self.addCleanup(location.stop)

    def test_models_probe_does_not_generate(self):
        for provider, base in providers.ENDPOINTS.items():
            with patch("urllib.request.build_opener") as opener:
                transport = opener.return_value.open
                transport.return_value = BytesIO(b'{"data":[{"id":"test-model"}]}')
                result = diagnostics.check(dict(provider=provider, credential="fixture"))
                self.assertEqual(result, {"models": ["test-model"]})
                req = transport.call_args.args[0]
                self.assertEqual(req.full_url, base + "/models")
                self.assertEqual(req.get_method(), "GET")
                self.assertIsNone(req.data)
                self.assertEqual(req.get_header("Authorization"), "Bearer fixture")

    def test_private_errors(self):
        with patch("urllib.request.build_opener") as opener:
            op = opener.return_value.open
            op.side_effect = urllib.error.HTTPError("url", 401, "private", {}, None)
            with self.assertRaisesRegex(ValueError, "^invalidKey$"):
                providers.list_models("openai", "fake")
            with self.assertRaisesRegex(ValueError, "^missingKey$"):
                providers.list_models("openai", "")
            self.assertEqual(op.call_count, 1)

    def test_stream_interruption(self):
        with patch.object(providers, "request", return_value=BytesIO(b'data: {"choices":[{"delta":{"content":"partial"}}]}\n')):
            with self.assertRaisesRegex(ValueError, "^interrupted$"):
                providers.stream("openai", "fake", "fixture", [], None)

    def test_paper_resume_and_separate_histories(self):
        calls = []

        def respond(provider, key, payload):
            self.assertEqual(key, "fixture-secret")
            calls.append((provider, payload))
            value = "paper-summary" if len(calls) == 1 else "ok"
            chunk = json.dumps({"choices": [{"delta": {"content": value}}]})
            return BytesIO(("data: " + chunk + "\n\ndata: [DONE]\n").encode())

        def chat(provider, files, question, thread=None):
            events = []
            inbox = queue.Queue()
            inbox.put(json.dumps(dict(type="chatSend", provider=provider, credential="fixture-secret",
                                      model="fixture", files=files, question=question, threadId=thread)).encode())

            class Pipe:
                def write(self, line):
                    events.append(json.loads(line))
                    if events[-1]["type"] in ("chatDone", "chatError"):
                        inbox.put(None)

                def flush(self):
                    pass

            async def go():
                await asyncio.wait_for(codex_chat.run(iter(inbox.get, None), Pipe(), self_home), 5)

            self_home = self.home
            with patch.object(providers, "request", side_effect=respond):
                asyncio.run(go())
            return events

        doc = self.home / "attachment.txt"
        doc.write_text("private paper", encoding="utf-8")
        first = chat("openai", [str(doc)], "")
        self.assertEqual(first[-1]["type"], "chatDone", first)
        self.assertFalse(any(event["type"] == "chatDelta" for event in first))
        thread = next(event["threadId"] for event in first if event["type"] == "chatThread")
        resumed = chat("openai", [], "Follow up", thread)
        self.assertEqual(resumed[-1]["type"], "chatDone", resumed)
        self.assertIn("paper-summary", str(calls[1]))
        self.assertNotIn("private paper", str(calls[1]))
        self.assertEqual(chat("deepseek", [], "Isolated", thread)[-1]["message"], "wrongHistory")
        self.assertEqual(len(calls), 2)
        self.assertEqual(chat("deepseek", [], "New")[-1]["type"], "chatDone")
        self.assertNotIn("paper-summary", str(calls[-1]))
        self.assertFalse((self.home / "floating-chats").exists())
        for path in self.home.rglob("*.jsonl"):
            self.assertNotIn("fixture-secret", path.read_text("utf-8"))
