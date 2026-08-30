// info edgePlaywrightWire：Edge Playwright 内核运行接线（对齐 VS Code browser 服务装配，零旧代码）
// info 定位：一次性装配组服务依赖（registry/debugger 工厂/视图创建销毁）并构造全局
// info EdgePlaywrightService；同时提供「向视图授予 agent audience」与「网络过滤配置」入口。
// info 挂载点：EdgeAiAgent 挂载新循环前调用 configureEdgePlaywrightInfra() 完成装配。

import * as fs from 'node:fs';
import path from 'node:path';
import { app, type WebContents } from 'electron';
import { aiLogger } from '../../../../logger';
import { EdgeViewDebugger } from './edgeViewDebugger';
import { ElectronEdgeDebuggerTransport } from './electronDebuggerTransport';
import { EdgeViewEmulator, registerEmulatorInterceptors } from './edgeViewEmulator';
import {
  configureEdgeSession,
  EdgeSessionConfig,
  EdgePermissionRequestHook,
} from './edgeSession';
import { getEdgePreloadScript } from './edgePreload';
import { EdgeElementResolverLike, EdgeViewInspector } from './edgeViewInspector';
import { getEdgeViewRegistry } from './edgeViewRegistry';
import {
  EdgeViewGroupServiceDeps,
  getEdgeViewGroupService,
} from './edgeViewGroupService';
import { EdgeNetworkFilter, EdgeNetworkFilterConfig } from './networkFilter';
import { EdgePlaywrightService } from './edgePlaywrightService';

// info 网络过滤配置提供者（对接应用设置；缺省 enabled=false = 放行一切，对齐 VS Code 行为）
// info 仅当调用方显式配置 enabled 且设置 allow/deny 后才启用过滤，避免默认拦截所有导航
export type EdgeNetworkConfigProvider = () => EdgeNetworkFilterConfig;

// info 全局装配状态
let infrastructureConfigured = false;
let serviceInstance: EdgePlaywrightService | undefined;
let networkConfigProvider: EdgeNetworkConfigProvider = () => ({ allowed: [], denied: [], enabled: false });
// info 共享网络过滤器（唯一实例热更新：设置变更时 update() 原地刷新，已建服务/Tab 引用同步生效）
// info 始终存在；enabled=false 时放行一切（语义等价于不过滤，对齐 VS Code 默认行为）
let sharedNetworkFilter: EdgeNetworkFilter | undefined;
// info 会话安全配置缓存（按 Session 对象复用同一实例，避免重复注册 handler 覆盖信任/权限状态）
const sessionConfigs = new Map<Electron.Session, EdgeSessionConfig>();
// info 视图检查器实例（按 webContents.id 索引，供元素解析器按 viewId 取用）
const inspectors = new Map<number, EdgeViewInspector>();
// info 视图仿真器实例（按 webContents.id 索引，供布局驱动与截图换算取用）
const emulators = new Map<number, EdgeViewEmulator>();
// info preload 脚本文件路径（首次装配时写入 userData）
let edgePreloadPath: string | undefined;

// info 注册网络过滤配置提供者（设置变更时更新默认过滤器）
// info @param provider 返回 allow/deny 列表的配置读取函数
export function setEdgeNetworkConfigProvider(provider: EdgeNetworkConfigProvider): void {
  networkConfigProvider = provider;
  // info 热更新：策略变更立即原地刷新共享过滤器，避免服务创建时快照滞后
  sharedNetworkFilter?.update(networkConfigProvider());
}

// info 获取共享网络过滤器（惰性创建；全局唯一实例，供服务与工具层引用同一判定状态）
// info @returns 网络过滤器实例
export function getEdgeNetworkFilter(): EdgeNetworkFilter {
  if (!sharedNetworkFilter) {
    sharedNetworkFilter = new EdgeNetworkFilter(networkConfigProvider());
  }
  return sharedNetworkFilter;
}

// info 确保 preload 脚本文件已写入 userData（幂等；失败返回 undefined）
function ensureEdgePreloadFile(): string | undefined {
  if (edgePreloadPath) {
    return edgePreloadPath;
  }
  const p = path.join(app.getPath('userData'), 'edge-preload.js');
  try {
    fs.writeFileSync(p, getEdgePreloadScript(), 'utf8');
    edgePreloadPath = p;
  } catch (error) {
    aiLogger.warn(`[EdgePlaywrightWire] Failed to write preload script: ${String(error)}`);
    edgePreloadPath = undefined;
  }
  return edgePreloadPath;
}

// info 获取 webview preload 脚本文件路径（未写入时惰性生成，消除渲染端装配时序竞态）
// info @returns preload 脚本绝对路径
export function getEdgePreloadPath(): string {
  const p = ensureEdgePreloadFile();
  if (!p) {
    throw new Error('[EdgePlaywrightWire] preload not configured yet');
  }
  return p;
}

// info 确保指定 session 已安装 Edge 安全配置（幂等：同 session 复用同一 EdgeSessionConfig 实例）
// info @param session 目标 Electron session（guest 分区 session 与宿主 session 各自安装）
// info @returns 该 session 对应的 EdgeSessionConfig
export function ensureEdgeSessionConfigured(session: Electron.Session): EdgeSessionConfig {
  const existing = sessionConfigs.get(session);
  if (existing) {
    return existing;
  }
  const config = configureEdgeSession(session);
  sessionConfigs.set(session, config);
  return config;
}

// info 查询指定 session 上某 URL 的证书错误信息（未安装配置的 session 返回 undefined）
// info @param session 目标 Electron session
// info @param rawUrl 目标 URL
// info @returns 证书错误详情（自签名等），无错误时 undefined
export function getEdgeSessionCertificateError(
  session: Electron.Session,
  rawUrl: string,
): ReturnType<EdgeSessionConfig['getCertificateError']> {
  return sessionConfigs.get(session)?.getCertificateError(rawUrl);
}

// info 信任指定 session 上某主机的证书（写入信任表，未配置 session 忽略）
// info @param session 目标 Electron session
// info @param host 证书主机名
// info @param fingerprint 证书指纹
export function trustEdgeSessionCertificate(
  session: Electron.Session,
  host: string,
  fingerprint: string,
): void {
  sessionConfigs.get(session)?.trustCertificate(host, fingerprint);
}

// info 撤销指定 session 上某主机的证书信任（未配置 session 忽略）
// info @param session 目标 Electron session
// info @param host 证书主机名
// info @param fingerprint 证书指纹
export function untrustEdgeSessionCertificate(
  session: Electron.Session,
  host: string,
  fingerprint: string,
): void {
  sessionConfigs.get(session)?.untrustCertificate(host, fingerprint);
}

// info 设置指定 session 的未决权限请求委托 hook（UI 层接管权限弹窗决策）
// info @param session 目标 Electron session
// info @param hook 委托 hook（undefined 恢复查表决策）
export function setEdgeSessionPermissionHook(
  session: Electron.Session,
  hook: EdgePermissionRequestHook | undefined,
): void {
  const config = sessionConfigs.get(session);
  if (config) {
    config.permissionRequestHook = hook;
  }
}

// info 记忆某站点某权限的用户决策（渲染层「记住选择」回传入口）
// info @param session 目标 Electron session
// info @param origin 请求方 origin
// info @param permission 权限类别
// info @param granted 是否允许
export function setEdgeSessionOriginPermission(
  session: Electron.Session,
  origin: string,
  permission: string,
  granted: boolean,
): void {
  sessionConfigs
    .get(session)
    ?.setOriginPermission(origin, permission, granted ? 'allow' : 'deny');
}

// info 元素解析器：按 viewId 取对应检查器并定位元素（未绑定 frame 时返回 undefined）
export function getEdgeViewElementResolver(): EdgeElementResolverLike {
  return {
    resolveElement: (viewId: string, selector: string) => {
      const contents = getEdgeViewRegistry().getWebContents(viewId);
      if (!contents) {
        return Promise.resolve(undefined);
      }
      const inspector = inspectors.get(contents.id);
      if (!inspector) {
        return Promise.resolve(undefined);
      }
      return inspector.resolveElement(viewId, selector);
    },
  };
}

// info 获取视图仿真器（按 webContents.id；未接线返回 undefined）
// info @param webContentsId webContents 标识
export function getEdgeViewEmulator(webContentsId: number): EdgeViewEmulator | undefined {
  return emulators.get(webContentsId);
}

// info 获取视图仿真缩放系数（布局缩放 × 宿主缩放；无仿真器回退 1）
// info @param webContentsId webContents 标识
export function getEdgeViewEmulationScale(webContentsId: number): number {
  return emulators.get(webContentsId)?.emulatedScaleFactor ?? 1;
}

// info 获取页面视觉视口缩放（CDP Page.getLayoutMetrics；无检查器回退 1）
// info @param webContentsId webContents 标识
export function getEdgeViewVisualViewportScale(webContentsId: number): Promise<number> {
  const inspector = inspectors.get(webContentsId);
  return inspector ? inspector.getVisualViewportScale() : Promise.resolve(1);
}

// info 为单个 webContents 建立 debugger 专属封装，并接线设备仿真/会话安全/元素检查
// info @param webContents 目标 webContents
// info @returns 已配置的 EdgeViewDebugger
function createDebugger(webContents: WebContents): EdgeViewDebugger {
  const debuggerOwner = new EdgeViewDebugger(new ElectronEdgeDebuggerTransport(webContents));
  // info 设备仿真：注册 Emulation/Input 命令拦截器（拦截器生命周期绑定 debuggerOwner）
  // info 用适配对象把 webContents 收窄到 EdgeEmulatorWebContentsLike 最小依赖面（避免签名逆变冲突）
  const emulator = registerEmulatorInterceptors(debuggerOwner, {
    webContents: {
      isDestroyed: () => webContents.isDestroyed(),
      getURL: () => webContents.getURL(),
      getUserAgent: () => webContents.getUserAgent(),
      setUserAgent: (ua) => webContents.setUserAgent(ua),
      disableDeviceEmulation: () => webContents.disableDeviceEmulation(),
      enableDeviceEmulation: (params) => {
        (webContents.enableDeviceEmulation as unknown as (p: Record<string, unknown>) => void)(params);
      },
      on: (event, listener) => {
        webContents.on(event, listener);
      },
    },
  });
  // info 保存仿真器实例：供渲染端布局驱动（applyScreenEmulation）与截图换算（emulatedScaleFactor）
  emulators.set(webContents.id, emulator);
  // info 会话安全：安装证书信任/权限/file 信任根 handler（同 session 复用同一配置实例）
  const session = webContents.session;
  if (!sessionConfigs.has(session)) {
    sessionConfigs.set(session, configureEdgeSession(session));
  }
  // info 元素检查：实例化跨 frame 检查器（CDP 探测 preload token 建立 frame 绑定）
  const inspector = new EdgeViewInspector(debuggerOwner);
  inspectors.set(webContents.id, inspector);
  // info 清理策略（与 webContents destroyed 幂等）：
  // info ① debugger 被 release（组销毁/视图移出）时同步释放 emulator/inspector 并移除映射
  // info ② webContents 销毁时兜底清理（覆盖 debugger 未显式 release 的路径）
  debuggerOwner.onDispose(() => {
    emulator.dispose();
    emulators.delete(webContents.id);
    inspectors.delete(webContents.id);
  });
  webContents.once('destroyed', () => {
    emulator.dispose();
    emulators.delete(webContents.id);
    inspectors.delete(webContents.id);
  });
  return debuggerOwner;
}

// info 装配组服务与 Playwright 服务（幂等，首次调用建立全局接线）
export function configureEdgePlaywrightInfra(): void {
  if (infrastructureConfigured) {
    return;
  }
  infrastructureConfigured = true;

  // info 生成 webview preload 脚本文件（供渲染端注入，检查器据此建立帧 token 绑定）
  ensureEdgePreloadFile();

  // info 校验组服务当前是否已装配（如已装配其他来源则跳过，避免冲突）
  const registry = getEdgeViewRegistry();
  // info 初始化注册表：绑定 web-contents-created 自动识别 webview 并在销毁时清理
  registry.initialize();
  const deps: EdgeViewGroupServiceDeps = {
    registry,
    // info 为单个 webContents 建立 Electron debugger 专属封装（含 emulator/session 接线）
    createDebugger,
    // info 组内新建视图：走 UI 侧 tab 管理（createTab 后经 VIEW_REGISTER 上报注册表）
    createView: async (url: string): Promise<string> => {
      const { getEdgeIpcBridge } = await import('../edgeIpc/edgeIpcBridge');
      const { tabId } = await getEdgeIpcBridge().createTab(url, false);
      return tabId;
    },
    // info 销毁视图：关闭 UI 侧 tab
    destroyView: async (tabId: string): Promise<void> => {
      const { getEdgeIpcBridge } = await import('../edgeIpc/edgeIpcBridge');
      await getEdgeIpcBridge().closeTab(tabId);
    },
  };
  getEdgeViewGroupService(deps);
  aiLogger.info('[EdgePlaywrightWire] group service infra configured');
}

// info 为指定视图授予某会话的 agent audience（使视图进入该会话的组）
// info @param conversationId 模型会话 ID（组过滤条件 audience.sessionId）
// info @param tabIds 该会话应拥有的视图集合；省略时默认授予会话自身活跃视图（conversationId）
export function grantAgentAudience(conversationId: string, tabIds?: readonly string[]): void {
  const registry = getEdgeViewRegistry();
  // info 会话隔离：仅向该会话应拥有的视图授予 audience，避免跨会话越权访问其他标签页
  const ids = tabIds && tabIds.length > 0 ? tabIds : [conversationId];
  // info E2E 诊断：确认授予时的注册表可见性（注册视图总数与目标是否存在）
  aiLogger.info(
    `[grantAgentAudience] conv=${conversationId} ids=${ids.join(',')} registryViews=${registry.getAllViews().length}`,
  );
  for (const tabId of ids) {
    if (registry.getWebContents(tabId)) {
      registry.setAudience(tabId, { type: 'agent', sessionId: conversationId });
      aiLogger.info(`[grantAgentAudience] 已授予 ${tabId}`);
    } else {
      aiLogger.warn(`[grantAgentAudience] 注册表中未找到 ${tabId}，授予跳过`);
    }
  }
}

// info 构造/复用全局 Playwright 服务（未装配时先装配）
export function getEdgePlaywrightService(): EdgePlaywrightService {
  if (!infrastructureConfigured) {
    configureEdgePlaywrightInfra();
  }
  if (!serviceInstance) {
    serviceInstance = new EdgePlaywrightService({
      groupService: getEdgeViewGroupService(),
      // info 共享过滤器唯一实例：设置热更新经 update() 同步到所有已建 Tab
      networkFilter: getEdgeNetworkFilter(),
      // info 截图换算三因子：visualViewportScale × zoomFactor × emulationScale（zoomFactor 在服务内取）
      screenshotScaleProvider: {
        getEmulationScale: (webContentsId) => getEdgeViewEmulationScale(webContentsId),
        getVisualViewportScale: (webContentsId) => getEdgeViewVisualViewportScale(webContentsId),
      },
    });
  }
  return serviceInstance;
}

// info 复位接线（测试/热重载用）
export function resetEdgePlaywrightWire(): void {
  infrastructureConfigured = false;
  serviceInstance = undefined;
  sharedNetworkFilter = undefined;
  // info 逐个释放仿真器（移除拦截器）与清空会话安全内部状态（避免 handler 状态残留）
  for (const emulator of Array.from(emulators.values())) {
    emulator.dispose();
  }
  emulators.clear();
  for (const config of sessionConfigs.values()) {
    config.clear();
  }
  sessionConfigs.clear();
  inspectors.clear();
  edgePreloadPath = undefined;
}