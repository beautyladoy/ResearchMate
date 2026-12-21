![ResearchMate, a floating research notebook for Windows](docs/banner.png)

[**简体中文**](README.zh-CN.md) · [**Install for Windows x64**](https://github.com/beautyladoy/ResearchMate/releases/download/v0.4.0/ResearchMate-v0.4.0-setup-x64.msi) · [Portable ZIP](https://github.com/beautyladoy/ResearchMate/releases/download/v0.4.0/ResearchMate-v0.4.0-win-x64.zip) · [All releases](https://github.com/beautyladoy/ResearchMate/releases) · [Feedback](https://github.com/beautyladoy/ResearchMate/issues/new/choose)

[![Windows build](https://github.com/beautyladoy/ResearchMate/actions/workflows/windows.yml/badge.svg?branch=main)](https://github.com/beautyladoy/ResearchMate/actions/workflows/windows.yml) [![License MIT](https://img.shields.io/badge/license-MIT-6946aa)](LICENSE)

# ResearchMate

**A floating research notebook for Windows.** Keep a paper open while you capture a method, test an idea or ask a question about a passage.

**Work locally.** Index a PDF, save a question with its source, set a reminder and review the idea next week. Connect Codex, OpenAI or DeepSeek when you want a model's help. The toolbar speaks English and simplified Chinese.

<img src="docs/english-commands.png" width="520" alt="ResearchMate command palette with five keyboard shortcuts">

## Install 0.4.0

Windows 10 or 11, x64, with .NET Framework 4.8 and [Microsoft WebView2 Runtime](https://developer.microsoft.com/en-us/microsoft-edge/webview2/). Python and PDFium are included. No system Python, pip or Poppler setup is needed.

- **Installer** — run [ResearchMate-v0.4.0-setup-x64.msi](https://github.com/beautyladoy/ResearchMate/releases/download/v0.4.0/ResearchMate-v0.4.0-setup-x64.msi), then open ResearchMate from the desktop or Start menu. The MSI installs for your Windows account. The current build is unsigned. Check its SHA-256 against the [release checksums](https://github.com/beautyladoy/ResearchMate/releases/download/v0.4.0/ResearchMate-v0.4.0-SHA256SUMS.txt).
- **Portable** — extract the entire [ResearchMate-v0.4.0-win-x64.zip](https://github.com/beautyladoy/ResearchMate/releases/download/v0.4.0/ResearchMate-v0.4.0-win-x64.zip) and open `ResearchMate.exe`. Keep the files together. This edition uses the same per-user data folder as the installer.
- **Source** — [download the source archive](https://github.com/beautyladoy/ResearchMate/releases/download/v0.4.0/ResearchMate-v0.4.0-source.zip) and use the build commands below. It excludes compiled dependencies.

Open `docs/tour.html` in the extracted package for a six-step offline tour. See [release notes](CHANGELOG.md) and [privacy details](PRIVACY.md).

Select **English** in the welcome screen and **Set up later** to work offline. Double-click the avatar to expand or collapse the toolbar. Right-click its tray icon to quit.

## Try a research workflow

1. Open **Ask → Paper settings → Link PDF** to index a text PDF on this computer. A scanned page can be sent as an image to a compatible model. Local indexing does not perform OCR.
2. Press Ctrl + K in the toolbar. Type `\i`, press Tab and enter “Repeat the baseline with the same random seeds.” Assign a project and save.
3. Open **Note → Review** to revisit ideas, or **Connect** to compare two projects. Suggestions are hypotheses for you to test.
4. Create a task with **Tasks → Schedule**. Keep the app running for reminders. Natural-language scheduling and some advanced messages currently use Chinese.

<img src="docs/english-ideas.png" width="415" alt="Local note editor"> <img src="docs/english-tasks.png" width="415" alt="Task scheduler">

| Command | Action |
| --- | --- |
| `\idea` | Capture an idea with optional paper context |
| `\find` | Search local papers and ideas |
| `\todo` | Create a task |
| `\query` | Ask the selected chat provider |
| `\translate` | Translate with DeepSeek. With no argument it uses the clipboard |

## Optional connections

Open **… → Settings → Models**. Use a signed-in Codex installation for project threads, or provide your own OpenAI or DeepSeek API key and a Chat Completions model ID. Only Codex threads open in Codex. **Test connection** checks sign-in or lists models without generating a reply. Translation and optional AI reminders use DeepSeek independently of chat selection.

Keys entered in Settings are protected with Windows DPAPI for the current user. Environment variables `OPENAI_API_KEY` and `DEEPSEEK_API_KEY` are fallbacks. API usage may incur charges. Submitting an attachment may send the entire document to the selected provider. Linked-paper questions send excerpts. Use only material you are authorized to share.

Profiles are stored in `%LOCALAPPDATA%\ResearchMate`. Chat transcripts, notes, paper indexes and task data are local files without app-level encryption. Exit before backup. Uninstalling leaves this directory intact. Set `RESEARCHMATE_HOME` to an absolute folder for an isolated profile.

## Updates and builds

Exit ResearchMate before upgrading. Official packages point to `beautyladoy/ResearchMate` under **Settings → Updates**. You can open the release page, give feedback, change the repository or clear it. Startup checks are off by default. When enabled the app checks at most once per day, then lets you open the release page. It never downloads or runs an update automatically.

Run in PowerShell from the source root on Windows x64.

```powershell
.\build.ps1 -Run
.\packaging\Package.ps1
```

The first build fetches pinned WebView2, CPython and pypdfium2 archives. Packaging also fetches WiX 3.14.1. The scripts check hashes before extraction. Pass `-Repository owner/repo` to embed a default update source. Read the [release guide](RELEASING.md) and [tests](tests/README.md) before distribution.

## Contribute

[Report a problem or propose a feature](https://github.com/beautyladoy/ResearchMate/issues/new/choose) in English or Chinese. Please keep keys and private papers out of public reports. See the [contribution guide](CONTRIBUTING.md).

[MIT license](LICENSE) · [Third-party notices](THIRD_PARTY_NOTICES.md). Independent project. No voice engine, provider account or shared API key is included.
