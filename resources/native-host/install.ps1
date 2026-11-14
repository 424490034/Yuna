param(
  [ValidateSet('chrome', 'edge', 'firefox')]
  [string[]]$Browsers = @('chrome', 'edge', 'firefox')
)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $MyInvocation.MyCommand.Path

$manifests = @{
  chrome  = 'com.yuna.download_host.chrome.json'
  edge    = 'com.yuna.download_host.edge.json'
  firefox = 'com.yuna.download_host.firefox.json'
}

$keys = @{
  chrome  = 'HKCU:\Software\Google\Chrome\NativeMessagingHosts\com.yuna.download_host'
  edge    = 'HKCU:\Software\Microsoft\Edge\NativeMessagingHosts\com.yuna.download_host'
  firefox = 'HKCU:\Software\Mozilla\NativeMessagingHosts\com.yuna.download_host'
}

foreach ($browser in $Browsers) {
  $manifest = Join-Path $root $manifests[$browser]
  if (-not (Test-Path -LiteralPath $manifest)) {
    Write-Warning "缺少 $browser 清单，请先在应用内生成原生消息主机：$manifest"
    continue
  }
  New-Item -Path $keys[$browser] -Force | Out-Null
  Set-Item -Path $keys[$browser] -Value $manifest
  Write-Output "已注册 $browser -> $manifest"
}
