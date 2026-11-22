// info 桌面后端工厂：按平台选择 Windows/macOS/Linux 实现，未接入平台明确拒绝
// info 平台差异只影响能力可用性，不用静默降级掩盖缺失后端

import { AxRefRegistry } from './axRefs';
import { createCommandRunner, type CommandRunner } from './commandRunner';
import { LinuxDesktopBackend } from './backends/linux';
import { MacDesktopBackend } from './backends/macos';
import { UnsupportedDesktopBackend } from './backends/unsupported';
import { WindowsDesktopBackend } from './backends/windows';
import type {
  CreateDesktopBackendOptions,
  DesktopBackend,
  LinuxSessionType,
} from './backends/types';
import { createWindowsPowerShellRunner } from './powershell';
import type { DesktopPlatform } from './types';

export type {
  AxQueryRequest,
  AxRefRequest,
  AxSnapshotRequest,
  CreateDesktopBackendOptions,
  DesktopBackend,
  LinuxSessionType,
} from './backends/types';

/** 归一化平台标识 */
export function toDesktopPlatform(platform: NodeJS.Platform): DesktopPlatform {
  if (platform === 'win32' || platform === 'darwin' || platform === 'linux') {
    return platform;
  }
  return 'other';
}

/** 识别 Linux 会话类型 */
export function detectLinuxSession(env: NodeJS.ProcessEnv = process.env): LinuxSessionType {
  const sessionType = (env.XDG_SESSION_TYPE ?? '').toLowerCase();
  if (sessionType === 'wayland' || (env.WAYLAND_DISPLAY ?? '') !== '') {
    return 'wayland';
  }
  return 'x11';
}

/** 创建桌面只读后端 */
export function createDesktopBackend(
  options: CreateDesktopBackendOptions = {},
): DesktopBackend {
  const platform = options.platform ?? process.platform;
  const commandRunner: CommandRunner =
    options.commandRunner ?? createCommandRunner();
  if (platform === 'win32') {
    return new WindowsDesktopBackend(
      options.runner ?? createWindowsPowerShellRunner(),
      options.refs ?? new AxRefRegistry(),
    );
  }
  if (platform === 'darwin') {
    return new MacDesktopBackend({ runner: commandRunner });
  }
  if (platform === 'linux') {
    const sessionType = options.sessionType ?? detectLinuxSession();
    if (sessionType === 'wayland') {
      return new UnsupportedDesktopBackend({
        platform: 'linux',
        reason: '当前为 Wayland 会话，桌面只读后端未接入 Wayland 协议',
        hint: 'Wayland 限制截屏与窗口枚举：请在 X11 会话中使用，或安装支持屏幕共享门户的桌面环境后等待后端接入；不会伪造截图或窗口。',
        skipped: [
          {
            feature: 'wayland',
            reason: 'Wayland portal/pipewire 原生读取未接入，窗口与截图能力跳过',
          },
        ],
      });
    }
    return new LinuxDesktopBackend({ runner: commandRunner });
  }
  return new UnsupportedDesktopBackend({
    platform: toDesktopPlatform(platform),
    reason: `当前平台 ${platform} 未接入桌面后端`,
    hint: `当前平台 ${platform} 未接入桌面后端；只读探测与输入都不会降级为可用。`,
  });
}
