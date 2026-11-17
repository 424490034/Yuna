// info 元素引用登记：ref 绑定窗口、路径与运行时标识，按窗口作用域管理失效
// info 跨窗口使用或引用过期时明确报错，禁止把旧 ref 当作有效元素

import { DesktopError } from './errors';

/** 登记元素所需的最小信息 */
export interface AxRefInput {
  windowId: string;
  path: number[];
  runtimeId: number[];
  role: string;
  name: string;
}

/** 已登记的元素引用 */
export interface AxRefRecord extends AxRefInput {
  ref: string;
  generation: number;
  createdAt: number;
}

/** 元素引用登记表 */
export class AxRefRegistry {
  /** ref 到登记记录的映射 */
  readonly #records = new Map<string, AxRefRecord>();

  /** 每个窗口当前快照代次 */
  readonly #generations = new Map<string, number>();

  /** 全局 ref 序号 */
  #counter = 0;

  /** 时间源 */
  readonly #now: () => number;

  constructor(now: () => number = () => Date.now()) {
    this.#now = now;
  }

  /** 开始新快照：递增窗口代次并清空该窗口旧 ref */
  beginSnapshot(windowId: string): number {
    const generation = (this.#generations.get(windowId) ?? 0) + 1;
    this.#generations.set(windowId, generation);
    for (const [ref, record] of this.#records) {
      if (record.windowId === windowId) {
        this.#records.delete(ref);
      }
    }
    return generation;
  }

  /** 登记元素并返回 ref 记录 */
  register(windowId: string, node: AxRefInput): AxRefRecord {
    if (!this.#generations.has(windowId)) {
      this.beginSnapshot(windowId);
    }
    this.#counter += 1;
    const generation = this.#generations.get(windowId) ?? 1;
    const ref = `ax-${generation}-${this.#counter}`;
    const record: AxRefRecord = {
      windowId,
      path: [...node.path],
      runtimeId: [...node.runtimeId],
      role: node.role,
      name: node.name,
      ref,
      generation,
      createdAt: this.#now(),
    };
    this.#records.set(ref, record);
    return record;
  }

  /** 解析 ref；可同时校验调用方期望的窗口 */
  resolve(ref: string, expectedWindowId?: string): AxRefRecord {
    const record = this.#records.get(ref);
    if (!record) {
      throw new DesktopError(
        'AX_REF_EXPIRED',
        `元素引用已失效：${ref}`,
        '请重新执行 ax_snapshot 或 ax_query 获取新的 ref。',
      );
    }
    if (expectedWindowId !== undefined && expectedWindowId !== record.windowId) {
      throw new DesktopError(
        'AX_REF_WINDOW_MISMATCH',
        `元素引用属于窗口 ${record.windowId}，不能用于窗口 ${expectedWindowId}`,
        `请使用窗口 ${expectedWindowId} 的最新快照 ref，避免跨窗口误用。`,
      );
    }
    return record;
  }

  /** 删除指定 ref */
  remove(ref: string): void {
    this.#records.delete(ref);
  }

  /** 当前登记数量 */
  size(): number {
    return this.#records.size;
  }
}
