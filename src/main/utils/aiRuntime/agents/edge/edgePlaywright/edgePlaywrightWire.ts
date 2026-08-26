// info edgePlaywrightWire：Edge Playwright 内核运行接线（对齐 VS Code browser 服务装配，零旧代码）
// info 定位：一次性装配组服务依赖（registry/debugger 工厂/视图创建销毁）并构造全局
// info EdgePlaywrightService；同时提供「向视图授予 agent audience」与「网络过滤配置」入口。
// info 挂载点：EdgeAiAgent 挂载新循环前调用 configureEdgePlaywrightInfra() 完成装配。

import type { WebContents } from 'electron';
import { aiLogger } from '../../../../logger';
import { EdgeViewDebugger } from './edgeViewDebugger';
import { ElectronEdgeDebuggerTransport } from './electronDebuggerTransport';
import { getEdgeViewRegistry } from './edgeViewRegistry';
import {
  EdgeViewGroupServiceDeps,
  getEdgeViewGroupService,
} from './edgeViewGroupService';
import { EdgeNetworkFilter, EdgeNetworkFilterConfig } from './networkFilter';
import { EdgePlaywrightService } from './edgePlaywrightService';

// info 网络过滤配置提供者（对接应用设置；缺省两列表空 = 全部拒绝的安全默认）
export type EdgeNetworkConfigProvider = () => EdgeNetworkFilterConfig;

// info 全局装配状态
let infrastructureConfigured = false;
let serviceInstance: EdgePlaywrightService | undefined;
let networkConfigProvider: EdgeNetworkConfigProvider = () => ({ allowed: [], denied: [] });

// info 注册网络过滤配置提供者（设置变更时更新默认过滤器）
// info @param provider 返回 allow/deny 列表的配置读取函数
export function setEdgeNetworkConfigProvider(provider: EdgeNetworkConfigProvider): void {
  networkConfigProvider = provider;
}

// info 装配组服务与 Playwright 服务（幂等，首次调用建立全局接线）
export function configureEdgePlaywrightInfra(): void {
  if (infrastructureConfigured) {
    return;
  }
  infrastructureConfigured = true;

  // info 校验组服务当前是否已装配（如已装配其他来源则跳过，避免冲突）
  const registry = getEdgeViewRegistry();
  // info 初始化注册表：绑定 web-contents-created 自动识别 webview 并在销毁时清理
  registry.initialize();
  const deps: EdgeViewGroupServiceDeps = {
    registry,
    // info 为单个 webContents 建立 Electron debugger 专属封装
    createDebugger: (webContents: WebContents): EdgeViewDebugger =>
      new EdgeViewDebugger(new ElectronEdgeDebuggerTransport(webContents)),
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
  for (const tabId of ids) {
    if (registry.getWebContents(tabId)) {
      registry.setAudience(tabId, { type: 'agent', sessionId: conversationId });
    }
  }
}

// info 构造/复用全局 Playwright 服务（未装配时先装配）
export function getEdgePlaywrightService(): EdgePlaywrightService {
  if (!infrastructureConfigured) {
    configureEdgePlaywrightInfra();
  }
  if (!serviceInstance) {
    const config = networkConfigProvider();
    const networkFilter = config.enabled === false
      ? undefined
      : new EdgeNetworkFilter(config);
    serviceInstance = new EdgePlaywrightService({
      groupService: getEdgeViewGroupService(),
      networkFilter,
    });
  }
  return serviceInstance;
}

// info 复位接线（测试/热重载用）
export function resetEdgePlaywrightWire(): void {
  infrastructureConfigured = false;
  serviceInstance = undefined;
}