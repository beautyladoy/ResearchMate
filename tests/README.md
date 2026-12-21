# Tests

Run from the repository root on Windows. Use Python 3.11 or later.

```powershell
.\build.ps1
python -B -m unittest discover -s tests -v
& "$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319\csc.exe" /nologo /out:.cache\Updates.exe tests\Updates.cs
.\.cache\Updates.exe dist\ResearchMate\ResearchMate.exe
python -m pip install aiohttp
python tests\smoke.py
```

The service tests use temporary data, simulated API model lists, streams and Codex clients and a generated PDF fixture. The PDF test skips if pdftotext is absent. The desktop smoke test requires an interactive desktop. It enables a temporary loopback WebView2 debug port only for the test process and uses a disposable profile. It checks the first-run wizard, English UI, simulated key encryption/removal, service switching, local chat resume, command completion, ideas, daily review, scheduled tasks, settings, rendering, collapse and reopening. No actual model prompt is required. Screenshots are saved in the ignored dist directory.

The runtime tests launch the embedded interpreter with only System32 on PATH. They exercise extraction, PDF page rendering and indexing. Set RESEARCHMATE_TEST_APP to an absolute ResearchMate.exe path to test an unpacked distribution. The C# test checks stable version parsing and repository validation. Desktop tests simulate release metadata by default. To also check the real public GitHub release from the Windows app, build with `-Repository beautyladoy/ResearchMate` and set `RESEARCHMATE_TEST_LIVE_UPDATE=1` for the smoke test process. This queries the public latest release without a GitHub login.
