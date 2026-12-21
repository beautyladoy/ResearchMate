# Pin all downloaded archives, including native code. Use .NET to preserve the
# stdlib ZIP and wheel metadata as supplied by the upstreams.
function Get-ResearchArchive([string]$Path,[string]$Url,[string]$Hash) {
    [void][IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($Path))
    if(!(Test-Path -LiteralPath $Path)){
        $part="$Path.$([guid]::NewGuid().ToString('N')).partial"
        try {
            for($attempt=1;$attempt -le 3;$attempt++) {
                try {Invoke-WebRequest -UseBasicParsing -Uri $Url -OutFile $part -TimeoutSec 120; break}
                catch {if($attempt -eq 3){throw}; Start-Sleep -Seconds 2}
            }
            if((Get-FileHash -LiteralPath $part).Hash -ne $Hash){throw "Checksum mismatch for $Url"}
            Move-Item -LiteralPath $part -Destination $Path
        } finally {if(Test-Path -LiteralPath $part){Remove-Item -LiteralPath $part}}
    }
    if((Get-FileHash -LiteralPath $Path).Hash -ne $Hash){throw "Invalid cached dependency: $Path"}
    return $Path
}
function Install-ResearchRuntime([string]$Cache,[string]$Destination) {
    $python=Get-ResearchArchive "$Cache/py314.zip" 'https://www.python.org/ftp/python/3.14.11/python-3.14.11-embed-amd64.zip' '52B9775FE08EB7344068FB2EA161482CD78FDCCBBE921603271CD60AAAEC5964'
    $pdf=Get-ResearchArchive "$Cache/pdfium.zip" 'https://files.pythonhosted.org/packages/fe/7f/8aa446529fa14523e5c18f89e823afc95526689f76a75efe68a82a10d850/pypdfium2-5.15.2-py3-none-win_amd64.whl' '74D1BACE34FB01C660D0B64344D5A4B7D276942B7C6623C88AB59EA21C5ACFBD'
    $runtime=Join-Path $Destination 'runtime'
    Expand-Archive -LiteralPath $python -DestinationPath $runtime -Force
    Expand-Archive -LiteralPath $pdf -DestinationPath $runtime -Force
    # The executable's _pth keeps imports isolated from PATH, site and CWD.
    [IO.File]::WriteAllLines("$runtime/python314._pth",[string[]]@('python314.zip','.','..'),[Text.Encoding]::ASCII)
}
function Get-ResearchWix([string]$Cache) {
    $wix=Get-ResearchArchive "$Cache/wix314.zip" 'https://github.com/wixtoolset/wix3/releases/download/wix3141rtm/wix314-binaries.zip' '6AC824E1642D6F7277D0ED7EA09411A508F6116BA6FAE0AA5F2C7DAA2FF43D31'
    $dir=Join-Path $Cache 'wix-3.14.1'
    Expand-Archive -LiteralPath $wix -DestinationPath $dir -Force
    return $dir
}
