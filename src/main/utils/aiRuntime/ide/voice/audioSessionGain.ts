/**
 * 播放进程音量控制
 *
 * 口径：
 * - Windows 通过 CoreAudio 会话音量把指定进程的播放增益降低/恢复；
 * - 不改动音频段与播放队列，因此避让不会重播错段；
 * - 非 Windows 或系统不支持时返回 false，由调用方保持原音量。
 */

import { spawn } from 'node:child_process';

/** C# CoreAudio 会话音量控制代码 */
const AUDIO_SESSION_GAIN_CS = `
using System;
using System.Runtime.InteropServices;

public static class AudioSessionGain {
  [ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")]
  private class MMDeviceEnumeratorComObject { }

  private enum EDataFlow { eRender = 0, eCapture, eAll }
  private enum ERole { eConsole = 0, eMultimedia, eCommunications }

  [ComImport, Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  private interface IMMDeviceEnumerator {
    int EnumAudioEndpoints(EDataFlow dataFlow, int stateMask, out IMMDeviceCollection devices);
    int GetDefaultAudioEndpoint(EDataFlow dataFlow, ERole role, out IMMDevice endpoint);
    int GetDevice(string id, out IMMDevice device);
    int RegisterEndpointNotificationCallback(IntPtr client);
    int UnregisterEndpointNotificationCallback(IntPtr client);
  }

  [ComImport, Guid("0BD7A1BE-7A1A-44DB-8397-CC5392387B5E"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  private interface IMMDeviceCollection {
    int GetCount(out int count);
    int Item(int index, out IMMDevice device);
  }

  [ComImport, Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  private interface IMMDevice {
    int Activate(ref Guid iid, int clsCtx, IntPtr activationParams, [MarshalAs(UnmanagedType.IUnknown)] out object instance);
    int OpenPropertyStore(int access, out IntPtr properties);
    int GetId([MarshalAs(UnmanagedType.LPWStr)] out string id);
    int GetState(out int state);
  }

  [ComImport, Guid("77AA99A0-1BD6-484F-8BC7-2C654C9A9B6F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  private interface IAudioSessionManager2 {
    int GetAudioSessionControl(IntPtr sessionGuid, int streamFlags, out IAudioSessionControl sessionControl);
    int GetSimpleAudioVolume(IntPtr sessionGuid, int streamFlags, out ISimpleAudioVolume audioVolume);
    int GetSessionEnumerator(out IAudioSessionEnumerator sessionEnumerator);
    int RegisterSessionNotification(IntPtr sessionNotification);
    int UnregisterSessionNotification(IntPtr sessionNotification);
    int RegisterDuckNotification(string sessionId, IntPtr duckNotification);
    int UnregisterDuckNotification(IntPtr duckNotification);
  }

  [ComImport, Guid("E2F5BB11-0570-40CA-ACDD-3AA01277DEE8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  private interface IAudioSessionEnumerator {
    int GetCount(out int sessionCount);
    int GetSession(int sessionCount, out IAudioSessionControl session);
  }

  [ComImport, Guid("F4B1A599-7266-4319-A8CA-E70ACB11E8CD"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  private interface IAudioSessionControl {
    int GetState(out int state);
    int GetDisplayName([MarshalAs(UnmanagedType.LPWStr)] out string name);
    int SetDisplayName([MarshalAs(UnmanagedType.LPWStr)] string name, ref Guid eventContext);
    int GetIconPath([MarshalAs(UnmanagedType.LPWStr)] out string path);
    int SetIconPath([MarshalAs(UnmanagedType.LPWStr)] string path, ref Guid eventContext);
    int GetGroupingParam(out Guid groupingParam);
    int SetGroupingParam(ref Guid groupingParam, ref Guid eventContext);
    int RegisterAudioSessionNotification(IntPtr client);
    int UnregisterAudioSessionNotification(IntPtr client);
  }

  [ComImport, Guid("BFB7FF88-7239-4FC9-8FA2-07C950BE9C6D"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  private interface IAudioSessionControl2 {
    int GetState(out int state);
    int GetDisplayName([MarshalAs(UnmanagedType.LPWStr)] out string name);
    int SetDisplayName([MarshalAs(UnmanagedType.LPWStr)] string name, ref Guid eventContext);
    int GetIconPath([MarshalAs(UnmanagedType.LPWStr)] out string path);
    int SetIconPath([MarshalAs(UnmanagedType.LPWStr)] string path, ref Guid eventContext);
    int GetGroupingParam(out Guid groupingParam);
    int SetGroupingParam(ref Guid groupingParam, ref Guid eventContext);
    int RegisterAudioSessionNotification(IntPtr client);
    int UnregisterAudioSessionNotification(IntPtr client);
    int GetSessionIdentifier([MarshalAs(UnmanagedType.LPWStr)] out string id);
    int GetSessionInstanceIdentifier([MarshalAs(UnmanagedType.LPWStr)] out string id);
    int GetProcessId(out int processId);
    int IsSystemSoundsSession();
    int SetDuckingPreference(bool optOut);
  }

  [ComImport, Guid("87CE5498-68D6-44E5-9215-6DA47EF883D8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  private interface ISimpleAudioVolume {
    int SetMasterVolume(float level, ref Guid eventContext);
    int GetMasterVolume(out float level);
    int SetMute(bool mute, ref Guid eventContext);
    int GetMute(out bool mute);
  }

  public static bool SetGain(int processId, float gain) {
    var enumerator = (IMMDeviceEnumerator)new MMDeviceEnumeratorComObject();
    IMMDevice device;
    if (enumerator.GetDefaultAudioEndpoint(EDataFlow.eRender, ERole.eMultimedia, out device) != 0) {
      return false;
    }
    var iid = typeof(IAudioSessionManager2).GUID;
    object managerObject;
    if (device.Activate(ref iid, 23, IntPtr.Zero, out managerObject) != 0) {
      return false;
    }
    var manager = (IAudioSessionManager2)managerObject;
    IAudioSessionEnumerator sessions;
    if (manager.GetSessionEnumerator(out sessions) != 0) {
      return false;
    }
    int count;
    sessions.GetCount(out count);
    bool applied = false;
    var context = Guid.Empty;
    for (int index = 0; index < count; index += 1) {
      IAudioSessionControl control;
      if (sessions.GetSession(index, out control) != 0 || control == null) {
        continue;
      }
      var control2 = control as IAudioSessionControl2;
      if (control2 == null) {
        continue;
      }
      int pid;
      if (control2.GetProcessId(out pid) != 0 || pid != processId) {
        continue;
      }
      var volume = control as ISimpleAudioVolume;
      if (volume == null) {
        continue;
      }
      if (volume.SetMasterVolume(gain, ref context) == 0) {
        applied = true;
      }
    }
    return applied;
  }
}
`;

/** 将 PowerShell 脚本编码为 EncodedCommand 所需的 UTF-16LE Base64 */
function encodePowerShell(script: string): string {
  return Buffer.from(script, 'utf16le').toString('base64');
}

/**
 * 设置指定进程的播放增益
 *
 * @param pid 播放进程 id
 * @param gain 增益（0-1）
 * @returns 是否实际应用
 */
export function setProcessAudioGain(pid: number, gain: number): Promise<boolean> {
  if (process.platform !== 'win32' || !Number.isFinite(pid) || pid <= 0) {
    return Promise.resolve(false);
  }
  const level = Math.max(0, Math.min(1, Number.isFinite(gain) ? gain : 1));
  const script = [
    `$code = @'\n${AUDIO_SESSION_GAIN_CS}\n'@`,
    'Add-Type -TypeDefinition $code',
    `if ([AudioSessionGain]::SetGain(${Math.floor(pid)}, ${level.toFixed(4)})) { exit 0 } else { exit 1 }`,
  ].join('\n');
  return new Promise<boolean>((resolve) => {
    try {
      const child = spawn(
        'powershell.exe',
        ['-NoProfile', '-NonInteractive', '-EncodedCommand', encodePowerShell(script)],
        { stdio: 'ignore', windowsHide: true },
      );
      child.once('error', () => resolve(false));
      child.once('close', (code) => resolve(code === 0));
    } catch {
      resolve(false);
    }
  });
}
