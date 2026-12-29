// info IDE 异步独立窗口统一工厂
// info 所有 async 独立窗口（agent/editor 布局窗口、独立浏览器窗口、独立终端窗口）均经此创建
// info 窗口身份通过 URL query 参数 yunaWinId 传递给渲染层，nodeServer 调用凭此定位窗口
// info 每 host 维度复用：同 host 同 kind(+surface) 已有存活窗口时聚焦，否则新建

import {
  BrowserWindow,
  dialog,
  screen,
  shell,
  systemPreferences,
  type Rectangle,
  type WebContents,
} from 'electron';
import log from 'electron-log';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { PreloadPath } from '../../../main';
import { trackSharedTextureWindow } from '../../sharedTexture/windows';
import { appPath, isDevelopment } from '../../../config/config';
import { attachMediaPermissionPolicy } from '../../mediaPermissionPolicy';
import { IpcMainKey } from '../../../consts';
import { resolveBroadcastThrottle } from '../../windowBroadcast/throttlePolicies';
import {
  windowBroadcastCenter,
  type BroadcastTarget,
} from '../../windowBroadcast/windowBroadcastCenter';
import { pickYunaUiAppearance } from './yunaUiAppearanceBroadcast';
import { isGoogleLoginUrl } from './googleLoginHosts';
import {
  markPlatformWindow,
  registerWindowRoot,
  readIdeRootForWindow,
  readInheritedWorkspaceSeed,
  readWindowRootEntry,
  unmarkPlatformWindow,
  unregisterWindowRoot,
} from '../../nodeServer/server/ideAsync/workspaceWindowRoots';
import { WORKSPACE_FILE_EXT } from '../../nodeServer/server/ideAsync/workspaceFileCore';
import { ensureYunaAiWorkspaces } from '../../nodeServer/server/ideAsync/yunaFeatureWorkspaces';
import {
  folderIdentityOf,
  isUntitledConfigPath,
  readWorkspaceSnapshotV2,
  resolveStartupConfigPath,
  settleStartupUntitledSeedSync,
  workspaceFileIdentityOf,
  writeWorkspaceSnapshotV2,
} from '../../nodeServer/server/ideAsync/workspaceSnapshot';
import { claimBootAnimPlayback, BOOT_ANIM_URL_PARAM } from './bootAnimGate';
import { resolveIdePackagePageUrl, waitForIdePageOrigin } from './idePageUrl';
import { recordLastLayoutMode } from './lastLayoutPreference';
import { buildYunaWindowUrl } from './yunaWindowUrl';
import {
  buildTerminalWindowExtraParams,
  resolveTerminalFocusPushRoot,
} from './yunaTerminalWindowSeed';
import { guardWorkspaceRoot } from '../../nodeServer/server/ideAsync/workspaceRootGuard';

/** async 独立窗口 surface 类型（URL 参数取值） */
export type YunaWindowSurface = 'agent' | 'editor' | 'browser' | 'osa';

/** async 独立窗口种类（edgeBrowser / osa：自身为页面宿主；osa 沿用历史 kind 名） */
export type YunaWindowKind =
  | 'host'
  | 'layout'
  | 'browser'
  | 'terminal'
  | 'edgeBrowser'
  | 'harness'
  | 'localLlm';

/** async 窗口注册表条目 */
interface YunaWindowEntry {
  /** 窗口实例 */
  win: BrowserWindow;
  /** 窗口唯一 id（与 URL query yunaWinId 一致） */
  yunaWinId: string;
  /** 窗口种类 */
  kind: YunaWindowKind;
  /** 布局 surface（仅 layout/browser 窗口有值） */
  surface: YunaWindowSurface | null;
  /** 宿主窗口 yunaWinId（host 窗口为自身 id） */
  hostYunaWinId: string;
}

/** async 窗口最小尺寸 */
const YUNA_WIN_MIN_WIDTH = 900;
const YUNA_WIN_MIN_HEIGHT = 600;

/** 窗口注册表（yunaWinId → 条目） */
const entriesByYunaId = new Map<string, YunaWindowEntry>();

/** 每 host 子窗口索引（hostYunaWinId → 子窗口 key → yunaWinId） */
const childIdsByHost = new Map<string, Map<string, string>>();

/** Harness 工作台窗口 id 集合（全局单例复用；OSA 窗口沿用该窗池与历史命名） */
const harnessWinIds = new Set<string>();

/** 本地 LLM 管理窗口 id 集合（全局单例复用） */
const localLlmWinIds = new Set<string>();

/** 平台窗口 → yunaWinId 映射（幂等登记；同时用于 IDE 退出时排除平台窗口） */
const platformWindowIds = new WeakMap<BrowserWindow, string>();

/** 判定 webContents 是否属于已登记的本应用窗口 */
const isAppWebContents = (webContents: WebContents): boolean => {
  const owner = BrowserWindow.fromWebContents(webContents);
  if (!owner || owner.isDestroyed()) {
    return false;
  }
  for (const entry of entriesByYunaId.values()) {
    if (entry.win === owner) {
      return true;
    }
  }
  return false;
};

/** 为本应用窗口会话安装应用权限策略（同一会话幂等，仅放行本应用页面的媒体/剪贴板请求） */
const ensureMediaPermissionPolicy = (win: BrowserWindow): void => {
  // info 会话缺失（测试桩窗口等）时跳过，不影响窗口其余初始化
  const targetSession = win.webContents?.session;
  if (!targetSession) {
    return;
  }
  attachMediaPermissionPolicy(targetSession, {
    platform: process.platform,
    isAppWebContents,
    requestMicrophoneAccess: () => systemPreferences.askForMediaAccess('microphone'),
    logDebug: (message) => log.debug(message),
  });
};

/** 子窗口复用 key：layout 按 surface 区分，其余按 kind 区分 */
const resolveChildKey = (
  kind: YunaWindowKind,
  surface: YunaWindowSurface | null,
): string => (kind === 'layout' ? `layout:${surface ?? ''}` : kind);

/** ide 页面基地址（统一走 HTTP：dev 由 Vite 提供，打包态由 nodeServer 静态托管） */
const createIdeBaseUrl = (page: 'ide' | 'osa' = 'ide'): string =>
  resolveIdePackagePageUrl(page);

/** 窗口标题按种类与 surface 区分 */
const resolveWindowTitle = (
  kind: YunaWindowKind,
  surface: YunaWindowSurface | null,
): string => {
  if (kind === 'browser') return 'Yuna 浏览器';
  if (kind === 'terminal') return 'Yuna 终端';
  if (kind === 'localLlm') return '本地 LLM';
  if (surface === 'osa') return 'Super Agent';
  if (surface === 'editor') return 'Yuna Editor';
  return 'Yuna Agent';
};

/**
 * 构建 async 窗口加载地址：query 承载 surface/标志/窗口身份/打开参数，hash 固定路由到 /async
 * 构造逻辑抽至 yunaWindowUrl（纯函数），此处仅注入环境相关的基础地址与动画参数名
 */
const createYunaWindowUrl = (opts: {
  yunaWinId: string;
  surface?: YunaWindowSurface;
  blank?: boolean;
  /** 开机动画放行标记：本次应用运行仅首个 IDE 窗口为 1 */
  bootAnim?: '1' | '0';
  extraParams?: Record<string, string>;
  /** 页面入口（ide / osa），缺省 ide */
  page?: 'ide' | 'osa';
  /** 页面 hash 路由，缺省为布局路由 /yuna */
  route?: string;
}): string =>
  buildYunaWindowUrl(createIdeBaseUrl(opts.page ?? 'ide'), {
    ...opts,
    bootAnimParam: BOOT_ANIM_URL_PARAM,
    ...(opts.route ? { route: opts.route } : {}),
  });

/** 在主显示器工作区内居中计算窗口尺寸与位置 */
const resolveCenteredBounds = (): Rectangle => {
  const { workArea } = screen.getPrimaryDisplay();
  const width = Math.min(1600, workArea.width);
  const height = Math.min(1000, workArea.height);
  return {
    width,
    height,
    x: workArea.x + Math.floor((workArea.width - width) / 2),
    y: workArea.y + Math.floor((workArea.height - height) / 2),
  };
};

/**
 * 挂载未保存修改关闭确认：渲染层 beforeunload 拦截（存在未保存编辑内容）时弹确认框
 * 确认 → 解除拦截并强制关闭；取消 → 维持现状（数据不丢）。
 * untitled 工作区拦截（window.__YUNA_UNTITLED_GUARD__）不弹此框：
 * 保存/丢弃决策由渲染层保存询问弹窗处理（Save/Don't Save/Cancel 三选语义）。
 */
export const attachPreventUnloadConfirm = (win: BrowserWindow): void => {
  win.webContents.on('will-prevent-unload', (event) => {
    // info 先查渲染层 untitled 守卫标记：命中则由渲染层弹窗决策（保存选路径/丢弃/取消）
    void win.webContents
      .executeJavaScript('window.__YUNA_UNTITLED_GUARD__ === true', true)
      .then((untitledGuard) => {
        if (untitledGuard === true) {
          return;
        }
        const options: Electron.MessageBoxOptions = {
          type: 'warning',
          buttons: ['放弃更改并关闭', '取消'],
          defaultId: 1,
          cancelId: 1,
          title: '未保存的修改',
          message: '编辑器存在未保存的修改，关闭后将丢失。确定要关闭吗？',
        };
        return dialog.showMessageBox(win, options).then(({ response }) => {
          if (response === 0) {
            // info 用户确认放弃：解除 beforeunload 拦截并重新执行关闭
            event.preventDefault();
            win.destroy();
          }
        });
      })
      .catch(() => undefined);
  });
};

/** 判断注册表条目窗口是否存活 */
const isEntryAlive = (entry: YunaWindowEntry | undefined): boolean =>
  !!entry && !entry.win.isDestroyed();

/** 按 host + 子窗口 key 查找存活子窗口条目 */
const findChildEntry = (
  hostYunaWinId: string,
  childKey: string,
): YunaWindowEntry | undefined => {
  const childId = childIdsByHost.get(hostYunaWinId)?.get(childKey);
  if (!childId) {
    return undefined;
  }
  const entry = entriesByYunaId.get(childId);
  return isEntryAlive(entry) ? entry : undefined;
};

/** 登记子窗口到 host 索引 */
const bindChildToHost = (
  hostYunaWinId: string,
  childKey: string,
  yunaWinId: string,
): void => {
  let children = childIdsByHost.get(hostYunaWinId);
  if (!children) {
    children = new Map<string, string>();
    childIdsByHost.set(hostYunaWinId, children);
  }
  children.set(childKey, yunaWinId);
};

/** 收集全部存活窗口 id（agent 会话孤儿回收的归属判定数据源） */
const collectAliveYunaWinIds = (): Set<string> => {
  const ids = new Set<string>();
  for (const entry of entriesByYunaId.values()) {
    if (!entry.win.isDestroyed()) {
      ids.add(entry.yunaWinId);
    }
  }
  return ids;
};

/** 窗口销毁后回收孤儿终端会话（窗口会话无订阅即回收；agent 会话按归属窗口存活判定） */
const reapOrphanTerminalSessions = (): void => {
  // info 延迟加载会话服务：规避 routerWin 与 aiRuntime/terminal 间的静态循环依赖
  void import('../../aiRuntime/ide/terminal/terminalSessionService')
    .then((m) => m.reapIdleTerminalSessions(collectAliveYunaWinIds()))
    .catch(() => undefined);
};

/** 窗口关闭时清理注册表与 host 索引 */
const cleanupEntry = (entry: YunaWindowEntry): void => {
  entriesByYunaId.delete(entry.yunaWinId);
  harnessWinIds.delete(entry.yunaWinId);
  localLlmWinIds.delete(entry.yunaWinId);
  // info 注销该窗口的全部主题订阅，避免窗口关闭后订阅表残留
  windowBroadcastCenter.removeWindow('yuna', entry.yunaWinId);
  // info 窗口销毁即释放其持有的进程级暂停，避免暂停门永久泄漏
  releaseWindowPause(entry.yunaWinId);
  // info 注销窗口工作区根与 watcher 业主身份：窗口销毁后其挂载语义随之失效
  // info （注册表按无根窗口处理；该根无其他业主时关闭文件监听）
  unregisterWindowRoot(entry.yunaWinId);
  releaseWindowWatchers(entry.yunaWinId);
  const childKey = resolveChildKey(entry.kind, entry.surface);
  const children = childIdsByHost.get(entry.hostYunaWinId);
  if (children?.get(childKey) === entry.yunaWinId) {
    children.delete(childKey);
    if (children.size === 0) {
      childIdsByHost.delete(entry.hostYunaWinId);
    }
  }
  reapOrphanTerminalSessions();
};

/**
 * 释放窗口持有的暂停门（窗口关闭时调用）：
 * 动态 import 规避窗口工厂与 RPC 模块的静态循环依赖。
 */
const releaseWindowPause = (yunaWinId: string): void => {
  void import('../../nodeServer/server/ideAsync/chatPauseRpc')
    .then((m) => m.releasePauseForHolder(yunaWinId))
    .catch(() => undefined);
};

/**
 * 释放窗口的工作区文件监听业主身份（窗口关闭时调用）：
 * 动态 import 规避 yunaAppWindow ↔ workspaceFsWatcher 的静态循环依赖。
 */
const releaseWindowWatchers = (yunaWinId: string): void => {
  void import('../../nodeServer/server/ideAsync/workspaceFsWatcher')
    .then((m) => m.releaseWorkspaceWatchers(yunaWinId))
    .catch(() => undefined);
};

/**
 * 宿主窗口关闭持久化：把本窗口工作区写回全局快照的「上次工作区」，
 * 作为下次启动新宿主窗口的恢复种子（运行期读取一律按窗口条目，不参与隔离判定）。
 */
const persistHostWorkspaceSeed = (yunaWinId: string): void => {
  const entry = readWindowRootEntry(yunaWinId);
  if (!entry?.root) {
    return;
  }
  const snapshot = readWorkspaceSnapshotV2();
  snapshot.root = entry.root;
  snapshot.identity = entry.configPath
    ? workspaceFileIdentityOf(entry.configPath)
    : folderIdentityOf(entry.root);
  snapshot.untitledConfigPath =
    entry.configPath && isUntitledConfigPath(entry.configPath) ? entry.configPath : null;
  // info 载体文件路径（含已保存工作区文件）单独记录：untitledConfigPath 只表未保存态，
  // info 已保存文件此前无字段承载，重启后身份回落 folder:主根导致该工作区下会话列表查不到
  snapshot.lastConfigPath = entry.configPath ?? null;
  writeWorkspaceSnapshotV2(snapshot);
};

/**
 * 读取可恢复的启动工作区种子
 * info 旧版本可能把软件安装目录/数据目录选为工作区并写入快照；恢复前复核并清掉非法根，
 * info 防止重启后再次把安装目录当作工作区交给沙箱
 * @returns 可安全恢复的工作区根与载体文件路径
 */
const readSafeStartupWorkspaceSeed = (): { root: string | null; configPath: string | null } => {
  const snapshot = readWorkspaceSnapshotV2();
  const configPath = resolveStartupConfigPath(snapshot);
  if (!snapshot.root) {
    return { root: null, configPath };
  }
  if (guardWorkspaceRoot(snapshot.root).ok) {
    return { root: snapshot.root, configPath };
  }
  writeWorkspaceSnapshotV2({
    ...snapshot,
    root: null,
    identity: null,
    untitledConfigPath: null,
    lastConfigPath: null,
    recents: snapshot.recents.filter((item) => guardWorkspaceRoot(item).ok),
  });
  return { root: null, configPath: null };
};

/** 注册宿主 ide 窗口（宿主自身身份，供 nodeServer 按窗口定位） */
export const registerYunaHostWindow = (win: BrowserWindow): string => {
  const yunaWinId = randomUUID();
  entriesByYunaId.set(yunaWinId, {
    win,
    yunaWinId,
    kind: 'host',
    surface: null,
    hostYunaWinId: yunaWinId,
  });
  // info 宿主窗口放行本应用页面的麦克风/摄像头与屏幕捕获权限（会话级幂等安装）
  ensureMediaPermissionPolicy(win);
  // info 宿主窗口同样登记窗口根（种子=全局「上次工作区」，含 untitled 载体以保身份一致）：
  // info 工作区 RPC 一律按窗口解析，运行期不再回落全局快照，
  // info 避免其他窗口切换工作区带动本窗口编辑器页面的提交画布
  // info 结算启动恢复种子：扫描 untitled 目录回挂最新可解析载体并清理孤儿（防种子失效丢身份）
  settleStartupUntitledSeedSync();
  const hostSeed = readSafeStartupWorkspaceSeed();
  registerWindowRoot(yunaWinId, hostSeed.root, hostSeed.configPath);
  win.once('closed', () => {
    // info 关闭即释放本窗口持有的暂停门
    releaseWindowPause(yunaWinId);
    // info 关闭时把本窗口工作区写回全局「上次工作区」，作为下次启动的恢复种子
    persistHostWorkspaceSeed(yunaWinId);
    unregisterWindowRoot(yunaWinId);
    releaseWindowWatchers(yunaWinId);
    entriesByYunaId.delete(yunaWinId);
    childIdsByHost.delete(yunaWinId);
    // info 注销该宿主窗口的全部主题订阅
    windowBroadcastCenter.removeWindow('yuna', yunaWinId);
    reapOrphanTerminalSessions();
  });
  return yunaWinId;
};

/** 平台窗口登记结果：窗口身份与带 yunaWinId 的加载地址 */
export type YunaPlatformWindowBinding = {
  /** 窗口唯一 id（写入 URL query yunaWinId） */
  yunaWinId: string;
  /** 追加 yunaWinId 后的加载地址 */
  url: string;
};

/**
 * 登记平台窗口（主窗口 / 终端集成窗口）为 yuna 窗口：
 * nodeServer 的 ide-chat 事件按 yunaWinId 定向投递，平台窗口需进入同一注册表才能接收；
 * 这类窗口不参与 IDE「退出」关闭，也不登记窗口工作区根（沿用 kind=terminal 的空根语义）。
 * 同一 BrowserWindow 重复调用复用同一 id，避免重复注册与重复事件监听。
 */
export const registerYunaPlatformWindow = (
  win: BrowserWindow,
  kind: Extract<YunaWindowKind, 'host' | 'terminal'>,
  baseUrl: string,
): YunaPlatformWindowBinding => {
  // info 幂等：同一窗口已登记时直接复用身份与地址
  const existing = platformWindowIds.get(win);
  if (existing) {
    return { yunaWinId: existing, url: withYunaWinIdParam(baseUrl, existing) };
  }
  const yunaWinId = randomUUID();
  entriesByYunaId.set(yunaWinId, {
    win,
    yunaWinId,
    kind,
    surface: null,
    hostYunaWinId: yunaWinId,
  });
  platformWindowIds.set(win, yunaWinId);
  // info 平台窗口（主窗口/终端集成窗口）放行本应用页面的麦克风/摄像头与屏幕捕获权限
  ensureMediaPermissionPolicy(win);
  // info 标记为平台窗口：仅参与身份解析与事件投递，不作为工作区业主参与打开/聚焦判定
  markPlatformWindow(yunaWinId);
  // info 以全局「上次工作区」为种子登记窗口根：threads:/workspace: RPC 按窗口解析，
  // info 平台窗口共享 IDE 当前工作区的会话列表；关闭时不回写全局种子（避免终端窗口反向覆盖）
  const seed = readSafeStartupWorkspaceSeed();
  registerWindowRoot(yunaWinId, seed.root, seed.configPath);
  win.once('closed', () => {
    platformWindowIds.delete(win);
    unmarkPlatformWindow(yunaWinId);
    unregisterWindowRoot(yunaWinId);
    entriesByYunaId.delete(yunaWinId);
    childIdsByHost.delete(yunaWinId);
    // info 注销该平台窗口的全部主题订阅
    windowBroadcastCenter.removeWindow('yuna', yunaWinId);
  });
  return { yunaWinId, url: withYunaWinIdParam(baseUrl, yunaWinId) };
};

/**
 * 登记 Edge 独立浏览器窗口为 yuna 窗口
 * 与平台窗口的差异：宿主归属跟随调用方窗口（hostYunaWinId），使 AI 侧栏能反查到"谁打开了它"；
 * 同时进入 childIdsByHost 索引，可按 (调用方, 'edgeBrowser') 定位该窗口
 * @param win Edge 浏览器窗口
 * @param hostYunaWinId 调用方窗口 id（缺失/未知时退化为自身）
 * @param baseUrl 页面基础地址
 */
export const registerYunaEdgeBrowserWindow = (
  win: BrowserWindow,
  hostYunaWinId: string | undefined,
  baseUrl: string,
): YunaPlatformWindowBinding => {
  // info 幂等：同一窗口已登记时复用身份与地址
  const existing = platformWindowIds.get(win);
  if (existing) {
    return { yunaWinId: existing, url: withYunaWinIdParam(baseUrl, existing) };
  }
  const yunaWinId = randomUUID();
  // info 宿主归属：调用方窗口存活时挂在它名下，否则自成一档避免悬空引用
  const hostEntry =
    hostYunaWinId && entriesByYunaId.has(hostYunaWinId)
      ? entriesByYunaId.get(hostYunaWinId)
      : undefined;
  const resolvedHost =
    hostEntry && !hostEntry.win.isDestroyed() ? hostEntry.yunaWinId : yunaWinId;
  entriesByYunaId.set(yunaWinId, {
    win,
    yunaWinId,
    kind: 'edgeBrowser',
    surface: null,
    hostYunaWinId: resolvedHost,
  });
  platformWindowIds.set(win, yunaWinId);
  if (resolvedHost !== yunaWinId) {
    bindChildToHost(resolvedHost, 'edgeBrowser', yunaWinId);
  }
  ensureMediaPermissionPolicy(win);
  win.once('closed', () => {
    platformWindowIds.delete(win);
    entriesByYunaId.delete(yunaWinId);
    childIdsByHost.delete(yunaWinId);
    // info 注销该 Edge 窗口的全部主题订阅
    windowBroadcastCenter.removeWindow('yuna', yunaWinId);
    if (resolvedHost !== yunaWinId) {
      childIdsByHost.get(resolvedHost)?.delete('edgeBrowser');
    }
  });
  return { yunaWinId, url: withYunaWinIdParam(baseUrl, yunaWinId) };
};

/** 在加载地址上追加 yunaWinId（保留既有 query，例如终端窗口的 hashRouter） */
const withYunaWinIdParam = (baseUrl: string, yunaWinId: string): string => {
  const url = new URL(baseUrl);
  url.searchParams.set('yunaWinId', yunaWinId);
  // info 注入 AI 抽屉固定工作区映射（渲染层同步读取，避免首帧用错工作区）
  url.searchParams.set(
    'yunaAiWorkspaces',
    JSON.stringify(ensureYunaAiWorkspaces()),
  );
  return url.toString();
};

/** 创建 async 独立窗口（统一窗口工厂） */
const createYunaWindow = (opts: {
  kind: YunaWindowKind;
  surface: YunaWindowSurface | null;
  hostYunaWinId: string;
  blank?: boolean;
  extraParams?: Record<string, string>;
  /** 页面入口（ide / osa），缺省 ide */
  page?: 'ide' | 'osa';
  /** 页面 hash 路由，缺省为布局路由 /yuna */
  route?: string;
}): YunaWindowEntry => {
  const yunaWinId = randomUUID();
  // info 种子复核：非法 projectPath 不登记为工作区根，也不随 URL 传入渲染层；
  // info 正常选择流程已提前拒绝，此处兜住窗口工厂的直接调用方
  const safeExtraParams = opts.extraParams ? { ...opts.extraParams } : undefined;
  const rawSeedProjectPath = safeExtraParams?.projectPath?.trim();
  if (
    rawSeedProjectPath &&
    !rawSeedProjectPath.toLowerCase().endsWith(WORKSPACE_FILE_EXT) &&
    !guardWorkspaceRoot(rawSeedProjectPath).ok
  ) {
    delete safeExtraParams?.projectPath;
    delete safeExtraParams?.filePath;
  }
  const yunaWindowIconPath = path.join(
    appPath,
    isDevelopment
      ? opts.surface === 'osa' || opts.page === 'osa'
        ? './assets/superagent.png'
        : './assets/ide.png'
      : opts.surface === 'osa' || opts.page === 'osa'
        ? '../assets/superagent.png'
        : '../assets/ide.png',
  );
  const win = new BrowserWindow({
    title: resolveWindowTitle(opts.kind, opts.surface),
    icon: yunaWindowIconPath,
    show: false,
    ...resolveCenteredBounds(),
    minWidth: YUNA_WIN_MIN_WIDTH,
    minHeight: YUNA_WIN_MIN_HEIGHT,
    frame: false,
    resizable: true,
    movable: true,
    backgroundColor: '#1e1f22',
    webPreferences: {
      webSecurity: true,
      devTools: true,
      nodeIntegration: false,
      nodeIntegrationInWorker: false,
      contextIsolation: true,
      sandbox: false,
      webviewTag: true,
      // info 禁用后台节流：独立终端窗被遮挡时 renderer 会被冻结（CDP 无响应、beforeunload
      // confirm 被抑制导致关闭挂死、且冻结窗会阻塞 openOrFocus 新建窗口），终端场景不可接受
      backgroundThrottling: false,
      preload: PreloadPath,
    },
  });

  const entry: YunaWindowEntry = {
    win,
    yunaWinId,
    kind: opts.kind,
    surface: opts.surface,
    hostYunaWinId: opts.hostYunaWinId,
  };
  entriesByYunaId.set(yunaWinId, entry);
  trackSharedTextureWindow(win);
  // info async 独立窗口放行本应用页面的麦克风/摄像头与屏幕捕获权限
  ensureMediaPermissionPolicy(win);
  win.once('closed', () => cleanupEntry(entry));
  // info 独立布局窗口聚焦时记录“上次布局”，供系统默认启动窗口恢复
  if (opts.kind === 'layout') {
    win.on('focus', () => recordLastLayoutMode(opts.surface));
  }
  // info 布局窗口（agent/editor）一律登记窗口根：工作区/会话/git RPC 按窗口自身条目解析，不回落全局快照，
  // info 否则本窗口的提交画布/会话列表会跟随其他窗口切换全局工作区而漂移（画布串味根因）
  if (opts.kind === 'layout') {
    const seedProjectPath = safeExtraParams?.projectPath?.trim();
    if (seedProjectPath && seedProjectPath.toLowerCase().endsWith(WORKSPACE_FILE_EXT)) {
      // info 组合工作区文件种子：主项目根需渲染层解析文件内容后经 workspace:openPath 回填，
      // info 创建即注册空根，避免把文件路径当目录根（会误判同路径聚焦与项目归属）
      registerWindowRoot(yunaWinId, null);
    } else if (seedProjectPath) {
      // info 携带目录 projectPath：创建即注册真根，打开目标决策立即感知持有关系，
      // info 渲染层完成 workspace:openPath 前（生产冷启动数秒）重复点击命中聚焦而非重复建窗
      registerWindowRoot(yunaWinId, path.resolve(seedProjectPath));
    } else if (opts.surface === 'editor') {
      // info editor 布局窗口：无种子保持空态（欢迎页，不继承任何窗口的工作区，由本窗口自行挂载）
      registerWindowRoot(yunaWinId, null);
    } else {
      // info 其余布局窗口（agent 等）：以全局「上次工作区」为种子（含 untitled 与已保存载体），保持既有初始显示
      // info 结算幂等：宿主窗口通常已结算，此处兜底先于种子读取（不经宿主直接开 agent 布局窗口的场景）
      settleStartupUntitledSeedSync();
      const seed = readSafeStartupWorkspaceSeed();
      registerWindowRoot(yunaWinId, seed.root, seed.configPath);
    }
  }
  // info 与主窗口 setWindowOpenHandler 处理方法保持一致（main.ts openExternal 相同）：
  // 拦截本窗口 embedder 层新窗口请求：Google 登录 URL 强拦截外开；
  // 其余转发渲染层 browserNewWindow（webview guest 弹窗另由 web-contents-created
  // 钩子的相同 handler 转发，见 webview/index.ts）
  win.webContents.setWindowOpenHandler(({ url, disposition }) => {
    if (isGoogleLoginUrl(url)) {
      void shell.openExternal(url);
      win.webContents.send('yuna-shell:googleLoginExternal', { url, error: null });
      return { action: 'deny' };
    }
    win.webContents.send('yuna-shell:browserNewWindow', { url, disposition });
    return { action: 'deny' };
  });
  // info 挂载未保存修改关闭确认（渲染层 beforeunload 拦截时弹窗兜底）
  attachPreventUnloadConfirm(win);

  // info 打包态页面由 nodeServer 提供：先等服务就绪再加载，避免首次加载落到错误页
  void (async () => {
    await waitForIdePageOrigin();
    if (win.isDestroyed()) {
      return;
    }
    await win.loadURL(
      createYunaWindowUrl({
        yunaWinId,
        surface: opts.surface ?? undefined,
        blank: opts.blank,
        // info 开机动画闸门：与宿主窗口共用同一放行资格，先创建的窗口才播
        bootAnim: claimBootAnimPlayback() ? '1' : '0',
        extraParams: safeExtraParams,
        page: opts.page,
        route: opts.route,
      }),
    );
  })().catch(() => undefined);
  // info ready-to-show 兜底：生产环境 GPU/驱动差异下首帧事件可能显著延迟或丢失，
  // show:false 窗口创建后不可见却已占据注册表（复用聚焦会命中不可见窗），3s 强制兜底显示
  let windowShown = false;
  const showWindowOnce = (): void => {
    if (windowShown || win.isDestroyed()) {
      return;
    }
    windowShown = true;
    win.show();
    win.focus();
  };
  win.once('ready-to-show', showWindowOnce);
  // info did-finish-load 补充触发：加载完成但 GPU 首帧渲染被卡住时 ready-to-show 不触发，
  // 以加载完成作为显示信号比 3s 兜底更快；windowShown 幂等防重复
  win.webContents.once('did-finish-load', showWindowOnce);
  setTimeout(showWindowOnce, 3000);
  // info 布局变更推送（渲染层 subscribeLayout 消费；resize/move 高频防抖 150ms）
  let layoutNotifyTimer: NodeJS.Timeout | null = null;
  const notifyLayout = (): void => {
    if (layoutNotifyTimer) {
      return;
    }
    layoutNotifyTimer = setTimeout(() => {
      layoutNotifyTimer = null;
      if (!win.isDestroyed()) {
        win.webContents.send(YUNA_SHELL_LAYOUT_CHANNEL);
      }
    }, 150);
  };
  win.on('resize', notifyLayout);
  win.on('move', notifyLayout);
  return entry;
};

/** 已存活窗口置前聚焦（最小化先还原） */
const focusEntry = (entry: YunaWindowEntry): void => {
  if (entry.win.isMinimized()) {
    entry.win.restore();
  }
  entry.win.show();
  entry.win.focus();
};

/**
 * 打开或聚焦指定子窗口 key 的独立窗口：已有存活窗口则聚焦，否则新建并登记
 */
const openOrFocusWindow = (opts: {
  kind: YunaWindowKind;
  surface: YunaWindowSurface | null;
  hostYunaWinId: string;
  blank?: boolean;
  extraParams?: Record<string, string>;
}): 'focused' | 'created' => {
  const childKey = resolveChildKey(opts.kind, opts.surface);
  const existing = findChildEntry(opts.hostYunaWinId, childKey);
  if (existing) {
    focusEntry(existing);
    return 'focused';
  }
  const created = createYunaWindow({
    kind: opts.kind,
    surface: opts.surface,
    hostYunaWinId: opts.hostYunaWinId,
    blank: opts.blank,
    extraParams: opts.extraParams,
  });
  bindChildToHost(opts.hostYunaWinId, childKey, created.yunaWinId);
  return 'created';
};

/** editor 布局窗口初始挂载种子（URL extraParams 透传，渲染层首启消费） */
export type AsyncEditorWindowSeed = {
  /** 初始挂载的工作区根或 .yuna-workspace 文件绝对路径 */
  projectPath?: string;
  /** 初始打开的文件绝对路径（相对 projectPath 或独立绝对路径均可，渲染层换算） */
  filePath?: string;
};

/** 种子参数转 URL extraParams（空种子返回 undefined 不携带） */
const seedParams = (seed?: AsyncEditorWindowSeed): Record<string, string> | undefined => {
  if (!seed?.projectPath && !seed?.filePath) {
    return undefined;
  }
  const params: Record<string, string> = {};
  if (seed.projectPath) {
    params.projectPath = seed.projectPath;
  }
  if (seed.filePath) {
    params.filePath = seed.filePath;
  }
  return params;
};

/** 新建空白 agent 布局窗口（对应 app:newWindow） */
export const newAsyncAgentWindow = (hostYunaWinId: string): 'focused' | 'created' =>
  openOrFocusWindow({ kind: 'layout', surface: 'agent', hostYunaWinId, blank: true });

/** 新建 editor 布局窗口（复用语义：同 host 已有 editor 窗口则聚焦；种子仅新建时生效） */
export const newAsyncEditorWindow = (
  hostYunaWinId: string,
  seed?: AsyncEditorWindowSeed,
): 'focused' | 'created' =>
  openOrFocusWindow({
    kind: 'layout',
    surface: 'editor',
    hostYunaWinId,
    blank: true,
    extraParams: seedParams(seed),
  });

/** 始终新建 editor 布局窗口（workspace:openFileTarget 的 new 语义；不复用已有窗口避免丢种子） */
export const createAsyncEditorWindow = (
  hostYunaWinId: string,
  seed?: AsyncEditorWindowSeed,
): 'created' => {
  const created = createYunaWindow({
    kind: 'layout',
    surface: 'editor',
    hostYunaWinId,
    blank: true,
    extraParams: seedParams(seed),
  });
  bindChildToHost(hostYunaWinId, resolveChildKey('layout', 'editor'), created.yunaWinId);
  return 'created';
};

/** 解析布局窗口继承参数：agent/editor 都继承调用方当前工作区（组合工作区文件优先） */
export const resolveInheritedLayoutWindowParams = (
  callerYunaWinId?: string,
): Record<string, string> | undefined =>
  seedParams(readInheritedWorkspaceSeed(callerYunaWinId) ?? undefined);

/**
 * 打开或聚焦布局 surface 窗口（对应 app:openOrFocusWindowSurface）
 * @param surface 目标布局（agent/editor）
 * @param hostYunaWinId 宿主窗口 id
 * @param callerYunaWinId 调用方窗口 id：exclude-self 判定；agent/editor 均以其当前工作区为继承种子
 */
export const openOrFocusAsyncSurfaceWindow = (
  surface: YunaWindowSurface,
  hostYunaWinId: string,
  callerYunaWinId?: string,
): 'focused' | 'created' => {
  const childKey = `layout:${surface}`;
  const existing = findChildEntry(hostYunaWinId, childKey);
  // info 布局窗口统一继承调用方当前工作区：editor 带出同一项目；agent 不再回落到其他窗口的全局上次工作区
  const extraParams = resolveInheritedLayoutWindowParams(callerYunaWinId);
  if (existing && existing.yunaWinId !== callerYunaWinId) {
    focusEntry(existing);
    // info 已开 agent 布局聚焦时同步调用方工作区：否则会停留在上次打开时的工作区并显示错误会话列表
    if (surface === 'agent' && extraParams?.projectPath) {
      existing.win.webContents.send(YUNA_IDE_OPEN_PARAMS_CHANNEL, {
        projectPath: extraParams.projectPath,
      });
    }
    return 'focused';
  }
  if (existing) {
    // info 命中的是调用方自身（exclude-self 语义）：跳过聚焦，新建同 surface 窗口
    const created = createYunaWindow({ kind: 'layout', surface, hostYunaWinId, extraParams });
    bindChildToHost(hostYunaWinId, childKey, created.yunaWinId);
    return 'created';
  }
  return openOrFocusWindow({ kind: 'layout', surface, hostYunaWinId, extraParams });
};

/** 查询同 host 同 surface 布局窗口是否存在（排除调用方自身） */
export const hasAsyncSurfaceWindow = (
  surface: YunaWindowSurface,
  hostYunaWinId: string,
  excludeYunaWinId?: string,
): boolean => {
  const existing = findChildEntry(hostYunaWinId, `layout:${surface}`);
  return (
    !!existing &&
    existing.surface === surface &&
    existing.yunaWinId !== excludeYunaWinId
  );
};

/** 打开独立浏览器窗口（对应 browser:openWindow，surface=browser + browserWindow=1；可选 browserUrl 作为初始 tab） */
export const openYunaBrowserWindow = (
  hostYunaWinId: string,
  browserUrl?: string,
): 'focused' | 'created' =>
  openOrFocusWindow({
    kind: 'browser',
    surface: 'browser',
    hostYunaWinId,
    blank: true,
    extraParams: {
      browserWindow: '1',
      ...(browserUrl ? { browserUrl } : {}),
    },
  });

/** Super-agent（OSA vendored）窗口打开选项 */
export interface YunaWindowOsaOpenOptions {
  /** 调用方窗口 yunaWinId（未知时不挂宿主，以自身为宿主） */
  hostYunaWinId?: string;
  /** 额外 query 参数（首帧主题快照等） */
  extraParams?: Record<string, string>;
}

/**
 * 打开或聚焦 Super-agent 窗口（osa.html；54 号设计 V3）
 * 全局单例，已存在则聚焦复用。
 */
export const openYunaOsaWindow = (options: YunaWindowOsaOpenOptions = {}): 'focused' | 'created' => {
  for (const winId of harnessWinIds) {
    const entry = entriesByYunaId.get(winId);
    if (entry && !entry.win.isDestroyed()) {
      focusEntry(entry);
      return 'focused';
    }
    harnessWinIds.delete(winId);
  }
  const callerId = options.hostYunaWinId;
  const host = callerId && entriesByYunaId.has(callerId) ? callerId : '';
  const created = createYunaWindow({
    kind: 'harness',
    surface: 'osa',
    hostYunaWinId: host,
    blank: true,
    page: 'osa',
    extraParams: {
      ...options.extraParams,
    },
  });
  if (host) {
    bindChildToHost(host, resolveChildKey('harness', 'osa'), created.yunaWinId);
  } else {
    created.hostYunaWinId = created.yunaWinId;
  }
  harnessWinIds.add(created.yunaWinId);
  return 'created';
};

/**
 * 打开或聚焦本地 LLM 管理窗口（全局单例，加载 ide.html#/local-llm）。
 */
export const openLocalLlmWindow = (options: {
  // 调用方窗口 yunaWinId（未知时不挂宿主，以自身为宿主）
  hostYunaWinId?: string;
} = {}): 'focused' | 'created' => {
  for (const winId of localLlmWinIds) {
    const entry = entriesByYunaId.get(winId);
    if (entry && !entry.win.isDestroyed()) {
      focusEntry(entry);
      return 'focused';
    }
    localLlmWinIds.delete(winId);
  }
  const callerId = options.hostYunaWinId;
  const host = callerId && entriesByYunaId.has(callerId) ? callerId : '';
  const created = createYunaWindow({
    kind: 'localLlm',
    surface: null,
    hostYunaWinId: host,
    route: '/local-llm',
  });
  if (host) {
    bindChildToHost(host, resolveChildKey('localLlm', null), created.yunaWinId);
  } else {
    created.hostYunaWinId = created.yunaWinId;
  }
  localLlmWinIds.add(created.yunaWinId);
  return 'created';
};

/** 取 Super-agent（OSA）窗口（按调用方 webContents 反查；沿 Harness 窗池命名） */
export const getYunaHarnessWindowByWebContentsId = (webContentsId: number): BrowserWindow | null => {
  const yunaWinId = getYunaWindowIdByWebContentsId(webContentsId);
  if (!yunaWinId || !harnessWinIds.has(yunaWinId)) {
    return null;
  }
  const entry = entriesByYunaId.get(yunaWinId);
  return entry && !entry.win.isDestroyed() ? entry.win : null;
};

/**
 * 打开独立终端窗口（对应 terminalWindow:open，surface=agent + terminalWindow=1）
 * @param callerYunaWinId 调用方窗口 id：独立终端窗口自身不持有工作区身份（不登记窗口根），
 *   故把调用方当前工作区根作为 projectPath 随打开传入，供渲染层作为新会话缺省 cwd
 */
export const openAsyncTerminalWindow = (
  hostYunaWinId: string,
  startPage?: boolean,
  callerYunaWinId?: string,
): 'focused' | 'created' => {
  // info 仅按调用窗口身份取根，不回落到全局快照（保持窗口级工作区隔离语义）
  const callerRoot = callerYunaWinId ? readIdeRootForWindow(callerYunaWinId) : null;
  const result = openOrFocusWindow({
    kind: 'terminal',
    surface: 'agent',
    hostYunaWinId,
    blank: true,
    extraParams: buildTerminalWindowExtraParams(callerRoot, startPage),
  });
  // info 窗口复用命中时不重新加载 URL（projectPath 只在建窗时生效）：向已存终端窗口推送
  // info 调用方最新工作区根，刷新其缺省 cwd 种子——已开终端会话不迁移，此后新建的终端落新项目
  const pushRoot = resolveTerminalFocusPushRoot(result, callerRoot);
  if (pushRoot) {
    getYunaChildWindow(hostYunaWinId, 'terminal')?.webContents.send(
      YUNA_IDE_OPEN_PARAMS_CHANNEL,
      { projectPath: pushRoot },
    );
  }
  return result;
};

/** 按 yunaWinId 获取存活窗口实例 */
export const getYunaWindowById = (yunaWinId: string): BrowserWindow | null => {
  const entry = entriesByYunaId.get(yunaWinId);
  if (!entry || entry.win.isDestroyed()) {
    return null;
  }
  return entry.win;
};

/** 按 yunaWinId 查询窗口 surface（未知/宿主窗口返回 null） */
export const getYunaWindowSurfaceById = (yunaWinId: string): YunaWindowSurface | null =>
  entriesByYunaId.get(yunaWinId)?.surface ?? null;

/** 按 yunaWinId 查询窗口种类（未登记/已关闭返回 null，供调用方判定会话来源） */
export const getYunaWindowKindById = (yunaWinId: string): YunaWindowKind | null =>
  entriesByYunaId.get(yunaWinId)?.kind ?? null;

/** IDE 打开参数推送通道（Dock 拖放与跨窗口打开文件共用；渲染层 subscribeIdeOpenParams 消费） */
export const YUNA_IDE_OPEN_PARAMS_CHANNEL = IpcMainKey.IdeWindowOpenParams;

/**
 * 按窗口 id 聚焦存活窗口（最小化先还原）；
 * 可选推送打开文件事件：跨窗口文件归属语义由持有窗口的渲染层消费（换算相对路径并开 tab）
 */
export const focusYunaWindowById = async (
  yunaWinId: string,
  opts?: { openFileAbs?: string },
): Promise<boolean> => {
  const entry = entriesByYunaId.get(yunaWinId);
  if (!entry || entry.win.isDestroyed()) {
    return false;
  }
  focusEntry(entry);
  if (opts?.openFileAbs) {
    entry.win.webContents.send(YUNA_IDE_OPEN_PARAMS_CHANNEL, {
      filePath: opts.openFileAbs,
    });
  }
  return true;
};

/** 按 webContents id 反查已登记窗口的 yunaWinId（调用方身份解析；未登记返回 null） */
export const getYunaWindowIdByWebContentsId = (
  webContentsId: number,
): string | null => {
  for (const entry of entriesByYunaId.values()) {
    if (entry.win.isDestroyed()) {
      continue;
    }
    if (entry.win.webContents.id === webContentsId) {
      return entry.yunaWinId;
    }
  }
  return null;
};

/** 列出全部存活 yuna 窗口 id（设置广播按窗口集合定向投递用） */
export const listYunaWindowIds = (): string[] => {
  const ids: string[] = [];
  for (const entry of entriesByYunaId.values()) {
    if (!entry.win.isDestroyed()) {
      ids.push(entry.yunaWinId);
    }
  }
  return ids;
};

/** 按 yunaWinId 解析其宿主窗口 id（host 窗口返回自身 id，未知返回 null） */
export const resolveYunaWindowHostId = (yunaWinId: string): string | null => {
  const entry = entriesByYunaId.get(yunaWinId);
  if (!entry || entry.win.isDestroyed()) {
    return null;
  }
  return entry.hostYunaWinId;
};

/** 广播选项：winIds 提供时仅发给集合内的窗口（按窗口定向刷新，避免跨窗口多余刷新） */
export type BroadcastToYunaWindowsOptions = {
  winIds?: ReadonlySet<string>;
  /** 订阅主题；缺省取 channel（同一通道可按业务域进一步裁剪） */
  topic?: string;
};

/** 订阅一个 yuna 窗口主题：该主题存在订阅后按订阅裁剪，未订阅主题保持全量语义 */
export const subscribeYunaWindowTopic = (yunaWinId: string, topic: string): void => {
  windowBroadcastCenter.subscribe('yuna', topic, yunaWinId);
};

/** 取消一个 yuna 窗口主题订阅 */
export const unsubscribeYunaWindowTopic = (yunaWinId: string, topic: string): void => {
  windowBroadcastCenter.unsubscribe('yuna', topic, yunaWinId);
};

/** 按调用方 webContents 订阅主题（IPC 入口无 yunaWinId 时使用） */
export const subscribeYunaWindowTopicBySender = (
  webContentsId: number,
  topic: string,
): string | null => {
  // info 反查调用方窗口身份，未登记窗口不建立订阅
  const yunaWinId = getYunaWindowIdByWebContentsId(webContentsId);
  if (!yunaWinId) {
    return null;
  }
  windowBroadcastCenter.subscribe('yuna', topic, yunaWinId);
  return yunaWinId;
};

/**
 * 广播消息到存活 async 窗口（插件变更等跨窗口刷新）
 * @param opts.winIds 提供时仅发给集合内窗口（工作区文件变更按业主窗口定向）
 * @param opts.topic 订阅主题（缺省取 channel），已订阅时按订阅窗口裁剪
 *
 * 主题订阅语义：通道已进入订阅裁剪模式时只发给订阅窗口；
 * 未订阅主题或显式 winIds 时保持旧的全量/定向语义。
 * 进度通道经共享广播层按 100-250ms 尾部节流合并，终态立即发送。
 */
export const broadcastToYunaWindows = (
  channel: string,
  payload?: unknown,
  opts?: BroadcastToYunaWindowsOptions,
): void => {
  // info 收集当前候选窗口（快照，避免投递期间注册表变化影响遍历）
  const targets: BroadcastTarget[] = [];
  for (const entry of entriesByYunaId.values()) {
    targets.push({
      winId: entry.yunaWinId,
      isAlive: () => !entry.win.isDestroyed(),
      send: (targetChannel, args) => entry.win.webContents.send(targetChannel, ...args),
    });
  }
  // info 载荷参数原样转发（payload 缺省时仍发送 undefined，保持既有 send 参数形状）
  const args: readonly unknown[] = [payload];
  // info 解析该通道的进度节流计划（未注册通道返回 null，保持立即发送）
  const throttlePlan = resolveBroadcastThrottle('yuna', channel, args);
  // info 统一经广播中心投递：显式 winIds > 主题订阅 > 全量
  windowBroadcastCenter.broadcast({
    channel,
    args,
    scope: 'yuna',
    targets,
    topic: opts?.topic ?? channel,
    winIds: opts?.winIds,
    throttleMs: throttlePlan?.intervalMs,
    throttleKey: throttlePlan?.key,
    immediate: throttlePlan?.immediate === true,
  });
};

/**
 * 关闭全部存活的 async 窗口（IDE 菜单"退出"语义）：
 * 仅退出 IDE 体系窗口（host/layout/browser/terminal/harness），不影响平台宿主应用；
 * 走 win.close() 保留未保存修改确认等正常关闭流程
 */
export const closeAllYunaWindows = (): void => {
  // 快照后关闭：close 触发 closed 事件同步清理注册表，避免遍历中修改集合
  for (const entry of Array.from(entriesByYunaId.values())) {
    // info 平台窗口（主窗口/终端集成窗口）只借道 yuna 事件投递，不随 IDE 退出关闭
    if (platformWindowIds.has(entry.win)) {
      continue;
    }
    if (!entry.win.isDestroyed()) {
      entry.win.close();
    }
  }
};

/** async 壳层事件通道：窗口布局变更（resize/move；渲染层 fixed 元素重算） */
export const YUNA_SHELL_LAYOUT_CHANNEL = 'yuna-shell:layout';
/** async 壳层事件通道：主题模式变更（渲染层多窗口主题跟随） */
export const YUNA_SHELL_THEME_CHANNEL = 'yuna-shell:themeMode';
/** async 壳层事件通道：设置变更（cfg:// 写后渲染层设置面板重取回显） */
export const YUNA_SHELL_SETTINGS_CHANGED_CHANNEL = 'yuna-shell:settingsChanged';

/**
 * ui 外观域变更广播（settingsRpc set 写入 ui 域后调用）
 * 经 pickYunaUiAppearance 裁剪：仅当补丁含外观键时广播，布局键不跨窗口
 * @param ui 本次写入的 ui 域补丁
 */
export const broadcastYunaUiSettings = (ui: Record<string, unknown>): void => {
  const appearance = pickYunaUiAppearance(ui);
  if (!appearance) {
    return;
  }
  broadcastToYunaWindows(YUNA_SHELL_THEME_CHANNEL, {
    colorMode: typeof appearance.colorMode === 'string' ? appearance.colorMode : undefined,
    ui: appearance,
  });
};

/**
 * 设置变更广播（cfg:// 写后调用；渲染层设置面板据此重取回显）
 * @param path 变更的设置项点分 id
 */
export const broadcastYunaSettingsChanged = (path: string): void => {
  broadcastToYunaWindows(YUNA_SHELL_SETTINGS_CHANGED_CHANNEL, { path });
};

/** 按宿主 + 种子查找存活的子窗口实例（供控制命令推送等跨窗口联动） */
export const getYunaChildWindow = (
  hostYunaWinId: string,
  kind: YunaWindowKind,
): BrowserWindow | null => {
  const childKey = kind === 'layout' ? '' : kind;
  if (!childKey) {
    return null;
  }
  const entry = findChildEntry(hostYunaWinId, childKey);
  return isEntryAlive(entry) ? (entry as YunaWindowEntry).win : null;
};

/** 判定给定 webContents id 是否为 async 独立浏览器窗口的宿主页面（webview 嵌入层） */
export const isYunaBrowserEmbedder = (webContentsId: number): boolean => {
  for (const entry of entriesByYunaId.values()) {
    if (
      entry.kind === 'browser' &&
      !entry.win.isDestroyed() &&
      entry.win.webContents.id === webContentsId
    ) {
      return true;
    }
  }
  return false;
};
