// info edgeViewGroupService：组生命周期服务（对齐 VS Code BrowserViewGroupMainService，零旧代码）
// info 定位：管理若干 EdgeViewGroup 实例的生命周期，作为组级 CDP browser 端点的生产/销毁入口。
// info 职责：createGroup/destroyGroup、组级 CDP 消息转发、组销毁/组消息的动态订阅分发。
// info 依赖：EdgeViewGroup、EdgeViewRegistry（视图发现），debugger 工厂与视图创建/销毁由调用方注入。

import { randomUUID } from 'node:crypto';
import type { WebContents } from 'electron';
import {
  EdgeCdpRequest,
  EdgeViewGroupFilter,
  EdgeViewGroupServiceLike,
  EdgeGenericListener,
  EdgeMessageListener,
} from './types';
import { EdgeViewGroup, EdgeViewGroupDeps } from './edgeViewGroup';
import { EdgeViewDebugger } from './edgeViewDebugger';
import { EdgeViewRegistry } from './edgeViewRegistry';

// info 组服务依赖注入：注册表 + debugger 工厂 + 视图创建/销毁
export interface EdgeViewGroupServiceDeps {
  readonly registry: EdgeViewRegistry;
  // info 为单个视图 webContents 创建其专属 debugger（由调用方绑定真实 Electron 传输层）
  readonly createDebugger: (webContents: WebContents) => EdgeViewDebugger;
  // info 在组内新建视图（返回 tabId，登录注册表）
  readonly createView?: (url: string, browserContextId?: string) => Promise<string>;
  // info 销毁视图
  readonly destroyView?: (tabId: string) => Promise<void>;
}

// info 组生命周期服务：持有全部存活组并按 groupId 路由
export class EdgeViewGroupService implements EdgeViewGroupServiceLike {
  private readonly deps: EdgeViewGroupServiceDeps;
  private readonly groups = new Map<string, EdgeViewGroup>();

  constructor(deps: EdgeViewGroupServiceDeps) {
    this.deps = deps;
  }

  // info 创建组：使用 eventId 唯一标识，激活使既有满足过滤条件的视图纳入，随后返回组 ID
  async createGroup(filter: EdgeViewGroupFilter): Promise<string> {
    const id = randomUUID();
    const groupDeps: EdgeViewGroupDeps = {
      registry: this.deps.registry,
      createDebugger: this.deps.createDebugger,
      createView: this.deps.createView,
      destroyView: this.deps.destroyView,
    };
    const group = new EdgeViewGroup(id, filter, groupDeps);
    this.groups.set(id, group);

    // info 组自我销毁（dispose）时从服务表中摘除，避免引用泄漏
    group.onDidDestroy(() => {
      this.groups.delete(id);
    });

    try {
      await group.activate();
      return id;
    } catch (error) {
      group.dispose();
      throw error;
    }
  }

  // info 销毁组：dispose 内部触发 onDidDestroy 从表中摘除
  async destroyGroup(groupId: string): Promise<void> {
    const group = this.groups.get(groupId);
    if (group) {
      group.dispose();
    }
  }

  // info 向组级 browser 代理发送一条 CDP 请求
  async sendCDPMessage(groupId: string, message: EdgeCdpRequest): Promise<void> {
    this._getGroup(groupId).sendCDPMessage(message);
  }

  // info 订阅某组的销毁事件
  onDynamicDidDestroy(groupId: string, listener: EdgeGenericListener): void {
    this._getGroup(groupId).onDidDestroy(listener);
  }

  // info 订阅某组接收到的 CDP 消息
  onDynamicCDPMessage(groupId: string, listener: EdgeMessageListener): void {
    this._getGroup(groupId).onCDPMessage(listener);
  }

  // info 取组，不存在则抛错（对齐 VS Code _getGroup 行为）
  private _getGroup(groupId: string): EdgeViewGroup {
    const group = this.groups.get(groupId);
    if (!group) {
      throw new Error(`Edge view group ${groupId} not found`);
    }
    return group;
  }

  // info 列出当前全部存活组 ID（供调试/清理使用）
  getGroupIds(): string[] {
    return Array.from(this.groups.keys());
  }

  // info 销毁全部组（应用退出或会话清理）
  dispose(): void {
    for (const group of Array.from(this.groups.values())) {
      group.dispose();
    }
    this.groups.clear();
  }
}

// info 全局单例惰性持有（同 EdgeViewRegistry 模式，避免模块顶层依赖 electron 副作用）
let instance: EdgeViewGroupService | undefined;

// info 获取全局组服务单例；首次调用需以依赖对象初始化
export function getEdgeViewGroupService(deps?: EdgeViewGroupServiceDeps): EdgeViewGroupService {
  if (!instance || deps) {
    instance = new EdgeViewGroupService(deps ?? createDefaultDeps());
  }
  return instance;
}

// info 默认依赖：注册表单例 + 默认 debugger 工厂兜底（真实创建在 Task 8 接入传输层后替换注入）
function createDefaultDeps(): EdgeViewGroupServiceDeps {
  throw new Error(
    'EdgeViewGroupService deps not configured: call getEdgeViewGroupService(deps) with registry/createDebugger',
  );
}

// info 便于测试注入的复位入口
export function resetEdgeViewGroupService(): void {
  instance = undefined;
}