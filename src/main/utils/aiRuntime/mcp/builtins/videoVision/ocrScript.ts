// info video_read 的 Windows 内置 OCR 批处理脚本（内嵌为字符串，运行时落盘执行）
// info 脚本只使用 Windows.Media.Ocr（系统自带，无需安装），依赖 Windows PowerShell 5.1
// info 约定输出与 vendor/ocr.js 相同：-Probe 输出 lang/probe-error；批处理输出 == stem == 分段
export const OCR_BATCH_SCRIPT = String.raw`param(
  [string]$Dir,
  [string]$Out,
  [string]$Lang = '',
  [switch]$Probe
)

$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

# single failure exit: probe mode prefixes with probe-error, batch mode writes to stderr
function Stop-With([string]$message) {
  if ($Probe) {
    [Console]::Out.WriteLine('probe-error ' + $message)
  } else {
    [Console]::Error.WriteLine('ocr-error ' + $message)
  }
  exit 1
}

try {
  Add-Type -AssemblyName System.Runtime.WindowsRuntime -ErrorAction Stop
  $null = [Windows.Media.Ocr.OcrEngine, Windows.Foundation, ContentType = WindowsRuntime]
  $null = [Windows.Media.Ocr.OcrResult, Windows.Foundation, ContentType = WindowsRuntime]
  $null = [Windows.Globalization.Language, Windows.Globalization, ContentType = WindowsRuntime]
  $null = [Windows.Storage.StorageFile, Windows.Storage, ContentType = WindowsRuntime]
  $null = [Windows.Storage.FileAccessMode, Windows.Storage, ContentType = WindowsRuntime]
  $null = [Windows.Storage.Streams.IRandomAccessStream, Windows.Storage.Streams, ContentType = WindowsRuntime]
  $null = [Windows.Graphics.Imaging.BitmapDecoder, Windows.Graphics.Imaging, ContentType = WindowsRuntime]
  $null = [Windows.Graphics.Imaging.SoftwareBitmap, Windows.Graphics.Imaging, ContentType = WindowsRuntime]
} catch {
  Stop-With ('Windows OCR cannot be loaded: ' + $_.Exception.Message)
}

# WinRT async to .NET Task helper (Windows PowerShell 5.1 has no await)
$genericMarker = [string][char]96 + '1'
$asTaskGeneric = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
  $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq ('IAsyncOperation' + $genericMarker)
})[0]

if ($null -eq $asTaskGeneric) {
  Stop-With 'Windows OCR helper AsTask is unavailable'
}

function Await($operation, $resultType) {
  $asTask = $asTaskGeneric.MakeGenericMethod($resultType)
  $task = $asTask.Invoke($null, @($operation))
  $task.Wait(-1) | Out-Null
  return $task.Result
}

# probe mode: list installed recognizer languages so the host can pick -Lang
if ($Probe) {
  try {
    $languages = [Windows.Media.Ocr.OcrEngine]::AvailableRecognizerLanguages
  } catch {
    Stop-With ('cannot list recognizer languages: ' + $_.Exception.Message)
  }
  foreach ($language in $languages) {
    [Console]::Out.WriteLine('lang ' + $language.LanguageTag)
  }
  exit 0
}

if ([string]::IsNullOrWhiteSpace($Dir) -or [string]::IsNullOrWhiteSpace($Out)) {
  Stop-With '-Dir and -Out are required'
}

# follow the requested language, otherwise the user profile
$engine = $null
if (-not [string]::IsNullOrWhiteSpace($Lang)) {
  try {
    $language = New-Object Windows.Globalization.Language($Lang)
    $engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromLanguage($language)
  } catch {
    Stop-With ('cannot create language ' + $Lang + ': ' + $_.Exception.Message)
  }
} else {
  $engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromUserProfileLanguages()
}

if ($null -eq $engine) {
  $label = if ([string]::IsNullOrWhiteSpace($Lang)) { 'the user profile' } else { $Lang }
  Stop-With ('no OCR engine for ' + $label)
}

$files = @(Get-ChildItem -LiteralPath $Dir -Filter '*.png' -File | Sort-Object Name)
$builder = New-Object System.Text.StringBuilder
$tab = [string][char]9

foreach ($file in $files) {
  $stem = [System.IO.Path]::GetFileNameWithoutExtension($file.Name)
  $null = $builder.AppendLine('== ' + $stem + ' ==')
  $stream = $null
  $bitmap = $null
  try {
    $storage = Await ([Windows.Storage.StorageFile]::GetFileFromPathAsync($file.FullName)) ([Windows.Storage.StorageFile])
    $stream = Await ($storage.OpenAsync([Windows.Storage.FileAccessMode]::Read)) ([Windows.Storage.Streams.IRandomAccessStream])
    $decoder = Await ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($stream)) ([Windows.Graphics.Imaging.BitmapDecoder])
    $bitmap = Await ($decoder.GetSoftwareBitmapAsync()) ([Windows.Graphics.Imaging.SoftwareBitmap])
    $result = Await ($engine.RecognizeAsync($bitmap)) ([Windows.Media.Ocr.OcrResult])

    $width = 0
    $height = 0
    if ($null -ne $bitmap) {
      $width = [int]$bitmap.PixelWidth
      $height = [int]$bitmap.PixelHeight
    }
    $null = $builder.AppendLine('@@ ' + $width + ' ' + $height)

    foreach ($line in $result.Lines) {
      $text = [string]$line.Text
      $text = $text.Replace([string][char]13, ' ').Replace([string][char]10, ' ').Replace($tab, ' ').Trim()
      if ([string]::IsNullOrWhiteSpace($text)) {
        continue
      }
      $minX = [double]::MaxValue
      $minY = [double]::MaxValue
      $maxX = [double]::MinValue
      $maxY = [double]::MinValue
      $hasBox = $false
      foreach ($word in $line.Words) {
        $rect = $word.BoundingRect
        $x0 = [double]$rect.X
        $y0 = [double]$rect.Y
        $x1 = $x0 + [double]$rect.Width
        $y1 = $y0 + [double]$rect.Height
        if ($x0 -lt $minX) { $minX = $x0 }
        if ($y0 -lt $minY) { $minY = $y0 }
        if ($x1 -gt $maxX) { $maxX = $x1 }
        if ($y1 -gt $maxY) { $maxY = $y1 }
        $hasBox = $true
      }
      if ($hasBox) {
        $coords = [string][Math]::Round($minX) + ' ' + [string][Math]::Round($minY) + ' ' + [string][Math]::Round($maxX) + ' ' + [string][Math]::Round($maxY)
        $null = $builder.AppendLine($coords + $tab + $text)
      } else {
        $null = $builder.AppendLine($text)
      }
    }
  } catch {
    [Console]::Error.WriteLine('ocr-error ' + $file.Name + ': ' + $_.Exception.Message)
    $null = $builder.AppendLine('@@ 0 0')
  } finally {
    if ($null -ne $bitmap) {
      try { $bitmap.Dispose() } catch { }
    }
    if ($null -ne $stream) {
      try { $stream.Dispose() } catch { }
    }
  }
}

$utf8 = New-Object System.Text.UTF8Encoding($false)
[System.IO.File]::WriteAllText($Out, $builder.ToString(), $utf8)
exit 0
`;
