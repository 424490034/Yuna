// info UIA 脚本公共实现：节点读取、路径计算、条件匹配与快照遍历

import { ARGS_TOKEN, POWERSHELL_PRELUDE, withScriptArgs } from './common';

/** 共用 UIA 辅助函数 */
const AX_HELPERS = `function ConvertTo-PixelValue($value) {
  try {
    $number = [double]$value
    if ([double]::IsNaN($number) -or [double]::IsInfinity($number)) { return 0 }
    if ($number -gt 2147483647) { return 2147483647 }
    if ($number -lt -2147483648) { return -2147483648 }
    return [int][math]::Round($number)
  } catch {
    return 0
  }
}
function New-NodeObject($element, [int[]]$path, [int]$depth) {
  $current = $element.Current
  $rect = $current.BoundingRectangle
  $runtimeId = @()
  try { $runtimeId = @($element.GetRuntimeId()) } catch { $runtimeId = @() }
  $value = $null
  try {
    $pattern = $null
    if ($element.TryGetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern, [ref]$pattern)) {
      $value = [string]$pattern.Current.Value
    }
  } catch {
    $value = $null
  }
  return [ordered]@{
    path = @($path)
    runtimeId = @($runtimeId)
    role = [string]$current.ControlType.ProgrammaticName
    name = [string]$current.Name
    automationId = [string]$current.AutomationId
    className = [string]$current.ClassName
    value = $value
    bounds = [ordered]@{
      x = ConvertTo-PixelValue $rect.X
      y = ConvertTo-PixelValue $rect.Y
      width = ConvertTo-PixelValue $rect.Width
      height = ConvertTo-PixelValue $rect.Height
    }
    enabled = [bool]$current.IsEnabled
    offscreen = [bool]$current.IsOffscreen
    childCount = 0
    depth = $depth
  }
}
function Test-SameRuntimeId($left, $right) {
  $leftId = $null
  $rightId = $null
  try { $leftId = @($left.GetRuntimeId()) } catch { return $false }
  try { $rightId = @($right.GetRuntimeId()) } catch { return $false }
  if ($leftId.Count -ne $rightId.Count) { return $false }
  for ($i = 0; $i -lt $leftId.Count; $i++) {
    if ([int]$leftId[$i] -ne [int]$rightId[$i]) { return $false }
  }
  return $true
}
function Get-ElementPath($element, $root) {
  $segments = New-Object System.Collections.ArrayList
  $current = $element
  while ($true) {
    if (Test-SameRuntimeId $current $root) { break }
    $parent = [System.Windows.Automation.TreeWalker]::RawViewWalker.GetParent($current)
    if ($null -eq $parent) { return $null }
    $siblings = @($parent.FindAll([System.Windows.Automation.TreeScope]::Children, [System.Windows.Automation.Condition]::TrueCondition))
    $index = -1
    for ($i = 0; $i -lt $siblings.Count; $i++) {
      if (Test-SameRuntimeId $siblings[$i] $current) { $index = $i; break }
    }
    if ($index -lt 0) { return $null }
    $segments.Insert(0, $index)
    $current = $parent
  }
  return ,$segments.ToArray()
}
function Test-AxMatch($element, $current, $spec) {
  $role = ([string]$current.ControlType.ProgrammaticName).ToLowerInvariant()
  if ($spec.role) {
    $wanted = ([string]$spec.role).ToLowerInvariant()
    if (($role -ne $wanted) -and ($role -ne ('controltype.' + $wanted))) { return $false }
  }
  if ($spec.name) {
    $name = ([string]$current.Name).ToLowerInvariant()
    if (-not $name.Contains(([string]$spec.name).ToLowerInvariant())) { return $false }
  }
  if ($spec.automationId) {
    if (([string]$current.AutomationId) -ne [string]$spec.automationId) { return $false }
  }
  if ($spec.value) {
    $value = $null
    try {
      $pattern = $null
      if ($element.TryGetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern, [ref]$pattern)) {
        $value = [string]$pattern.Current.Value
      }
    } catch { $value = $null }
    if ($null -eq $value) { return $false }
    if (-not $value.ToLowerInvariant().Contains(([string]$spec.value).ToLowerInvariant())) { return $false }
  }
  return $true
}
function Add-AxSubtree($element, [int[]]$path, [int]$depth) {
  if ($script:axNodes.Count -ge $script:axMaxNodes) { return }
  $children = @()
  if ($depth -lt $script:axMaxDepth) {
    try {
      $children = @($element.FindAll([System.Windows.Automation.TreeScope]::Children, [System.Windows.Automation.Condition]::TrueCondition))
    } catch {
      $children = @()
    }
  }
  $node = New-NodeObject $element $path $depth
  $node.childCount = $children.Count
  [void]$script:axNodes.Add($node)
  for ($i = 0; $i -lt $children.Count; $i++) {
    if ($script:axNodes.Count -ge $script:axMaxNodes) { break }
    Add-AxSubtree $children[$i] ($path + $i) ($depth + 1)
  }
}
function Read-Action($root, $spec) {
  $result = [ordered]@{ ok = $true; window = $null; nodes = @(); node = $null; attributes = @() }
  $handle = [IntPtr][Int64]$spec.hwnd
  $window = [System.Windows.Automation.AutomationElement]::FromHandle($handle)
  if ($null -eq $window) {
    return [ordered]@{ ok = $false; code = 'WINDOW_NOT_FOUND'; message = '目标窗口句柄不可访问' }
  }
  $windowCurrent = $window.Current
  $result.window = [ordered]@{
    handle = $handle.ToInt64()
    name = [string]$windowCurrent.Name
    role = [string]$windowCurrent.ControlType.ProgrammaticName
    className = [string]$windowCurrent.ClassName
    processId = [int]$windowCurrent.ProcessId
  }
  if ($spec.mode -eq 'snapshot') {
    $script:axNodes = New-Object System.Collections.ArrayList
    $script:axMaxDepth = [int]$spec.maxDepth
    $script:axMaxNodes = [int]$spec.maxNodes
    Add-AxSubtree $window @() 0
    $result.nodes = @($script:axNodes)
    return $result
  }
  if ($spec.mode -eq 'query') {
    $all = @($window.FindAll([System.Windows.Automation.TreeScope]::Descendants, [System.Windows.Automation.Condition]::TrueCondition))
    $matches = New-Object System.Collections.ArrayList
    $scanned = 0
    foreach ($element in $all) {
      if ($matches.Count -ge [int]$spec.limit -or $scanned -ge [int]$spec.maxScan) { break }
      $scanned++
      try { $current = $element.Current } catch { continue }
      if (-not (Test-AxMatch $element $current $spec)) { continue }
      $path = Get-ElementPath $element $window
      if ($null -eq $path) { continue }
      [void]$matches.Add((New-NodeObject $element $path (@($path).Count)))
    }
    $result.nodes = @($matches)
    return $result
  }
  $element = $window
  foreach ($index in @($spec.path)) {
    $children = @($element.FindAll([System.Windows.Automation.TreeScope]::Children, [System.Windows.Automation.Condition]::TrueCondition))
    if ($index -lt 0 -or $index -ge $children.Count) {
      return [ordered]@{ ok = $false; code = 'AX_REF_EXPIRED'; message = '目标元素路径已变化' }
    }
    $element = $children[$index]
  }
  $expected = @($spec.runtimeId)
  if ($expected.Count -gt 0) {
    $actual = @($element.GetRuntimeId())
    $same = ($actual.Count -eq $expected.Count)
    if ($same) {
      for ($i = 0; $i -lt $actual.Count; $i++) {
        if ([int]$actual[$i] -ne [int]$expected[$i]) { $same = $false; break }
      }
    }
    if (-not $same) {
      return [ordered]@{ ok = $false; code = 'AX_REF_EXPIRED'; message = '目标元素已重建' }
    }
  }
  $depth = @($spec.path).Count
  if ($spec.mode -eq 'node') {
    $result.node = New-NodeObject $element @($spec.path) $depth
    return $result
  }
  if ($spec.mode -eq 'children') {
    $children = @($element.FindAll([System.Windows.Automation.TreeScope]::Children, [System.Windows.Automation.Condition]::TrueCondition))
    $nodes = New-Object System.Collections.ArrayList
    for ($i = 0; $i -lt $children.Count; $i++) {
      [void]$nodes.Add((New-NodeObject $children[$i] (@($spec.path) + $i) ($depth + 1)))
    }
    $result.nodes = @($nodes)
    return $result
  }
  $attributes = New-Object System.Collections.ArrayList
  $current = $element.Current
  [void]$attributes.Add(@('Name', [string]$current.Name))
  [void]$attributes.Add(@('AutomationId', [string]$current.AutomationId))
  [void]$attributes.Add(@('ClassName', [string]$current.ClassName))
  [void]$attributes.Add(@('ControlType', [string]$current.ControlType.ProgrammaticName))
  [void]$attributes.Add(@('LocalizedControlType', [string]$current.LocalizedControlType))
  [void]$attributes.Add(@('IsEnabled', [string]$current.IsEnabled))
  [void]$attributes.Add(@('IsOffscreen', [string]$current.IsOffscreen))
  [void]$attributes.Add(@('IsKeyboardFocusable', [string]$current.IsKeyboardFocusable))
  [void]$attributes.Add(@('AcceleratorKey', [string]$current.AcceleratorKey))
  [void]$attributes.Add(@('AccessKey', [string]$current.AccessKey))
  [void]$attributes.Add(@('FrameworkId', [string]$current.FrameworkId))
  [void]$attributes.Add(@('ProcessId', [string]$current.ProcessId))
  try {
    $pattern = $null
    if ($element.TryGetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern, [ref]$pattern)) {
      [void]$attributes.Add(@('Value', [string]$pattern.Current.Value))
    }
  } catch { }
  $result.attributes = @($attributes)
  return $result
}
`;

/** 脚本尾部：加载程序集、解码参数、执行并输出 JSON */
const AX_TRAILER = `try {
  Add-Type -AssemblyName UIAutomationClient
  Add-Type -AssemblyName UIAutomationTypes
  Add-Type -AssemblyName WindowsBase
  $raw = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('${ARGS_TOKEN}'))
  $spec = $raw | ConvertFrom-Json
  $result = Read-Action $null $spec
  $result | ConvertTo-Json -Compress -Depth 20
} catch {
  [ordered]@{ ok = $false; code = 'AX_UNAVAILABLE'; message = $_.Exception.Message } | ConvertTo-Json -Compress
}
`;

/** 构造完整 UIA 脚本并注入参数 */
export function buildAxScript(marker: string, spec: unknown): string {
  const script = `# ${marker}
${POWERSHELL_PRELUDE}${AX_HELPERS}${AX_TRAILER}`;
  return withScriptArgs(script, spec);
}
