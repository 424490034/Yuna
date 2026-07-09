param(
    [string]$action
)

if ($action -eq "hide") {
    Set-ItemProperty -Path 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Explorer\Advanced' -Name 'HideIcons' -Value 1
} elseif ($action -eq "show") {
    Set-ItemProperty -Path 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Explorer\Advanced' -Name 'HideIcons' -Value 0
} else {
    Write-Host "Invalid parameter. Use 'hide' or 'show'."
    exit 1
}

Stop-Process -Name explorer
Start-Process explorer
