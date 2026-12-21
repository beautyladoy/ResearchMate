# Preparing a Windows release

Use a clean checkout on Windows x64 with PowerShell, .NET Framework 4.8 and WebView2. The app uses the embedded Python; the test driver needs an external Python 3.11+ with aiohttp.

1. Set the release number in desktop/ToolbarHost.cs, researchmate/__init__.py, researchmate/codex_chat.py, setup and documentation. Update CHANGELOG.md and capture example screens with a disposable profile.
2. Build with the source commands below. Only pass -Repository with a confirmed public owner and project name. Omit it for an unlinked distribution. The setting is optional and startup checks remain off.
3. Run the service and desktop tests in [tests/README.md](tests/README.md). Verify the installer on a clean user account, including both shortcuts, uninstall and profile retention. The MSI uses a stable UpgradeCode, a version-derived ProductCode and a per-user registry key for the selected location. Bump the version before distributing changed binaries.
4. Review the Git index for test data, anything under dist or .cache, credentials, profiles and identifying screenshots. Include license files and bundled dependency notices. Code signing, if available, must precede final checksums.
5. Collect the MSI, portable ZIP, source ZIP and checksum file from dist. Use the changelog for a draft release. The packaging scripts do not publish files, create a remote or use a GitHub token.

```powershell
.\build.ps1 -Repository beautyladoy/ResearchMate
.\packaging\Package.ps1 -Repository beautyladoy/ResearchMate
.\packaging\Verify.ps1 -Repository beautyladoy/ResearchMate
```

Run these commands in a clean checkout of the release commit. Verify.ps1 runs service and update tests against the unzipped build, archives HEAD and writes the checksums. The Windows workflow runs this packaging and verification on pushes to main, version tags, pull requests and manual dispatch. Desktop smoke tests remain a separate interactive step. Artifacts from main or a tag are retained for 14 days. Publication is manual.

To refresh hashes after signing, export the exact tracked sources and use the following commands. Substitute the intended release number on future builds.

```powershell
$prefix='ResearchMate-v0.4.0'
git archive --format=zip --prefix=ResearchMate/ -o "dist/$prefix-source.zip" HEAD
Get-ChildItem "dist/$prefix-*" -File | Where-Object { $_.Extension -in '.zip','.msi' } |
    Get-FileHash -Algorithm SHA256 | ForEach-Object {
        $_.Hash.ToLowerInvariant()+'  '+(Split-Path $_.Path -Leaf)
    } | Set-Content "dist/$prefix-SHA256SUMS.txt" -Encoding ASCII
```

To refresh the Windows icon and UI mark from vector paths, compile packaging/Brand.cs with the .NET Framework C# compiler and System.Drawing, then run it from the repository root. For offline packaging, populate .cache with the matching archives named in build.ps1 and packaging/Dependencies.ps1. Never commit those archives.
