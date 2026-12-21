"""Local dependency checks and explicit, prompt-free service checks."""
import asyncio
import json
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile

from .codex_chat import Client, codex_path
from .providers import list_models
from .chat_papers import bundled_pdf


def available(program):
    exe = shutil.which(program)
    if not exe:
        return False
    try:
        return subprocess.run([exe, "-v"], timeout=4, capture_output=True,
                              creationflags=subprocess.CREATE_NO_WINDOW).returncode == 0
    except (OSError, subprocess.TimeoutExpired):
        return False


def inventory():
    try:
        codex = Path(codex_path()).is_file()
    except (ValueError, OSError, subprocess.TimeoutExpired):
        codex = False
    runtime = (Path(sys.executable).parent / "python314._pth").is_file()
    pdfium = bundled_pdf()
    if pdfium:
        try:
            import pypdfium2
        except (ImportError, OSError):
            pdfium = False
    return dict(python=sys.version.split()[0], compatible=sys.version_info >= (3, 11),
                runtime=runtime, pdfium=pdfium, codex=codex,
                pdftotext=pdfium or available("pdftotext"), pdftoppm=pdfium or available("pdftoppm"))


async def account():
    with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as folder:
        client = Client(folder)
        try:
            await asyncio.wait_for(client.connect(), 15)
            auth = await asyncio.wait_for(client.rpc("account/read", {"refreshToken": False}), 8)
            if not auth.get("account") and auth.get("requiresOpenaiAuth", True):
                return {"error": "login"}
            return {"models": [m["id"] for m in await asyncio.wait_for(client.models(), 10)]}
        finally:
            await client.close()


def check(data):
    provider = data["provider"]
    if provider == "local":
        return inventory()
    if provider == "codex":
        return asyncio.run(account())
    return {"models": list_models(provider, data["credential"])}


def main():
    try:
        result = check(json.loads(sys.stdin.buffer.readline()))
    except ValueError as exc:
        code = str(exc)
        result = {"error": code if code.isascii() and code.isalpha() else "serviceError"}
    except (TimeoutError, subprocess.TimeoutExpired):
        result = {"error": "timeout"}
    except Exception:
        result = {"error": "serviceError"}
    print(json.dumps(result, ensure_ascii=True), flush=True)
