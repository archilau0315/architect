# 把 PNG 转成多尺寸 Windows 图标（.ico），供快捷方式使用
param(
  [Parameter(Mandatory = $true)][string]$Png,
  [Parameter(Mandatory = $true)][string]$Ico
)

Add-Type -AssemblyName System.Drawing

$sizes = 256, 128, 64, 48, 32, 16
$source = [System.Drawing.Image]::FromFile((Resolve-Path $Png))
$frames = @()

foreach ($size in $sizes) {
  $bmp = New-Object System.Drawing.Bitmap $size, $size
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
  $g.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
  $g.DrawImage($source, 0, 0, $size, $size)
  $g.Dispose()

  $ms = New-Object System.IO.MemoryStream
  $bmp.Save($ms, [System.Drawing.Imaging.ImageFormat]::Png)
  $bmp.Dispose()
  $frames += , $ms.ToArray()
  $ms.Dispose()
}

$source.Dispose()

$buffer = New-Object System.IO.MemoryStream
$writer = New-Object System.IO.BinaryWriter $buffer
# ICONDIR：保留位 0、类型 1（图标）、图像数量
$writer.Write([UInt16]0)
$writer.Write([UInt16]1)
$writer.Write([UInt16]$sizes.Count)

$offset = 6 + 16 * $sizes.Count
for ($i = 0; $i -lt $sizes.Count; $i++) {
  $size = $sizes[$i]
  $bytes = $frames[$i]
  # 256 尺寸在目录项里写 0（ICO 规范要求）
  $dim = if ($size -ge 256) { 0 } else { $size }
  $writer.Write([Byte]$dim)
  $writer.Write([Byte]$dim)
  $writer.Write([Byte]0)   # 调色板数
  $writer.Write([Byte]0)   # 保留位
  $writer.Write([UInt16]1) # 色彩平面
  $writer.Write([UInt16]32)# 位深
  $writer.Write([UInt32]$bytes.Length)
  $writer.Write([UInt32]$offset)
  $offset += $bytes.Length
}

foreach ($bytes in $frames) { $writer.Write($bytes) }
$writer.Flush()
[System.IO.File]::WriteAllBytes($Ico, $buffer.ToArray())
$writer.Dispose()
$buffer.Dispose()

Write-Output ("Ico written: " + $Ico + " (" + (Get-Item $Ico).Length + " bytes)")
