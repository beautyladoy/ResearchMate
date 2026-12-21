# Contributing to ResearchMate

Questions and suggestions in English or simplified Chinese are welcome. Search [existing issues](https://github.com/beautyladoy/ResearchMate/issues) before [opening a report](https://github.com/beautyladoy/ResearchMate/issues/new/choose). Include the version from **Settings → Updates**, Windows version, edition (MSI or portable) and minimal reproduction steps.

Feedback is public. Remove secrets, usernames, absolute paths, chat history and unpublished research. Use synthetic fixtures. Never attach a profile, services.json, notes database or full log. For a suspected security issue, use the repository's private vulnerability reporting option if available. Keep exploit details out of public issues.

## Pull requests

1. Fork the project and create a short-lived branch. Run `./build.ps1` on Windows x64.
2. Test with a disposable profile. Set `RESEARCHMATE_HOME` to a fresh absolute directory before starting the app. Codex history and accounts remain external.
3. Keep changes focused. Include English and Chinese UI text, relevant [tests](tests/README.md), and screenshots of visible changes made with sample data. Update [privacy notes](PRIVACY.md) for any change to data access.
4. Review `git diff --cached`. Keep build products, profiles, private documents and credentials out of commits. Include license notices for new dependencies.
5. Open a pull request against main describing the problem, solution and tests run. Contributions use the [MIT license](LICENSE).

## 中文说明

欢迎用中文提交问题和改进建议。请在「设置 → 关于与更新」查看版本，说明安装方式、系统版本和复现步骤。公开反馈请使用虚构示例，隐去私人数据和未发表研究。提交代码前请在隔离的测试目录运行[测试](tests/README.md)，补全中英文界面文字，检查暂存区并说明测试结果。
