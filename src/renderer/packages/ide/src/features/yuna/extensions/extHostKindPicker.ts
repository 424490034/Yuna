/**
 * extHostKindPicker — 扩展宿主类型分派（桌面语义）。
 *
 * 官方 `@codingame/monaco-vscode-extensions-service-override` 内置的是**浏览器版**选择器
 * （`LocalBrowserExtensionHostKindPicker` → `BrowserExtensionHostKindPicker.pickRunningLocation`），
 * 其语义只覆盖纯 web 场景：`workspace` / `ui` 的本地扩展判定结果为 `null`（被判为不可运行而静默丢弃），
 * 且对非预期的宿主类型一律兜底成「允许列表的第一项」。
 *
 * 本模块按桌面版的扩展宿主类型选择语义重新分派（语义与官方 `pickRunningLocation` 一致）：
 * - `ui` 且本地安装 → 本地进程宿主（UI 扩展在桌面版同样运行于本地扩展宿主）
 * - `workspace` 且本地安装 → 本地进程宿主
 * - `web`（本地或远端安装）→ Web Worker 宿主（桌面版语义：web 扩展运行于浏览器扩展宿主；
 *   tsserver 语言特性等 browser-only 内置扩展必须在此宿主运行，压入 Node 宿主会被静默丢弃）
 * - `workspace` 且仅远端安装 → 远端宿主
 *
 * 这样「只声明 main 的桌面扩展」不再需要伪造 manifest 的 `browser` 字段即可进入本地进程宿主，
 * 扩展类型判定也不再被伪造入口点污染。
 *
 * 宿主类型数值固定为：1 = 本地进程宿主、2 = 本地浏览器宿主、3 = 远端宿主。
 */

/** 本地进程宿主（Node 侧扩展宿主；本仓库已替换为独立 Node 子进程） */
export const HOST_KIND_LOCAL_PROCESS = 1;

/** 本地浏览器宿主（Web Worker 扩展宿主；web 类扩展与声明式内置扩展的官方运行位置） */
export const HOST_KIND_LOCAL_WEB_WORKER = 2;

/** 远端宿主 */
export const HOST_KIND_REMOTE = 3;

/** 官方清单推导出的扩展类型（与 manifest 的 `extensionKind` / 入口点推导结果一致） */
type ExtensionKindName = 'ui' | 'workspace' | 'web';

/**
 * 强制宿主类型查询（官方 `registerExtension` 显式指定宿主时登记的覆盖值）。
 *
 * Web Worker 宿主路径依赖它把入口点为 `browser` 的扩展固定到浏览器宿主；
 * 未注册该覆盖时返回 `undefined`，此时按清单推导的扩展类型分派。
 */
export type ForcedHostKindLookup = (extensionId: string) => unknown;

/** 持有宿主类型选择器的对象（官方实现中该字段为可写实例字段） */
interface ExtHostKindPickerHolder {
  /** 扩展宿主类型选择器 */
  _extensionHostKindPicker?: unknown;
}

/**
 * 承接选择器的宿主字段。
 *
 * 官方 `AbstractExtensionService` 把同一个选择器放在**两处**：服务自身（注册闸门 `_canAddExtension` 直接读）
 * 与运行位置追踪器（构造时捕获，负责把扩展分配进具体宿主）。两处必须同时替换，否则会出现
 * 「闸门放行、分配阶段按旧选择器判为不可运行（null）→ 扩展既不报错也不生效」。
 */
export interface ExtHostKindPickerHost extends ExtHostKindPickerHolder {
  /** 运行位置追踪器（其内部另持有同一选择器） */
  _runningLocations?: unknown;
}

/** 选择器入参：扩展标识（官方传 `ExtensionIdentifier`，取值走 `value`） */
interface ExtHostKindPickerExtensionId {
  /** 扩展 id 文本 */
  value: string;
}

/** 选择器实例形态（与官方 `IExtensionHostKindPicker` 结构兼容） */
export interface DesktopExtHostKindPicker {
  /** 按扩展类型与安装位置选出宿主类型；无法运行返回 null */
  pickExtensionHostKind(
    extensionId: ExtHostKindPickerExtensionId,
    extensionKinds: ExtensionKindName[],
    isInstalledLocally: boolean,
    isInstalledRemotely: boolean
  ): number | null;
}

/**
 * 创建桌面语义的宿主类型选择器。
 *
 * `getForcedHostKind` 缺省时忽略强制覆盖（保持按类型分派）。
 */
export function createDesktopHostKindPicker(getForcedHostKind?: ForcedHostKindLookup): DesktopExtHostKindPicker {
  return {
    pickExtensionHostKind(extensionId, extensionKinds, isInstalledLocally, isInstalledRemotely) {
      // info 显式指定的宿主类型优先：官方 registerExtension 用它把浏览器扩展钉在 Web Worker 宿主
      const forced = typeof getForcedHostKind === 'function' ? getForcedHostKind(extensionId.value) : undefined;
      if (typeof forced === 'number') {
        return forced;
      }
      let canRunRemotely = false;
      for (const kind of extensionKinds) {
        if (kind === 'ui' && isInstalledLocally) {
          // info 官方桌面语义（preference=None）：ui 本地立即返回本地进程宿主
          return HOST_KIND_LOCAL_PROCESS;
        }
        if (kind === 'ui' && isInstalledRemotely) {
          // info 官方语义：ui 远端仅作候选（远端偏好时才返回远端；此处无远端偏好场景）
          canRunRemotely = true;
        }
        if (kind === 'workspace') {
          if (isInstalledLocally) {
            // info 官方语义（preference=None）：workspace 本地立即返回本地进程宿主，
            // info 后续 web 类型不再参与（桌面版 main 入口优先于 browser 入口）
            return HOST_KIND_LOCAL_PROCESS;
          }
          if (isInstalledRemotely) {
            // info 官方语义：workspace 仅远端安装时立即返回远端宿主
            return HOST_KIND_REMOTE;
          }
        }
        if (kind === 'web' && (isInstalledLocally || isInstalledRemotely)) {
          // info 官方语义（preference=None）：web 扩展立即返回浏览器（Worker）宿主。
          // info tsserver 语言特性等 browser-only 扩展必须在此宿主运行，压入 Node 宿主会被静默丢弃
          return HOST_KIND_LOCAL_WEB_WORKER;
        }
      }
      // info 未能命中任何可运行位置（如 ui 仅远端候选且无 workspace/web）：仅远端候选时回落远端，
      // info 否则按官方语义返回 null（注册闸门据此丢弃该扩展）
      if (canRunRemotely) {
        return HOST_KIND_REMOTE;
      }
      return null;
    },
  };
}

/**
 * 把宿主服务上的选择器替换为桌面语义实现。
 *
 * 必须在扩展注册（`deltaExtensions`）之前调用：官方的注册闸门 `_canAddExtension` 与运行位置分配
 * 都读该选择器，替换后两者一并生效。替换失败返回 false，调用方据此回退兼容路径。
 */
export function installDesktopHostKindPicker(
  host: unknown,
  getForcedHostKind?: ForcedHostKindLookup
): boolean {
  if (!host || typeof host !== 'object') {
    return false;
  }
  const target = host as ExtHostKindPickerHost;
  const tracker = target._runningLocations;
  // info 两处必须一并替换（见 ExtHostKindPickerHost 说明）；追踪器缺失时不做任何替换并返回 false，
  // info 由调用方回退到兼容路径，避免出现「闸门与分配用不同选择器」的半成品状态
  if (!tracker || typeof tracker !== 'object') {
    return false;
  }
  const picker = createDesktopHostKindPicker(getForcedHostKind);
  (tracker as ExtHostKindPickerHolder)._extensionHostKindPicker = picker;
  target._extensionHostKindPicker = picker;
  return true;
}
