// info Wayland 能力构造：合并门户与工具链探测，逐项声明未接入能力
// info 只读能力保持真实状态，输入注入默认拒绝，不虚构截图或窗口

import { buildReadOnlyCapabilities } from '../capabilities';
import type { CommandRunner } from '../commandRunner';
import type {
  DesktopCapabilities,
  DesktopPlatform,
  DesktopSkippedFeature,
} from '../types';
import { probeWaylandCapabilities } from './waylandProbe';

/** Wayland 能力构造选项 */
export interface WaylandCapabilitiesOptions {
  runner: CommandRunner;
  platform: DesktopPlatform;
  env: NodeJS.ProcessEnv;
  displayCountProbe: () => Promise<number>;
}

/** 构造 Wayland 只读能力结果 */
export async function buildWaylandCapabilities(
  options: WaylandCapabilitiesOptions,
): Promise<DesktopCapabilities> {
  const probe = await probeWaylandCapabilities(options.runner, options.env);
  const hints: string[] = [
    'Wayland 会话提供真实门户与工具链探测；窗口枚举与 AX 读取依赖 AT-SPI，本版本未接入。',
    'Wayland 门户 ScreenCast 依赖 PipeWire；本版本仅使用 grim 等真实命令行工具截图。',
  ];
  const skipped: DesktopSkippedFeature[] = [
    { feature: 'window-enumeration', reason: 'Wayland 窗口枚举依赖 AT-SPI，本版本未接入' },
    { feature: 'ax', reason: 'AT-SPI 控件树未接入' },
    { feature: 'input', reason: '输入注入后端仅在 Windows 实现' },
  ];
  if (!probe.gdbusAvailable) {
    hints.push('未找到 gdbus：无法探测 xdg-desktop-portal，请安装 glib2 工具后重试。');
  } else if (!probe.portalAvailable) {
    hints.push('未检测到 ScreenCast/RemoteDesktop 门户：请启用 xdg-desktop-portal 或安装 grim。');
  }
  if (!probe.portalAvailable && !probe.grimAvailable) {
    skipped.push({
      feature: 'wayland-portal',
      reason: '未检测到桌面门户或 grim，截图能力不可用',
    });
  }
  if (probe.portalAvailable && !probe.grimAvailable) {
    hints.push('检测到 ScreenCast 门户，但本版本未接入原生 PipeWire 消费端，截图保持跳过。');
    skipped.push({
      feature: 'wayland-portal-screencast',
      reason: '门户存在但缺少原生 PipeWire 消费端，截图未接入',
    });
  }
  if (probe.grimAvailable) {
    hints.push('截图使用 grim（wlroots）；GNOME/KDE 门户截图等待原生 PipeWire 消费端接入。');
  }
  if (!probe.wlrRandrAvailable) {
    hints.push('显示器枚举需要 wlr-randr：请安装后重试，未安装时不会伪造显示器。');
    skipped.push({
      feature: 'wayland-display-enumeration',
      reason: 'wlr-randr 不可用，显示器几何无法读取',
    });
  }
  if (probe.libeiAvailable) {
    hints.push('检测到 libei/RemoteDesktop 通道，但输入控制器尚未接入 Wayland，输入保持跳过。');
    skipped.push({
      feature: 'wayland-input',
      reason: 'libei/RemoteDesktop 通道存在但输入控制器未接入',
    });
  }
  const displayCount = probe.wlrRandrAvailable
    ? await options.displayCountProbe().catch(() => 0)
    : 0;
  if (displayCount === 0) {
    hints.push('未读取到可用显示器：请确认 Wayland 合成器已连接输出并安装 wlr-randr。');
  }
  return buildReadOnlyCapabilities({
    backend: 'wayland',
    platform: options.platform,
    capturePermission: probe.grimAvailable ? 'granted' : 'unavailable',
    windowPermission: 'unavailable',
    axPermission: 'unsupported',
    displayCount,
    hints,
    skipped,
  });
}
