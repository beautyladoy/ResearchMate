<img src="ui/mark.png" width="75" alt="ResearchMate">

# ResearchMate

**A floating research notebook for Windows.** Keep a paper open while you capture a method, test an idea or ask a question about a passage.

[简体中文](README.zh-CN.md) · [Feature tour](docs/tour.html) · [Release notes](CHANGELOG.md) · [Data and privacy](PRIVACY.md)

<img src="docs/english-commands.png" width="520" alt="ResearchMate command palette with five keyboard shortcuts">

## Install 0.3.0

Windows 10 or 11, x64, with .NET Framework 4.8 and [Microsoft WebView2 Runtime](https://developer.microsoft.com/en-us/microsoft-edge/webview2/). Python and PDFium are included. No system Python, pip or Poppler setup is needed.

- **Installer** — run `ResearchMate-v0.3.0-setup-x64.msi`, then open ResearchMate from the desktop or Start menu. The MSI installs for your Windows account. The current build is unsigned. Check its SHA-256 against a trusted copy of the release checksums.
- **Portable** — extract the entire `ResearchMate-v0.3.0-win-x64.zip` and open `ResearchMate.exe`. Keep the files together. This edition uses the same per-user data folder as the installer.
- **Source** — use the build commands below. The source archive excludes compiled dependencies.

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

Exit ResearchMate before upgrading. Under **Settings → Updates**, enter a trusted public GitHub repository as `owner/repo`. Startup checks are off by default. When enabled the app checks at most once per day, then lets you open the release page. It never downloads or runs an update automatically.

Run in PowerShell from the source root on Windows x64.

```powershell
.\build.ps1 -Run
.\packaging\Package.ps1
```

The first build fetches pinned WebView2, CPython and pypdfium2 archives. Packaging also fetches WiX 3.14.1. The scripts check hashes before extraction. Pass `-Repository owner/repo` to embed a default update source. Read the [release guide](RELEASING.md) and [tests](tests/README.md) before distribution.

[MIT license](LICENSE) · [Third-party notices](THIRD_PARTY_NOTICES.md). Independent project. No voice engine, provider account or shared API key is included.
