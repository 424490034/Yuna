// info 借用登录的内存限流 block 存储：只在本进程内存，绝不写盘、绝不 disable

import type { LentCredentialBlock, StoredLentBlock } from './credentialSourceTypes';

// info 实时用量可提前解除 block 的默认最小窗口（毫秒）
const BLOCK_RECONCILE_TTL_MS = 5 * 60_000;

/**
 * 借用登录的行级 block 表。
 * 与存储行同语义：同键取较晚截止时间；过期自动忽略。
 */
export class LentCredentialBlockStore {
  // info 行 id → 作用域键 → block
  readonly #blocks = new Map<number, Map<string, LentCredentialBlock>>();

  // info 读取指定 provider 键/作用域下未过期的 block 截止时间
  block(id: number, providerKey: string, blockScope: string): number | undefined {
    const block = this.#blocks.get(id)?.get(`${providerKey}\u0000${blockScope}`);
    return block && block.blockedUntilMs > Date.now() ? block.blockedUntilMs : undefined;
  }

  // info 读取某行在某 provider 键下未过期的全部作用域 block
  scopes(id: number, providerKey: string): Map<string, number> {
    const nowMs = Date.now();
    const scopes = new Map<string, number>();
    for (const block of this.#blocks.get(id)?.values() ?? []) {
      if (block.providerKey === providerKey && block.blockedUntilMs > nowMs) {
        scopes.set(block.blockScope, block.blockedUntilMs);
      }
    }
    return scopes;
  }

  // info 读取某 block 可被实时用量提前解除的最早时间
  reconcileAfter(id: number, providerKey: string, blockScope: string): number | undefined {
    const block = this.#blocks.get(id)?.get(`${providerKey}\u0000${blockScope}`);
    return block && block.blockedUntilMs > Date.now() ? block.reconcileAfterMs : undefined;
  }

  // info 写入 block（同键取较晚截止时间）
  upsert(block: StoredLentBlock): void {
    const nowMs = Date.now();
    let blocks = this.#blocks.get(block.credentialId);
    if (!blocks) {
      blocks = new Map();
      this.#blocks.set(block.credentialId, blocks);
    }
    const key = `${block.providerKey}\u0000${block.blockScope}`;
    const held = blocks.get(key);
    blocks.set(key, {
      providerKey: block.providerKey,
      blockScope: block.blockScope,
      blockedUntilMs: Math.max(held?.blockedUntilMs ?? 0, block.blockedUntilMs),
      reconcileAfterMs: Math.min(block.blockedUntilMs, nowMs + BLOCK_RECONCILE_TTL_MS),
    });
  }

  // info 删除单个 block
  remove(id: number, providerKey: string, blockScope: string): void {
    const blocks = this.#blocks.get(id);
    blocks?.delete(`${providerKey}\u0000${blockScope}`);
    if (blocks?.size === 0) this.#blocks.delete(id);
  }

  // info 删除某行全部 block
  removeAll(id: number): void {
    this.#blocks.delete(id);
  }

  // info 清理过期 block
  clean(nowMs: number): void {
    for (const [id, blocks] of this.#blocks) {
      for (const [key, block] of blocks) {
        if (block.blockedUntilMs <= nowMs) blocks.delete(key);
      }
      if (blocks.size === 0) this.#blocks.delete(id);
    }
  }

  // info 列出指定行集合中未过期的 block
  list(ids: readonly number[]): StoredLentBlock[] {
    const nowMs = Date.now();
    const listed: StoredLentBlock[] = [];
    for (const id of ids) {
      for (const block of this.#blocks.get(id)?.values() ?? []) {
        if (block.blockedUntilMs <= nowMs) continue;
        listed.push({
          credentialId: id,
          providerKey: block.providerKey,
          blockScope: block.blockScope,
          blockedUntilMs: block.blockedUntilMs,
        });
      }
    }
    return listed;
  }
}
