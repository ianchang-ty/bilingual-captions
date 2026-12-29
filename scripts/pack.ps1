param(
    [string]$OutDir = "dist"
)

$ErrorActionPreference = "Stop"
Set-StrictMode -Version Latest

$repoRoot = Split-Path -Parent $PSScriptRoot
$manifestPath = Join-Path $repoRoot "manifest.json"

if (-not (Test-Path -LiteralPath $manifestPath)) {
    throw "manifest.json not found in repository root."
}

$manifest = Get-Content -LiteralPath $manifestPath -Raw -Encoding UTF8 | ConvertFrom-Json
if ($manifest.manifest_version -ne 3) {
    throw "Expected manifest_version 3, got '$($manifest.manifest_version)'."
}
if ([string]::IsNullOrWhiteSpace($manifest.version)) {
    throw "manifest.json is missing a valid version field."
}

$referenced = New-Object System.Collections.Generic.HashSet[string]
[void]$referenced.Add("manifest.json")

foreach ($prop in $manifest.icons.PSObject.Properties) {
    [void]$referenced.Add([string]$prop.Value)
}
if ($null -ne $manifest.action -and $null -ne $manifest.action.default_icon) {
    foreach ($prop in $manifest.action.default_icon.PSObject.Properties) {
        [void]$referenced.Add([string]$prop.Value)
    }
}
foreach ($cs in $manifest.content_scripts) {
    foreach ($js in $cs.js) { [void]$referenced.Add([string]$js) }
    foreach ($css in $cs.css) { [void]$referenced.Add([string]$css) }
}
foreach ($war in $manifest.web_accessible_resources) {
    foreach ($res in $war.resources) { [void]$referenced.Add([string]$res) }
}

foreach ($extra in @("Nunito-OFL.txt", "README.txt")) {
    if (Test-Path -LiteralPath (Join-Path $repoRoot $extra)) {
        [void]$referenced.Add($extra)
    }
}

$filesToPack = @($referenced) | Sort-Object
foreach ($relPath in $filesToPack) {
    $normalized = $relPath -replace '/', [System.IO.Path]::DirectorySeparatorChar
    $fullPath = Join-Path $repoRoot $normalized
    if (-not (Test-Path -LiteralPath $fullPath -PathType Leaf)) {
        throw "Required extension asset missing: $relPath"
    }
}

$targetOutDir = if ([System.IO.Path]::IsPathRooted($OutDir)) {
    $OutDir
} else {
    Join-Path $repoRoot $OutDir
}

if (-not (Test-Path -LiteralPath $targetOutDir)) {
    [void](New-Item -ItemType Directory -Path $targetOutDir -Force)
}

$zipName = "bilingual-captions-v$($manifest.version).zip"
$zipPath = Join-Path $targetOutDir $zipName
if (Test-Path -LiteralPath $zipPath) {
    Remove-Item -LiteralPath $zipPath -Force
}

Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem

$zipStream = [System.IO.File]::Open($zipPath, [System.IO.FileMode]::CreateNew)
try {
    $archive = New-Object System.IO.Compression.ZipArchive($zipStream, [System.IO.Compression.ZipArchiveMode]::Create, $false)
    try {
        foreach ($relPath in $filesToPack) {
            $entryName = $relPath -replace '\\', '/'
            $localFile = Join-Path $repoRoot ($relPath -replace '/', [System.IO.Path]::DirectorySeparatorChar)
            [void][System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile(
                $archive,
                $localFile,
                $entryName,
                [System.IO.Compression.CompressionLevel]::Optimal
            )
        }
    } finally {
        $archive.Dispose()
    }
} finally {
    $zipStream.Dispose()
}

Write-Output "Packed $($filesToPack.Count) runtime files -> $OutDir/$zipName"
