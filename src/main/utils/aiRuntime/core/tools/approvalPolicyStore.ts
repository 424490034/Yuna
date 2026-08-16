// info 工具审批策略持久化存储 — always-allow 工具跨进程生命周期持久化
// info 用户在审批弹窗选择"始终允许"后，工具名写入此存储，重启后仍自动批准
// info 对齐参考实现 MCP disabledAutoApproveTools 的持久化语义

import Store from 'electron-store';

import { aiLogger } from '../../../logger';

// info 审批策略持久化存储结构
interface ApprovalPolicyStoreSchema {
  // info 始终自动批准的工具名列表
  autoApproveTools: string[];
}

// info 审批策略持久化单例
// info 使用 electron-store 跨进程生命周期持久化，内存 Set 作为读写缓存
class ApprovalPolicyPersistence {
  // info 单例实例
  private static instance: ApprovalPolicyPersistence;
  // info electron-store 实例（进程级单例，自动持久化到磁盘）
  private readonly store: Store<ApprovalPolicyStoreSchema>;
  // info 始终允许工具缓存（Set 保证去重）
  private cache: Set<string>;

  private constructor() {
    this.store = new Store<ApprovalPolicyStoreSchema>({
      name: 'approval-policy',
      defaults: { autoApproveTools: [] },
    });
    // info 启动时将持久化数据加载到内存缓存
    // info 防御非数组数据（兼容异常的历史持久化数据）
    const persisted = this.store.get('autoApproveTools', []) ?? [];
    this.cache = new Set(Array.isArray(persisted) ? persisted : []);
  }

  // info 获取单例实例
  static getInstance(): ApprovalPolicyPersistence {
    if (!ApprovalPolicyPersistence.instance) {
      ApprovalPolicyPersistence.instance = new ApprovalPolicyPersistence();
    }
    return ApprovalPolicyPersistence.instance;
  }

  // info 新增始终允许工具（幂等，自动 trim 空白）
  add(toolName: string): void {
    const name = toolName?.trim() ?? '';
    if (!name || this.cache.has(name)) return;
    this.cache.add(name);
    this.persist();
  }

  // info 移除始终允许工具（幂等）
  remove(toolName: string): void {
    if (!this.cache.delete(toolName)) return;
    this.persist();
  }

  // info 获取始终允许工具列表
  list(): string[] {
    return Array.from(this.cache);
  }

  // info 将缓存同步到持久化存储
  private persist(): void {
    this.store.set('autoApproveTools', Array.from(this.cache));
  }

  // info 重置全部审批策略（仅供测试使用）
  __resetForTesting(): void {
    this.cache.clear();
    this.store.set('autoApproveTools', []);
  }
}

// info 模块级审批策略持久化存储（单例）
// info 跨进程生命周期保持（进程重启后始终允许工具仍生效）
const approvalPolicyStore = ApprovalPolicyPersistence.getInstance();

// info 持久化始终允许工具
export function addAutoApproveTool(toolName: string): void {
  approvalPolicyStore.add(toolName);
  aiLogger.info(`[ApprovalPolicyStore] 持久化始终允许工具: ${toolName}`);
}

// info 移除持久化的始终允许工具
export function removeAutoApproveTool(toolName: string): void {
  approvalPolicyStore.remove(toolName);
  aiLogger.info(`[ApprovalPolicyStore] 移除始终允许工具: ${toolName}`);
}

// info 获取全部持久化的始终允许工具
export function listAutoApproveTools(): string[] {
  return approvalPolicyStore.list();
}

// info 重置审批策略持久化存储（仅供测试使用）
export function __resetApprovalPolicyStoreForTesting(): void {
  approvalPolicyStore.__resetForTesting();
}
