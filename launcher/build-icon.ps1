# Combines per-size PNGs into a multi-image .ico file.
# Ico spec: 6-byte ICONDIR header + 16-byte ICONDIRENTRY per image + raw PNG payloads.
# Storing PNG bytes directly (rather than BMP+mask) is supported on Vista+ and gives smaller files.

$ErrorActionPreference = 'Stop'
$here = Split-Path -Parent $MyInvocation.MyCommand.Path

$sizes = 256, 128, 64, 48, 32, 16
$pngs = $sizes | ForEach-Object {
    $path = Join-Path $here ("icon_{0}.png" -f $_)
    if (-not (Test-Path $path)) { throw "Missing $path" }
    [pscustomobject]@{ Size = $_; Bytes = [IO.File]::ReadAllBytes($path) }
}

$stream = New-Object System.IO.MemoryStream
$writer = New-Object System.IO.BinaryWriter($stream)

# ICONDIR header
$writer.Write([uint16]0)                 # Reserved
$writer.Write([uint16]1)                 # Type: 1 = ICO
$writer.Write([uint16]$pngs.Count)       # Image count

# Reserve directory entry space; we'll fill payload offsets after we know them.
$dirEntrySize = 16
$headerSize = 6 + ($dirEntrySize * $pngs.Count)
$offset = $headerSize

# ICONDIRENTRY for each image (we'll seek back to write Size/Offset properly)
$entries = @()
foreach ($img in $pngs) {
    $entries += [pscustomobject]@{
        Width = $img.Size
        Height = $img.Size
        DataSize = $img.Bytes.Length
        Offset = $offset
    }
    $offset += $img.Bytes.Length
}

foreach ($e in $entries) {
    # Width/Height field: 0 means 256
    $w = if ($e.Width -ge 256) { 0 } else { $e.Width }
    $h = if ($e.Height -ge 256) { 0 } else { $e.Height }
    $writer.Write([byte]$w)
    $writer.Write([byte]$h)
    $writer.Write([byte]0)        # Color count (palette, 0 for >256 colors)
    $writer.Write([byte]0)        # Reserved
    $writer.Write([uint16]1)      # Color planes
    $writer.Write([uint16]32)     # Bits per pixel
    $writer.Write([uint32]$e.DataSize)
    $writer.Write([uint32]$e.Offset)
}

# Append the raw PNG payloads
foreach ($img in $pngs) {
    $writer.Write($img.Bytes)
}

$writer.Flush()
$icoPath = Join-Path $here 'icon.ico'
[IO.File]::WriteAllBytes($icoPath, $stream.ToArray())
$writer.Close()

Write-Host "Wrote $icoPath ($((Get-Item $icoPath).Length) bytes, $($pngs.Count) sizes: $($sizes -join ', '))"
