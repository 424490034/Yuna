param(
  [ValidateSet('chrome', 'edge', 'firefox')]
  [string[]]$Browsers = @('chrome', 'edge', 'firefox')
)

$ErrorActionPreference = 'Stop'

$keys = @{
  chrome  = 'HKCU:\Software\Google\Chrome\NativeMessagingHosts\com.yuna.download_host'
  edge    = 'HKCU:\Software\Microsoft\Edge\NativeMessagingHosts\com.yuna.download_host'
  firefox = 'HKCU:\Software\Mozilla\NativeMessagingHosts\com.yuna.download_host'
}

foreach ($browser in $Browsers) {
  if (Test-Path -LiteralPath $keys[$browser]) {
    Remove-Item -LiteralPath $keys[$browser] -Recurse -Force
    Write-Output "已移除 $browser 原生消息主机注册"
  }
}
