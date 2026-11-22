param(
  [ValidateSet('chrome', 'edge', 'firefox')]
  [string[]]$Browsers = @('chrome', 'edge', 'firefox')
)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $MyInvocation.MyCommand.Path

$keys = @{
  chrome  = 'HKCU:\Software\Google\Chrome\NativeMessagingHosts\com.yuna.browser_relay'
  edge    = 'HKCU:\Software\Microsoft\Edge\NativeMessagingHosts\com.yuna.browser_relay'
  firefox = 'HKCU:\Software\Mozilla\NativeMessagingHosts\com.yuna.browser_relay'
}

$files = @{
  chrome  = 'com.yuna.browser_relay.chrome.json'
  edge    = 'com.yuna.browser_relay.edge.json'
  firefox = 'com.yuna.browser_relay.firefox.json'
}

foreach ($browser in $Browsers) {
  if (Test-Path -LiteralPath $keys[$browser]) {
    Remove-Item -LiteralPath $keys[$browser] -Force
  }
  $manifest = Join-Path $root $files[$browser]
  if (Test-Path -LiteralPath $manifest) {
    Remove-Item -LiteralPath $manifest -Force
  }
  Write-Output ("已移除 {0}" -f $browser)
}

foreach ($name in @('yuna-browser-relay-host.exe', 'yuna-browser-relay-host.cmd', 'launcher.conf')) {
  $target = Join-Path $root $name
  if (Test-Path -LiteralPath $target) {
    Remove-Item -LiteralPath $target -Force
  }
}
