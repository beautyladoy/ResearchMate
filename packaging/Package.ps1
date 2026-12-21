param([string]$Repository,[string]$SdkArchive)
$ErrorActionPreference='Stop'
$root=Split-Path $PSScriptRoot -Parent
$cache=Join-Path $root '.cache'
$dist=Join-Path $root 'dist'
$work=Join-Path $cache ('pack-'+[guid]::NewGuid().ToString('N').Substring(0,6))
$app=Join-Path $work 'ResearchMate'
[void][IO.Directory]::CreateDirectory($dist)
[void][IO.Directory]::CreateDirectory($work)
& "$root/build.ps1" -OutputDirectory $app -Repository $Repository -SdkArchive $SdkArchive
. "$PSScriptRoot/Dependencies.ps1"
$tools=Get-ResearchWix -Cache $cache
$version=[version](Get-Item -LiteralPath "$app/ResearchMate.exe").VersionInfo.FileVersion
$number=$version.ToString(3)
$prefix="ResearchMate-v$number"
$msi="$dist/$prefix-setup-x64.msi"
$zip="$dist/$prefix-win-x64.zip"
$payload=[Text.StringBuilder]::new()
$refs=[Text.StringBuilder]::new()
$sha=[Security.Cryptography.SHA256]::Create()
function Get-PackageId([string]$Relative) {
    $hash=$sha.ComputeHash([Text.Encoding]::UTF8.GetBytes($Relative.ToLowerInvariant()))
    return [BitConverter]::ToString($hash,0,16).Replace('-','')
}
function Add-PackageTree([string]$Folder,[string]$DirectoryId) {
    $key=Get-PackageId ($Folder.Substring($app.Length)+'\')
    $guid=([guid]::ParseExact($key,'N')).ToString('D')
    $files=@(Get-ChildItem -LiteralPath $Folder -File -Force | Sort-Object Name)
    if($files.Count -or $DirectoryId -ne 'INSTALLDIR'){
        [void]$refs.AppendLine("<ComponentRef Id='C$key'/>")
        [void]$payload.AppendLine("<Component Id='C$key' Guid='$guid' Win64='yes'>")
        [void]$payload.AppendLine("<RegistryValue Root='HKCU' Key='Software\ResearchMate\Setup' Name='C$key' Type='string' Value='$number' KeyPath='yes'/>")
        [void]$payload.AppendLine("<RemoveFolder Id='R$key' On='uninstall'/>")
        foreach($file in $files) {
            $id='F'+(Get-PackageId $file.FullName.Substring($app.Length))
            if($file.Name -eq 'ResearchMate.exe'){$id='MainExe'}
            $source=[Security.SecurityElement]::Escape($file.FullName)
            [void]$payload.AppendLine("<File Id='$id' Source='$source'/>")
        }
        [void]$payload.AppendLine('</Component>')
    }
    foreach($child in Get-ChildItem -LiteralPath $Folder -Directory -Force | Sort-Object Name) {
        $dir='D'+(Get-PackageId $child.FullName.Substring($app.Length))
        $name=[Security.SecurityElement]::Escape($child.Name)
        [void]$payload.AppendLine("<Directory Id='$dir' Name='$name'>")
        Add-PackageTree $child.FullName $dir
        [void]$payload.AppendLine('</Directory>')
    }
}
Add-PackageTree $app 'INSTALLDIR'
[IO.File]::WriteAllText("$work/payload.wxi","<Include>$payload</Include>")
[IO.File]::WriteAllText("$work/components.wxi","<Include>$refs</Include>")
Push-Location -LiteralPath $work
try {
    $product=([guid]::ParseExact((Get-PackageId "ResearchMate.x64.$number"),"N")).ToString("D")
    & "$tools/candle.exe" -nologo "-dProductCode=$product" -arch x64 "-dVersion=$number" "-dIcon=$root\desktop\ResearchMate.ico" "-I$work" -out product.wixobj "$PSScriptRoot\Installer.wxs"
    if($LASTEXITCODE){throw 'WiX compiler failed'}
    # ICE91 flags all profile files, which are intentional in this per-user package.
    & "$tools/light.exe" -nologo -sice:ICE91 -spdb -out $msi product.wixobj
    if($LASTEXITCODE){throw 'WiX linker failed'}
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    $temp="$work/$prefix-win-x64.zip"
    [IO.Compression.ZipFile]::CreateFromDirectory($app,$temp,[IO.Compression.CompressionLevel]::Optimal,$true)
    Copy-Item -LiteralPath $temp -Destination $zip -Force
    Get-FileHash -LiteralPath $msi,$zip -Algorithm SHA256 | ForEach-Object {
        $_.Hash.ToLowerInvariant()+'  '+(Split-Path $_.Path -Leaf)
    } | Set-Content -LiteralPath "$dist/$prefix-SHA256SUMS.txt" -Encoding ASCII
    Write-Host "Packaged $msi and $zip"
} finally {Pop-Location}
