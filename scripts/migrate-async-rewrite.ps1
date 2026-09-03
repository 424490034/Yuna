# Async 组件迁移 — 相对引用批量改写 v2（预计算映射 + -replace，无 delegate 作用域问题）
$ErrorActionPreference = 'Stop'
$base = 'd:\code\me\yuan-platform\src\renderer\packages\ide\src\features\async'
$c = "$base\components"

# name -> 目标组（从磁盘扫描）
$nameGroup = @{}
foreach ($g in @('shell','panel','sidebar','editor','menus','common','settings')) {
  Get-ChildItem "$c\$g" -Filter '*.ts*' | ForEach-Object { $nameGroup[$_.BaseName] = $g }
}
Get-ChildItem "$base\utils" -Filter '*.ts' | ForEach-Object { $nameGroup[$_.BaseName] = 'utils' }
Get-ChildItem "$base\types" -Filter '*.ts' | ForEach-Object { $nameGroup[$_.BaseName] = 'types' }
Get-ChildItem "$base\hooks" -Filter '*.ts' | ForEach-Object { $nameGroup[$_.BaseName] = 'hooks' }
Get-ChildItem "$c\editor\terminalShared" | ForEach-Object { $nameGroup[$_.BaseName] = 'terminalShared' }
$nameGroup['i18n'] = 'i18n'

# 计算名字相对 sub 组的引用路径
function Get-RelPath {
  param([string]$name, [string]$sub)
  $g = $nameGroup[$name]
  if (-not $g) { return $null }
  $b = $name
  if ($g -like 'types:*') { $b = $g.Split(':')[1]; $g = 'types' }
  $dirs = @('shell','panel','sidebar','editor','menus','common','settings')
  if ($dirs -contains $g) {
    if ($sub -eq $g) { return "./$b" }
    return "../$g/$b"
  }
  if ($g -eq 'terminalShared') {
    if ($sub -eq 'editor') { return "./terminalShared/$b" }
    return "../editor/terminalShared/$b"
  }
  if ($g -eq 'utils') { return "../../utils/$b" }
  if ($g -eq 'types') { return "../../types/$b" }
  if ($g -eq 'hooks') { return "../../hooks/$b" }
  if ($g -eq 'i18n') { return '../../i18n' }
  return $null
}

$totalReplaced = 0
$unresolved = @{}
foreach ($sub in @('shell','panel','sidebar','editor','menus','common','settings')) {
  # 预计算该组的映射表：源引用形态 -> 目标引用
  $map = [ordered]@{}
  foreach ($name in $nameGroup.Keys) {
    $rel = Get-RelPath -name $name -sub $sub
    if (-not $rel) { continue }
    foreach ($prefix in @('./', '../', '../app/', './app/', '../terminalWindow/', './terminalWindow/', './hooks/', '../hooks/')) {
      $map["from '$prefix$name'"] = "from '$rel'"
    }
  }
  foreach ($f in (Get-ChildItem "$c\$sub" -Filter '*.ts*')) {
    $content = Get-Content $f.FullName -Raw
    $before = $content
    foreach ($k in $map.Keys) {
      $content = $content.Replace($k, $map[$k])
    }
    # 样式与全局 css
    $content = $content -replace "import '\.\./styles/([^']+)';", "import '../../styles/`$1';"
    $content = $content -replace "import '\./styles/([^']+)';", "import '../../styles/`$1';"
    $content = $content -replace "import '\.\.?/index\.css';\r?\n", ''
    if ($content -ne $before) {
      $totalReplaced++
      Set-Content $f.FullName $content -NoNewline -Encoding UTF8
    }
    # 记录仍未解析的相对引用
    $ms = [regex]::Matches($content, "from '(\.\.?/(?:app/|terminalWindow/|hooks/)?[^'.][^']*)'")
    foreach ($m in $ms) {
      $ref = $m.Groups[1].Value
      if ($ref -like '../styles/*' -or $ref -like './styles/*' -or $ref -like '*index.css') { continue }
      $unresolved[$ref] = $true
    }
  }
}
Write-Host "files changed: $totalReplaced"
Write-Host 'remaining relative refs (sample):'
$unresolved.Keys | Sort-Object -Unique | Select-Object -First 50
