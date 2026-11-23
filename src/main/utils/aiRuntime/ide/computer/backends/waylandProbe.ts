// info Wayland 能力探测：通过 gdbus 查询 xdg-desktop-portal 与本地 PipeWire/libei/wlroots 工具
// info 只读探测，任何缺失项如实返回不可用，不以空结果或伪造能力掩盖

import type { CommandResult, CommandRunner } from '../commandRunner';

/** 门户总线名 */
const PORTAL_BUS = 'org.freedesktop.portal.Desktop';

/** 门户对象路径 */
const PORTAL_PATH = '/org/freedesktop/portal/desktop';

/** Wayland 探测结果 */
export interface WaylandProbe {
  /** 是否检测到屏幕共享或远程桌面门户 */
  portalAvailable: boolean;
  /** ScreenCast 门户版本，缺失为 null */
  screenCastVersion: number | null;
  /** RemoteDesktop 门户版本，缺失为 null */
  remoteDesktopVersion: number | null;
  /** gdbus 是否可用 */
  gdbusAvailable: boolean;
  /** PipeWire 运行时工具是否可用 */
  pipewireAvailable: boolean;
  /** 是否具备 libei 输入通道 */
  libeiAvailable: boolean;
  /** grim 截图工具是否可用 */
  grimAvailable: boolean;
  /** wlr-randr 显示器枚举工具是否可用 */
  wlrRandrAvailable: boolean;
}

/** 门户版本探测结果 */
interface PortalVersion {
  version: number | null;
  gdbusAvailable: boolean;
}

/** 判断命令是否存在 */
async function hasCommand(runner: CommandRunner, name: string): Promise<boolean> {
  const result = await runner.run('which', [name]);
  return result.exitCode === 0 && !result.spawnError;
}

/** 从 gdbus 输出解析 uint32 版本号 */
export function parsePortalVersion(stdout: string): number | null {
  const matched = /uint32\s+(\d+)/.exec(stdout);
  return matched ? Number(matched[1]) : null;
}

/** 查询门户接口版本 */
async function queryPortalVersion(
  runner: CommandRunner,
  interfaceName: string,
): Promise<PortalVersion> {
  const result: CommandResult = await runner.run('gdbus', [
    'call',
    '--session',
    '--dest',
    PORTAL_BUS,
    '--object-path',
    PORTAL_PATH,
    '--method',
    'org.freedesktop.DBus.Properties.Get',
    interfaceName,
    'version',
  ]);
  if (result.spawnError === 'ENOENT') {
    return { version: null, gdbusAvailable: false };
  }
  if (result.exitCode !== 0 || result.spawnError) {
    return { version: null, gdbusAvailable: true };
  }
  return { version: parsePortalVersion(result.stdout), gdbusAvailable: true };
}

/** 探测 Wayland 门户与工具链 */
export async function probeWaylandCapabilities(
  runner: CommandRunner,
  env: NodeJS.ProcessEnv = process.env,
): Promise<WaylandProbe> {
  const [screenCast, remoteDesktop, pipewireAvailable, grimAvailable, wlrRandrAvailable] =
    await Promise.all([
      queryPortalVersion(runner, 'org.freedesktop.portal.ScreenCast'),
      queryPortalVersion(runner, 'org.freedesktop.portal.RemoteDesktop'),
      hasCommand(runner, 'pw-cli'),
      hasCommand(runner, 'grim'),
      hasCommand(runner, 'wlr-randr'),
    ]);
  const libeiSocket = (env.LIBEI_SOCKET ?? '').trim() !== '';
  return {
    portalAvailable: screenCast.version !== null || remoteDesktop.version !== null,
    screenCastVersion: screenCast.version,
    remoteDesktopVersion: remoteDesktop.version,
    gdbusAvailable: screenCast.gdbusAvailable || remoteDesktop.gdbusAvailable,
    pipewireAvailable,
    libeiAvailable: libeiSocket || remoteDesktop.version !== null,
    grimAvailable,
    wlrRandrAvailable,
  };
}
