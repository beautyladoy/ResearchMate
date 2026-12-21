# ResearchMate · v0.1.0

一个常驻桌面的 Windows 科研助手。读论文时，可以用同一个浮窗向 Codex 提问、保存带来源的灵感、安排实验和复习旧想法。项目没有语音播报模块，使用独立的程序和数据目录。

![ResearchMate 工具栏](docs/toolbar.png)

## 开始使用

Windows 10 / 11 x64，需要 .NET Framework 4.8 和 Microsoft Edge WebView2 Runtime。建议安装 64 位 Python 3.11 或更高版本，并将 python.exe 加入 PATH。没有配置任何模型也可以使用本机灵感和待办。

**已有 Windows 压缩包**　解压整个文件夹，运行 ResearchMate.exe。保留同级的 ui、researchmate、licenses 目录和 DLL。没有安装向导，无需管理员权限。

**从源码构建**　在项目根目录打开 PowerShell。

```powershell
.\build.ps1 -Run
```

构建脚本使用系统自带的 .NET Framework C# 编译器。首次运行从 NuGet 下载指定版本的 WebView2 SDK，校验 SHA-256 后生成 `dist\ResearchMate\ResearchMate.exe`。离线构建可传入 `-SdkArchive` 指向相同版本的本地 NuGet 包。UI、Python 或 C# 有改动时先退出程序再构建。

## 第一次记录灵感

1. 点主栏的「记下」，选择项目并保存想法。可粘贴一张截图，或用 Markdown 和公式写下验证方案。
2. 也可以点放大镜，输入 `\i`，按 Tab 补全，再输入「用同一组随机种子比较两种方法」并回车。
3. 在「今日回顾」选择掌握程度，调整下次复习时间。「跨项目」可以从两个项目挑出候选关联，供自己验证。
4. 点「待办」设提醒。命令框也能识别「明天下午三点开组会」这样的短句。提醒需要程序保持运行。

| 快捷命令 | 用法 |
| --- | --- |
| `\query` | 在当前 Codex 对话中提问 |
| `\idea` | 保存想法，可带当前论文来源 |
| `\find` | 在本地搜索论文和灵感 |
| `\todo` | 新建待办 |
| `\translate` | 用 DeepSeek 翻译指定内容，留空时使用剪贴板 |

浮窗内按 Ctrl + K 打开命令框，方向键选中，Tab 补全，Enter 执行，Esc 收起。全局快捷键默认关闭。启用后将尝试注册 Ctrl + K 和 Ctrl + Alt + I，若按键已被占用，可直接点击主栏按钮。双击头像收放，拖动空白处移动，在「…」里换形象、调动效或退出。也可右击系统托盘图标退出。

## 可选服务

| 功能 | 需要准备 |
| --- | --- |
| 论文索引、知识库、文献附件 | Python 标准库。PDF 文本提取需要 PATH 中的 pdftotext，扫描页附件另需 pdftoppm。可以使用 Poppler 或 TeX Live 自带工具。部分 WPS 检测需要 pywin32。 |
| 对话、图片问答、文献提问 | 已登录的 Codex，程序查找 PATH 中的 codex.exe 或 Windows Codex 桌面应用。依赖 app-server 接口，版本差异可能影响历史、项目和模型列表。 |
| 中英翻译、可选 AI 提醒 | 启动前在本机进程环境配置 DEEPSEEK_API_KEY。DEEPSEEK_MODEL 可指定自己账户可用的模型。请勿将密钥写入仓库。 |

若找不到 Python，可在同一 PowerShell 窗口指定解释器并启动已构建的程序。

```powershell
$env:RESEARCHMATE_PYTHON = (Get-Command python.exe).Source
Start-Process .\dist\ResearchMate\ResearchMate.exe
```

**文献提交范围**　通过回形针添加文件并发送，会向 Codex 提交文献内容。希望仅索引时，请展开论文栏，选择「关联 PDF」。自动跟随默认关闭。新建和续聊的 Codex 线程会留在当前用户的 Codex 账户中。

## 数据与开发

本机数据默认写入 `%LOCALAPPDATA%\ResearchMate`。可使用环境变量 RESEARCHMATE_HOME 指定其他独立目录。程序不会迁移旧版数据。详见 [隐私说明](PRIVACY.md)。

- `desktop/` 包含 Windows 窗口、托盘、SQLite 灵感库、待办和服务桥接。
- `ui/` 包含静态界面、头像、快捷命令、Markdown 与数学渲染。
- `researchmate/` 包含独立的 Python 对话和论文服务。
- [测试说明](tests/README.md) 包含离线测试和真实桌面冒烟测试。

本项目采用 [MIT 许可证](LICENSE)。上游版权和依赖许可见 [第三方声明](THIRD_PARTY_NOTICES.md)。
