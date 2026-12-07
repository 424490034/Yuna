/**
 * pendingActionRegistryCore — 暂存预览动作的 pending 注册表核心。
 *
 * 预览动作登记到一张 pending 表，登记顺序即处置顺序，resolve 取队首执行
 * apply、reject 执行 discard。纯内存实现，无 IO、无第三方依赖。
 */

/** resolve 处置动作类型 */
export type ResolveAction = 'apply' | 'discard';

/** resolve 调用入参 */
export interface ResolveInvocation {
  /** 处置动作：apply 执行或 discard 丢弃 */
  action: ResolveAction;
  /** 处置原因（用于审计与展示） */
  reason: string;
}

/** 一条暂存待决动作 */
export interface StagedAction {
  /** 唯一 id（由 buildStagedActionId 生成） */
  id: string;
  /** 展示标签 */
  label: string;
  /** 产生预览的源工具名（如 stage_edit） */
  sourceToolName: string;
  /** 执行 apply/discard 并返回结果 */
  onInvoked: (input: ResolveInvocation) => Promise<unknown> | unknown;
}

/** pending 动作注册表 */
export class PendingActionRegistry {
  /** 内部登记表，迭代顺序即登记顺序，末位为 LIFO 队首 */
  private readonly actions = new Map<string, StagedAction>();

  /** 登记动作：同 id 覆盖并刷新为最新登记，保留整体登记顺序 */
  register(action: StagedAction): void {
    // info 先删后写：同 id 覆盖时移动到末尾，成为最新队首
    this.actions.delete(action.id);
    this.actions.set(action.id, action);
  }

  /** 移除指定 id 的动作 */
  remove(id: string): void {
    this.actions.delete(id);
  }

  /** 清空全部动作 */
  clear(): void {
    this.actions.clear();
  }

  /** 是否存在待决动作 */
  has(): boolean {
    return this.actions.size > 0;
  }

  /** 待决动作数量 */
  size(): number {
    return this.actions.size;
  }

  /** 读取最近登记的待决动作（LIFO 队首），无记录返回 undefined */
  peekHead(): StagedAction | undefined {
    // info Map 迭代顺序稳定，遍历至末位即为最近登记项
    let head: StagedAction | undefined;
    for (const action of this.actions.values()) {
      head = action;
    }
    return head;
  }
}

/** 构造暂存动作 id：pending-action:${源工具名}:${序号} */
export function buildStagedActionId(sourceToolName: string, seq: number): string {
  return `pending-action:${sourceToolName}:${seq}`;
}
