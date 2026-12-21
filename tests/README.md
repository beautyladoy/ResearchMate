# Tests

Run from the repository root on Windows. Use Python 3.11 or later.

```powershell
python -B -m unittest discover -s tests -v
.\build.ps1
python -m pip install aiohttp
python tests\smoke.py
```

The service tests use temporary data, simulated API model lists, streams and Codex clients and a generated PDF fixture. The PDF test skips if pdftotext is absent. The desktop smoke test requires an interactive desktop. It enables a temporary loopback WebView2 debug port only for the test process and uses a disposable profile. It checks the first-run wizard, English UI, simulated key encryption/removal, service switching, local chat resume, command completion, ideas, daily review, scheduled tasks, settings, rendering, collapse and reopening. No actual model prompt is required. Screenshots are saved in the ignored dist directory.
