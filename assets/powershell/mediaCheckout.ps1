# ==========================================
# Windows Media Control Script
# Supports: Play, Pause, Toggle, Prev, Next, Status
# Compatible with Windows PowerShell 5.1 and pwsh
# ==========================================

param(
    [Parameter(Position=0, Mandatory=$false)]
    [string]$Action = ""
)

# Define C# type safely via variable to avoid here-string parsing quirks
$mediaKeyCSharp = @'
using System;
using System.Runtime.InteropServices;
public static class MediaKey {
    [DllImport("user32.dll", SetLastError=true)]
    public static extern void keybd_event(byte bVk, byte bScan, uint dwFlags, UIntPtr dwExtraInfo);
}
'@
Add-Type -TypeDefinition $mediaKeyCSharp -ErrorAction SilentlyContinue

# Ensure WinRT awaiter extensions for IAsyncOperation in Windows PowerShell 5.1
try {
    Add-Type -AssemblyName System.Runtime.WindowsRuntime -ErrorAction SilentlyContinue
} catch {
    # ignore
}

function Send-MediaKey {
    param([byte]$vk)
    $KEYEVENTF_KEYUP = 0x0002
    try {
        [MediaKey]::keybd_event($vk, 0, 0, [UIntPtr]::Zero)
        Start-Sleep -Milliseconds 50
        [MediaKey]::keybd_event($vk, 0, $KEYEVENTF_KEYUP, [UIntPtr]::Zero)
        $msg = ("Sent key code 0x{0:X} (fallback)." -f $vk)
        Write-Host $msg
    } catch {
        $err = $_.Exception.Message
        $msg = ("Error sending key 0x{0:X}: {1}" -f $vk, $err)
        Write-Host $msg
    }
}

function Get-GSMTCManager {
    try {
        $req = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager, Windows, ContentType=WindowsRuntime]::RequestAsync()
        return $req.GetAwaiter().GetResult()
    } catch {
        return $null
    }
}

function Pause-Playback {
    $manager = Get-GSMTCManager
    if ($manager) {
        try {
            $session = $manager.GetCurrentSession()
            if ($session) {
                $res = $session.TryPauseAsync().GetAwaiter().GetResult()
                if ($res) { Write-Host "Paused via GSMTC."; return }
            }
        } catch {
            # ignore
        }
    }
    Send-MediaKey 0xB3
}

function Resume-Playback {
    $manager = Get-GSMTCManager
    if ($manager) {
        try {
            $session = $manager.GetCurrentSession()
            if ($session) {
                $res = $session.TryPlayAsync().GetAwaiter().GetResult()
                if ($res) { Write-Host "Resumed via GSMTC."; return }
            }
        } catch {
            # ignore
        }
    }
    Send-MediaKey 0xB3
}

function Toggle-Playback {
    $manager = Get-GSMTCManager
    if ($manager) {
        try {
            $session = $manager.GetCurrentSession()
            if ($session) {
                $info = $session.GetPlaybackInfo()
                if ($info) {
                    $status = $info.PlaybackStatus.ToString()
                    if ($status -eq "Playing") {
                        $session.TryPauseAsync().GetAwaiter().GetResult() | Out-Null
                        Write-Host "Toggled to Pause."
                        return
                    } else {
                        $session.TryPlayAsync().GetAwaiter().GetResult() | Out-Null
                        Write-Host "Toggled to Play."
                        return
                    }
                }
            }
        } catch {
            # ignore
        }
    }
    Send-MediaKey 0xB3
}

function Next-Track {
    $manager = Get-GSMTCManager
    if ($manager) {
        try {
            $session = $manager.GetCurrentSession()
            if ($session) {
                $res = $session.TrySkipNextAsync().GetAwaiter().GetResult()
                if ($res) { Write-Host "Skipped to next via GSMTC."; return }
            }
        } catch {
            # ignore
        }
    }
    Send-MediaKey 0xB0
}

function Previous-Track {
    $manager = Get-GSMTCManager
    if ($manager) {
        try {
            $session = $manager.GetCurrentSession()
            if ($session) {
                $res = $session.TrySkipPreviousAsync().GetAwaiter().GetResult()
                if ($res) { Write-Host "Skipped to previous via GSMTC."; return }
            }
        } catch {
            # ignore
        }
    }
    Send-MediaKey 0xB1
}


# ===========================
# CLI Interface
# ===========================
$actionNormalized = ($Action -as [string]).ToLower()

if ($actionNormalized -eq "pp" -or $actionNormalized -eq "pause") {
    Pause-Playback
}
elseif ($actionNormalized -eq "pr" -or $actionNormalized -eq "resume") {
    Resume-Playback
}
elseif ($actionNormalized -eq "tp" -or $actionNormalized -eq "toggle") {
    Toggle-Playback
}
elseif ($actionNormalized -eq "prev") {
    Previous-Track
}
elseif ($actionNormalized -eq "next") {
    Next-Track
}
else {
    $scriptName = if ($MyInvocation.MyCommand.Name) { $MyInvocation.MyCommand.Name } else { "run.ps1" }
    Write-Output "Usage: .\$scriptName [pp|pr|tp|prev|next]"
    Write-Output "  pp|pause   - Pause"
    Write-Output "  pr|resume  - Resume (Play)"
    Write-Output "  tp|toggle  - Toggle Play/Pause"
    Write-Output "  prev       - Previous Track"
    Write-Output "  next       - Next Track"
}
