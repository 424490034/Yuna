/**
 * speculativeReadScope — 推测读执行作用域（AsyncLocalStorage）
 *
 * 推测执行在暂存期重放真实读路径时，读后的"已见当前版本"登记不得先行落地：
 * 认领提交时才补登记，丢弃则保持未读状态（编辑门随后要求重读）。
 * 作用域内读模块跳过 seen 登记，仅此一处语义差异。
 */

import { AsyncLocalStorage } from 'node:async_hooks';

/** 作用域存储（值仅作存在标记） */
const speculativeReadScope = new AsyncLocalStorage<true>();

/**
 * 在推测读作用域内执行（暂存期读路径包裹入口）
 * @param fn 读执行函数
 * @returns 执行结果
 */
export function runInSpeculativeReadScope<T>(fn: () => Promise<T>): Promise<T> {
  return speculativeReadScope.run(true, fn);
}

/** 当前是否处于推测读作用域（读模块据此跳过 seen 登记） */
export function isSpeculativeReadScopeActive(): boolean {
  return speculativeReadScope.getStore() === true;
}
