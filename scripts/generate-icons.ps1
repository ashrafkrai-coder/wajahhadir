Add-Type -AssemblyName System.Drawing

function Write-Icon([string]$Path, [int]$Size, [bool]$Maskable) {
  $bmp = [System.Drawing.Bitmap]::new($Size, $Size)
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
  $g.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
  $scale = $Size / 512.0
  $g.ScaleTransform([single]$scale, [single]$scale)

  $bg = [System.Drawing.Drawing2D.LinearGradientBrush]::new([System.Drawing.Rectangle]::new(0, 0, 512, 512), [System.Drawing.Color]::FromArgb(23, 99, 68), [System.Drawing.Color]::FromArgb(35, 123, 84), 45)
  $g.FillRectangle($bg, 0, 0, 512, 512)
  $bg.Dispose()

  $paper = [System.Drawing.SolidBrush]::new([System.Drawing.Color]::White)
  $shade = [System.Drawing.Pen]::new([System.Drawing.Color]::FromArgb(145, 189, 163), 9)
  $lines = [System.Drawing.Pen]::new([System.Drawing.Color]::FromArgb(182, 210, 192), 8)
  $g.FillPolygon($paper, [System.Drawing.PointF[]]@([System.Drawing.PointF]::new(70,154),[System.Drawing.PointF]::new(180,145),[System.Drawing.PointF]::new(256,182),[System.Drawing.PointF]::new(256,374),[System.Drawing.PointF]::new(180,352),[System.Drawing.PointF]::new(70,374)))
  $g.FillPolygon($paper, [System.Drawing.PointF[]]@([System.Drawing.PointF]::new(442,154),[System.Drawing.PointF]::new(332,145),[System.Drawing.PointF]::new(256,182),[System.Drawing.PointF]::new(256,374),[System.Drawing.PointF]::new(332,352),[System.Drawing.PointF]::new(442,374)))
  $shade.StartCap = [System.Drawing.Drawing2D.LineCap]::Round; $shade.EndCap = [System.Drawing.Drawing2D.LineCap]::Round
  $lines.StartCap = [System.Drawing.Drawing2D.LineCap]::Round; $lines.EndCap = [System.Drawing.Drawing2D.LineCap]::Round
  $g.DrawLine($shade, 256, 182, 256, 374)
  foreach ($y in @(203,247)) { $g.DrawLine($lines, 101, $y, 228, ($y + 18)); $g.DrawLine($lines, 411, $y, 284, ($y + 18)) }
  $g.FillEllipse($paper, 310, 285, 132, 132)
  $green = [System.Drawing.SolidBrush]::new([System.Drawing.Color]::FromArgb(35, 123, 84))
  $g.FillEllipse($green, 322, 297, 108, 108)
  $check = [System.Drawing.Pen]::new([System.Drawing.Color]::White, 13)
  $check.StartCap = [System.Drawing.Drawing2D.LineCap]::Round; $check.EndCap = [System.Drawing.Drawing2D.LineCap]::Round
  $check.LineJoin = [System.Drawing.Drawing2D.LineJoin]::Round
  $g.DrawLines($check, [System.Drawing.PointF[]]@([System.Drawing.PointF]::new(347,351),[System.Drawing.PointF]::new(367,371),[System.Drawing.PointF]::new(406,328)))
  $bmp.Save($Path, [System.Drawing.Imaging.ImageFormat]::Png)
  $check.Dispose(); $green.Dispose(); $paper.Dispose(); $shade.Dispose(); $lines.Dispose(); $g.Dispose(); $bmp.Dispose()
}

$root = Split-Path -Parent $PSScriptRoot
$icons = Join-Path $root 'icons'
Write-Icon (Join-Path $icons 'icon-192.png') 192 $false
Write-Icon (Join-Path $icons 'icon-512.png') 512 $false
Write-Icon (Join-Path $icons 'icon-maskable-512.png') 512 $true
Write-Icon (Join-Path $icons 'apple-touch-icon.png') 180 $false
