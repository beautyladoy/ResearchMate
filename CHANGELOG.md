# ResearchMate release notes

## 0.4.1 · Windows update check

- Fix the first GitHub release check on machines where .NET Framework defaults to legacy TLS. The app can now negotiate TLS 1.2 without a prior translation request.
- Add an optional live update check to the desktop smoke test.
- If 0.4.0 cannot check for updates, quit it from the tray and [download the current version](https://github.com/beautyladoy/ResearchMate/releases/latest) manually.

## 0.4.0 · First public GitHub release

- [Windows installer](https://github.com/beautyladoy/ResearchMate/releases/download/v0.4.0/ResearchMate-v0.4.0-setup-x64.msi) and [portable ZIP](https://github.com/beautyladoy/ResearchMate/releases/download/v0.4.0/ResearchMate-v0.4.0-win-x64.zip) include the public update source. New installations and unconfigured 0.3 profiles can check for releases manually. Existing custom sources remain unchanged.
- Open the latest release or feedback forms from Settings → Updates. Automatic checks are still opt-in.
- Bilingual documentation, example screenshots and issue templates accompany the public MIT source. The Windows workflow tests the portable distribution, packages both editions and generates SHA-256 checksums.

Quit the tray app before upgrading. Run the MSI or extract the portable ZIP to a fresh folder. Your existing ResearchMate profile stays in place. The Windows packages are unsigned.

## 0.3.0 · Windows x64

- A per-user MSI adds desktop and Start menu shortcuts. Uninstall from Windows Settings. The profile remains in `%LOCALAPPDATA%\ResearchMate`.
- The MSI and portable ZIP now bundle CPython 3.14.11 and PDFium. Searchable PDF indexing and scan rendering work without a separate Poppler installation.
- The book and star icon represents the app in Explorer, the system tray and setup. The floating avatar remains customizable.
- Environment checks link to optional dependencies. A new Updates tab supports manual and opt-in daily checks of a trusted GitHub repository.
- English and Chinese documentation include a six-step [offline tour](docs/tour.html).

### Upgrading from 0.2

Quit the old app in the tray. Install the MSI or unpack the new ZIP into a fresh folder. Both editions use the existing profile. Clear any old `RESEARCHMATE_PYTHON` override to use the bundled runtime. Keep copies of your notes and locally indexed documents before changing computers.

The current packages are unsigned. WebView2 and .NET Framework 4.8 remain prerequisites. No account credentials, OCR engine or automatic update installation are included. Direct model APIs may incur provider charges.

## 0.2.0

Guided setup, service checks, optional direct API providers, separate chat histories and a bilingual interface.

## 0.1.0

Independent Windows release with ideas, review, project connections, tasks, paper indexing, Codex chat and a floating toolbar.
