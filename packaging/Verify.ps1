param([string]$Repository,[string]$Python='python.exe')
$ErrorActionPreference='Stop'
$root=Split-Path $PSScriptRoot -Parent
Push-Location -LiteralPath $root
$previous=$env:RESEARCHMATE_TEST_APP
try {
    $version=[regex]::Match((Get-Content researchmate/__init__.py -Raw),'__version__ = "(\d+\.\d+\.\d+)"').Groups[1].Value
    if(!$version){throw 'Missing app version'}
    if($env:GITHUB_REF_TYPE -eq 'tag' -and $env:GITHUB_REF_NAME -ne "v$version"){throw 'Tag and package versions differ'}
    $prefix="ResearchMate-v$version"
    $zip="dist/$prefix-win-x64.zip"
    $msi="dist/$prefix-setup-x64.msi"
    $src="dist/$prefix-source.zip"
    $test=Join-Path $root ('.cache/check-'+[guid]::NewGuid().ToString('N').Substring(0,6))
    Expand-Archive -LiteralPath $zip -DestinationPath $test
    $dir=Join-Path $test 'ResearchMate'
    $exe=Get-Item -LiteralPath "$dir/ResearchMate.exe"
    if($exe.VersionInfo.FileVersion -ne "$version.0"){throw 'EXE version mismatch'}
    if([IO.File]::ReadAllText("$dir/repository.txt") -cne [string]$Repository){throw 'Wrong update source'}
    foreach($path in 'runtime/python.exe','runtime/LICENSE.txt','LICENSE','licenses/WebView2.LICENSE.txt','ui/index.html','researchmate/__main__.py'){
        if(!(Test-Path -LiteralPath "$dir/$path" -PathType Leaf)){throw "Missing $path"}
    }
    $bad=Get-ChildItem -LiteralPath $dir -Recurse -Force -File | Where-Object {
        $_.Name -match '^(services|config|preferences|research-tasks)\.json$|^\.env|(\.log|\.db|\.sqlite3?|\.pdf|\.jsonl|\.pem|\.key)$'
    }
    if($bad){throw 'Unexpected private data in package'}
    $env:RESEARCHMATE_TEST_APP=$exe.FullName
    & $Python -B -X utf8 -m unittest discover -s tests -v
    if($LASTEXITCODE){throw 'Service tests failed'}
    & "$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319\csc.exe" /nologo "/out:$test\Updates.exe" tests\Updates.cs
    if($LASTEXITCODE){throw 'Failed to compile update tests'}
    & "$test/Updates.exe" $exe.FullName
    if($LASTEXITCODE){throw 'Update checks failed'}
    git archive --format=zip --prefix=ResearchMate/ -o $src HEAD
    if($LASTEXITCODE){throw 'Could not export sources'}
    Get-FileHash -LiteralPath $msi,$zip,$src -Algorithm SHA256 | ForEach-Object {
        $_.Hash.ToLowerInvariant()+'  '+(Split-Path $_.Path -Leaf)
    } | Set-Content -LiteralPath "dist/$prefix-SHA256SUMS.txt" -Encoding ASCII
    Write-Host "Verified $prefix in $dir"
} finally {
    $env:RESEARCHMATE_TEST_APP=$previous
    Pop-Location
}
