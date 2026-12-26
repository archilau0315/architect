# 把 PNG 转成多尺寸 Windows 图标（.ico），供快捷方式使用
# 小尺寸用标准位图帧（兼容性最好），256/128 用 PNG 帧（体积小）
param(
  [Parameter(Mandatory = $true)][string]$Png,
  [Parameter(Mandatory = $true)][string]$Ico
)

Add-Type -AssemblyName System.Drawing

# 位图帧：BITMAPINFOHEADER + 自下而上的 BGRA 像素 + AND 掩码
function New-DibFrame($bitmap) {
  $w = $bitmap.Width
  $h = $bitmap.Height
  $ms = New-Object System.IO.MemoryStream
  $bw = New-Object System.IO.BinaryWriter $ms

  $bw.Write([UInt32]40)            # biSize
  $bw.Write([Int32]$w)             # biWidth
  $bw.Write([Int32]($h * 2))       # biHeight（XOR 图 + AND 掩码）
  $bw.Write([UInt16]1)             # biPlanes
  $bw.Write([UInt16]32)            # biBitCount
  $bw.Write([UInt32]0)             # biCompression = BI_RGB
  $bw.Write([UInt32]($w * $h * 4)) # biSizeImage
  $bw.Write([Int32]0)              # 水平分辨率
  $bw.Write([Int32]0)              # 垂直分辨率
  $bw.Write([UInt32]0)             # 调色板数
  $bw.Write([UInt32]0)             # 重要颜色数

  for ($y = $h - 1; $y -ge 0; $y--) {
    for ($x = 0; $x -lt $w; $x++) {
      $c = $bitmap.GetPixel($x, $y)
      $bw.Write([Byte]$c.B)
      $bw.Write([Byte]$c.G)
      $bw.Write([Byte]$c.R)
      $bw.Write([Byte]$c.A)
    }
  }

  $rowBytes = [Math]::Floor(($w + 31) / 32) * 4
  $bw.Write((New-Object byte[] ($rowBytes * $h)))
  $bw.Flush()
  $bytes = $ms.ToArray()
  $bw.Dispose()
  $ms.Dispose()
  return , $bytes
}

function New-PngFrame($bitmap) {
  $ms = New-Object System.IO.MemoryStream
  $bitmap.Save($ms, [System.Drawing.Imaging.ImageFormat]::Png)
  $bytes = $ms.ToArray()
  $ms.Dispose()
  return , $bytes
}

$sizes = 256, 128, 64, 48, 32, 16
$source = [System.Drawing.Image]::FromFile((Resolve-Path $Png))
$frames = @()

foreach ($size in $sizes) {
  $bmp = New-Object System.Drawing.Bitmap $size, $size, ([System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
  $g.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
  $g.Clear([System.Drawing.Color]::Transparent)
  $g.DrawImage($source, 0, 0, $size, $size)
  $g.Dispose()

  if ($size -ge 128) {
    $frames += , (New-PngFrame $bmp)
  }
  else {
    $frames += , (New-DibFrame $bmp)
  }
  $bmp.Dispose()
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
  $writer.Write([Byte]0)    # 调色板数
  $writer.Write([Byte]0)    # 保留位
  $writer.Write([UInt16]1)  # 色彩平面
  $writer.Write([UInt16]32) # 位深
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
