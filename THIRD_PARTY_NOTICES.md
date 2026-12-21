# Third-party notices

ResearchMate is an independent Windows project. Original contributions use the MIT license in LICENSE. This repository does not include a speech engine, voice model, Codex binary, Poppler binary or account credentials.

| Component | Origin and attribution | License |
| --- | --- | --- |
| Adapted desktop and toolbar code | Derived from a local extension of [FluentVoice Pro](https://github.com/nickotmazgin/fluentvoice-pro) v1.6.7, base commit f96f04145314ace72591a79adf2f1db5240dba30. Copyright © 2026 Nick Otmazgin | [MIT](licenses/FluentVoice-Pro.txt) |
| markdown-it 14.1.1 | [markdown-it](https://github.com/markdown-it/markdown-it), Vitaly Puzrin and Alex Kocharin | [MIT](licenses/markdown-it.LICENSE.txt) |
| KaTeX 0.16.22 | [KaTeX](https://github.com/KaTeX/KaTeX), Khan Academy and contributors | [MIT](licenses/katex.LICENSE.txt) |
| CPython 3.14.11 x64 | [Windows embeddable distribution](https://www.python.org/downloads/release/python-31411/). The import path adds the application root. | Python Software Foundation and bundled components. See runtime/LICENSE.txt in the built app. |
| pypdfium2 5.15.2 and PDFium | [Windows wheel](https://pypi.org/project/pypdfium2/5.15.2/), including its full dependency notices. | See runtime/pypdfium2-5.15.2.dist-info/licenses/ in the built app. |
| Microsoft.Web.WebView2 1.0.4370.26 | [Microsoft NuGet package](https://www.nuget.org/packages/Microsoft.Web.WebView2/1.0.4370.26). The build copies the managed assemblies and x64 loader. | See licenses/WebView2.LICENSE.txt and licenses/WebView2.NOTICE.txt in the built application. |

Distribute the application with the LICENSE file, this document and the complete licenses directory. The two SVG portraits ship as project source. Keep the runtime directory with all licenses. Users supply the WebView2 runtime and optional services separately. The WiX Toolset is a build tool, not shipped with the app. ResearchMate is not affiliated with the upstream or service providers.
