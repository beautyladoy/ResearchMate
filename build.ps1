param([string]$SdkArchive, [switch]$Run, [string]$OutputDirectory, [string]$Repository)
$ErrorActionPreference='Stop'
Push-Location -LiteralPath $PSScriptRoot
try {
$version='1.0.4370.26'
$hash='1C0DACAC84B70109B3FD42F90C53A0BA942ABC3A87590D7A4E0CCD86E4A06CF4'
$cache=Join-Path $PSScriptRoot '.cache'
$out=if($OutputDirectory){[IO.Path]::GetFullPath($OutputDirectory)}else{Join-Path $PSScriptRoot 'dist/ResearchMate'}
if($Repository -and $Repository -notmatch '^[a-zA-Z0-9][a-zA-Z0-9-]{0,38}/[a-zA-Z0-9_-][a-zA-Z0-9._-]{0,99}$'){throw 'Expected owner/repo'}
. "$PSScriptRoot/packaging/Dependencies.ps1"
Install-ResearchRuntime -Cache $cache -Destination $out
[IO.File]::WriteAllText("$out/repository.txt",[string]$Repository)
foreach($dir in @($cache,$out,"$out/ui","$out/researchmate","$out/licenses","$out/docs","$out/tests")){
    [void][IO.Directory]::CreateDirectory($dir)
}
$zip="$cache/WebView2-$version.zip"
if($SdkArchive){
    Copy-Item -LiteralPath $SdkArchive -Destination $zip -Force
} elseif(!(Test-Path -LiteralPath $zip)){
    Invoke-WebRequest "https://api.nuget.org/v3-flatcontainer/microsoft.web.webview2/$version/microsoft.web.webview2.$version.nupkg" -UseBasicParsing -OutFile "$zip.partial"
    Move-Item -LiteralPath "$zip.partial" -Destination $zip -Force
}
if((Get-FileHash -LiteralPath $zip).Hash -ne $hash){throw 'WebView2 SDK checksum mismatch. Supply a trusted NuGet package using -SdkArchive.'}
$sdk="$cache/sdk-$version"
Expand-Archive -LiteralPath $zip -DestinationPath $sdk -Force
$bin="$sdk/lib/net462"
$core="$bin/Microsoft.Web.WebView2.Core.dll"
$forms="$bin/Microsoft.Web.WebView2.WinForms.dll"
Copy-Item -LiteralPath $core,$forms,"$sdk/runtimes/win-x64/native/WebView2Loader.dll" -Destination $out -Force
foreach($part in 'LICENSE','NOTICE'){Copy-Item -LiteralPath "$sdk/$part.txt" -Destination "$out/licenses/WebView2.$part.txt" -Force}
Copy-Item -Path ui/*.js,ui/*.png,ui/*.svg,ui/*.css,ui/*.html -Destination "$out/ui" -Force
Copy-Item -Path researchmate/*.py -Destination "$out/researchmate" -Force
Copy-Item -Path licenses/*.txt -Destination "$out/licenses" -Force
Copy-Item -Path LICENSE,*.md -Destination $out -Force
Copy-Item -Path docs/*.png,docs/*.html -Destination "$out/docs" -Force
Copy-Item -LiteralPath tests/README.md -Destination "$out/tests" -Force
$fw="$env:WINDIR/Microsoft.NET/Framework64/v4.0.30319"
$compiler="$fw/csc.exe"
$sources=(Get-ChildItem -Path desktop/*.cs).FullName
& $compiler /nologo /platform:x64 /target:winexe /codepage:65001 "/win32icon:$PSScriptRoot/desktop/ResearchMate.ico" "/out:$out/ResearchMate.exe" /reference:System.Security.dll /reference:System.Web.Extensions.dll /reference:System.Windows.Forms.dll /reference:System.Drawing.dll "/reference:$core" "/reference:$forms" "/reference:$fw/WPF/UIAutomationClient.dll" "/reference:$fw/WPF/UIAutomationTypes.dll" "/reference:$fw/WPF/WindowsBase.dll" $sources
if($LASTEXITCODE){throw 'ResearchMate compilation failed'}
Write-Host "Built $out/ResearchMate.exe"
if($Run){Start-Process -FilePath "$out/ResearchMate.exe" -WorkingDirectory $out -WindowStyle Normal}
} finally { Pop-Location }
