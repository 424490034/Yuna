param(
  [Parameter(Mandatory = $true)]
  [ValidatePattern('^[a-p]{32}$')]
  [string]$ExtensionId,
  [ValidateSet('chrome', 'edge', 'firefox')]
  [string[]]$Browsers = @('chrome', 'edge'),
  [string]$HostPath,
  [string]$ExecutablePath
)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
if (-not $HostPath) {
  $exePath = Join-Path $root 'yuna-browser-relay-host.exe'
  $HostPath = if (Test-Path -LiteralPath $exePath) { $exePath } else { Join-Path $root 'yuna-browser-relay-host.cmd' }
}
if ($HostPath.EndsWith('.exe') -and $ExecutablePath) {
  $configPath = Join-Path $root 'launcher.conf'
  $config = "node=$ExecutablePath`nrunAsNode=1`n"
  Set-Content -LiteralPath $configPath -Value $config -Encoding UTF8
}

$manifestDir = Join-Path $root 'manifests'
$targets = @{
  chrome  = @{ file = 'com.yuna.browser_relay.chrome.json'; key = 'HKCU:\Software\Google\Chrome\NativeMessagingHosts\com.yuna.browser_relay'; template = 'chrome.template.json' }
  edge    = @{ file = 'com.yuna.browser_relay.edge.json'; key = 'HKCU:\Software\Microsoft\Edge\NativeMessagingHosts\com.yuna.browser_relay'; template = 'edge.template.json' }
  firefox = @{ file = 'com.yuna.browser_relay.firefox.json'; key = 'HKCU:\Software\Mozilla\NativeMessagingHosts\com.yuna.browser_relay'; template = 'firefox.template.json' }
}

foreach ($browser in $Browsers) {
  $target = $targets[$browser]
  $template = Get-Content -LiteralPath (Join-Path $manifestDir $target.template) -Raw
  if ($browser -eq 'firefox') {
    $rendered = $template.Replace('__HOST_PATH__', $HostPath.Replace('\', '\\')).Replace('__ALLOWED_EXTENSIONS__', ('["' + $ExtensionId + '"]'))
  } else {
    $origin = 'chrome-extension://' + $ExtensionId + '/'
    $rendered = $template.Replace('__HOST_PATH__', $HostPath.Replace('\', '\\')).Replace('__ALLOWED_ORIGINS__', ('["' + $origin + '"]'))
  }
  $manifestPath = Join-Path $root $target.file
  Set-Content -LiteralPath $manifestPath -Value $rendered -Encoding UTF8
  New-Item -Path $target.key -Force | Out-Null
  Set-Item -Path $target.key -Value $manifestPath
  Write-Output ("已注册 {0} -> {1}" -f $browser, $manifestPath)
}
