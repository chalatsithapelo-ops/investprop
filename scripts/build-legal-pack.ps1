param(
    [Parameter(Mandatory = $true)][string]$Name,
    [string]$Title = $Name
)
$ErrorActionPreference = 'Stop'
$root = Join-Path $PSScriptRoot '..\proposal\refuge-legal-pack'
$root = (Resolve-Path $root).Path
$srcDir = Join-Path $root 'src'
$css = [System.IO.File]::ReadAllText((Join-Path $srcDir 'style.css'), [Text.Encoding]::UTF8)
$bodyFile = Get-ChildItem $srcDir -Filter "$Name*.html" | Select-Object -First 1
if (-not $bodyFile) { throw "No fragment for $Name" }
$body = [System.IO.File]::ReadAllText($bodyFile.FullName, [Text.Encoding]::UTF8)
$html = "<!doctype html><html lang=`"en`"><head><meta charset=`"utf-8`"/><title>$Title</title><style>$css</style></head><body>$body</body></html>"
$htmlPath = Join-Path $root "$Title.html"
[System.IO.File]::WriteAllText($htmlPath, $html, (New-Object System.Text.UTF8Encoding($false)))

Get-Process WINWORD -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
$word = New-Object -ComObject Word.Application
$word.Visible = $false
$word.DisplayAlerts = 0
try {
    $doc = $word.Documents.Open($htmlPath, [ref]$false, [ref]$false)
    [string]$docx = Join-Path $root "$Title.docx"
    [string]$pdf = Join-Path $root "$Title.pdf"
    foreach ($p in @($docx, $pdf)) { if (Test-Path $p) { Remove-Item $p -Force } }
    $doc.SaveAs2($docx, [ref]16)
    $doc.SaveAs2($pdf, [ref]17)
    $doc.Close([ref]$false)
    Write-Host "OK $Title"
}
finally {
    $word.Quit()
    [System.Runtime.InteropServices.Marshal]::ReleaseComObject($word) | Out-Null
    [System.GC]::Collect()
}
