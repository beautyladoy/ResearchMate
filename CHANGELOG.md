# ResearchMate release notes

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
