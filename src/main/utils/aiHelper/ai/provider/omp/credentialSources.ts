// info 借用/外部托管 OAuth 登录的内存登记处（CredentialSources）
// info 外部源借出的登录只在本进程内存中存在：不落盘、不发远端、不由本进程刷新；
// info 临近过期或被拒时回源 fetch 重取；回源任何失败只临时 block，绝不 disable。

import type { OmpOAuthCredential } from './credentialGate';
import {
  type CredentialSource,
  type LentCredentialRow,
  type LentOAuthCredential,
  type SourcedCredential,
  type StoredLentBlock,
  LENT_REFRESH_SENTINEL,
} from './credentialSourceTypes';
import { credentialDataMatches } from './credentialSourceUtils';
import { LentCredentialBlockStore } from './lentCredentialBlocks';
import {
  type LendLender,
  mergeLentListing,
  refetchLentCredential,
} from './credentialSourceLending';

// info 默认重新列举间隔（毫秒）
const DEFAULT_POLL_MS = 60_000;

// info 单个 provider 的外部源及其借出的登录
interface Lender extends LendLender {
  // info 生命周期取消信号
  readonly abort: AbortController;
  // info 重新列举定时器
  timer: ReturnType<typeof setInterval> | undefined;
  // info 进行中的列举（避免并发重入）
  listing: Promise<void> | undefined;
}

/**
 * 各 provider 的外部源及其借出的登录登记处。
 * 与存储行同等地参与选择/轮转/限流，但一切状态仅在本进程内存。
 */
export class CredentialSources {
  // info provider → 外部源
  readonly #lenders = new Map<string, Lender>();
  // info 行 id → 登录行
  readonly #rows = new Map<number, LentCredentialRow>();
  // info 借用行 block 表
  readonly #blocks = new LentCredentialBlockStore();
  // info 变更订阅者
  readonly #listeners = new Set<() => void>();
  // info 是否已关闭
  #closed = false;

  // info 登记（替换）provider 的外部源
  set(provider: string, source: CredentialSource): void {
    if (this.#closed) return;
    const dropped = this.#drop(provider);
    const lender: Lender = {
      provider,
      source,
      abort: new AbortController(),
      rows: new Map(),
      timer: undefined,
      listing: undefined,
    };
    this.#lenders.set(provider, lender);
    const timer = setInterval(() => void this.#list(lender), source.pollMs ?? DEFAULT_POLL_MS);
    (timer as unknown as { unref?: () => void }).unref?.();
    lender.timer = timer;
    if (dropped) this.#emit();
    void this.#list(lender);
  }

  // info 撤回 provider 的外部源及其借出的登录
  remove(provider: string): void {
    if (this.#drop(provider)) this.#emit();
  }

  // info 立即重列全部外部源
  async sync(): Promise<void> {
    await Promise.all(Array.from(this.#lenders.values(), (lender) => this.#list(lender)));
  }

  // info 订阅借用登录变化，返回退订函数
  onChange(listener: () => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  // info 停止全部外部源；登录保持可读但不再变化
  close(): void {
    this.#closed = true;
    for (const lender of this.#lenders.values()) {
      clearInterval(lender.timer);
      lender.abort.abort();
    }
    this.#listeners.clear();
  }

  // info 已登记外部源的 provider
  providers(): IterableIterator<string> {
    return this.#lenders.keys();
  }

  // info provider 未退役的借用登录（列举顺序）
  active(provider: string): LentCredentialRow[] {
    const rows: LentCredentialRow[] = [];
    for (const row of this.#lenders.get(provider)?.rows.values() ?? []) {
      if (row.retired === undefined) rows.push(row);
    }
    return rows;
  }

  // info access 是否属于 provider 某条借用登录
  lends(provider: string, access: string): boolean {
    for (const row of this.#lenders.get(provider)?.rows.values() ?? []) {
      if (row.credential.accessToken === access) return true;
    }
    return false;
  }

  // info 保存借用行刷新后的令牌（永不持有真实 refresh token）
  update(id: number, credential: LentOAuthCredential): void {
    const row = this.#rows.get(id);
    if (row) row.credential = { ...credential, refreshToken: LENT_REFRESH_SENTINEL };
  }

  // info 对行当前值做 compare-and-set 后更新
  updateIfMatches(id: number, expectedData: string, credential: LentOAuthCredential): boolean {
    const row = this.#rows.get(id);
    if (!row || !credentialDataMatches(row.provider, row.credential, expectedData)) return false;
    this.update(id, credential);
    return true;
  }

  // info 退役（隐藏）借用行直到源借出新令牌；已隐藏/不存在返回 false
  retire(id: number): boolean {
    const row = this.#rows.get(id);
    if (!row || row.retired !== undefined) return false;
    row.retired = row.credential.accessToken;
    return true;
  }

  // info 对行当前值做 compare-and-set 后退役
  retireIfMatches(id: number, expectedData: string): boolean {
    const row = this.#rows.get(id);
    if (!row || !credentialDataMatches(row.provider, row.credential, expectedData)) return false;
    return this.retire(id);
  }

  // info 退役 provider 全部借用行（登出）
  retireAll(provider: string): void {
    for (const row of this.#lenders.get(provider)?.rows.values() ?? []) {
      row.retired ??= row.credential.accessToken;
    }
  }

  // info 以源 fetch 替代刷新：返回源当前令牌，失败抛临时错误
  refetch(
    provider: string,
    id: number,
    attempted: OmpOAuthCredential,
    signal?: AbortSignal,
  ): Promise<LentOAuthCredential> {
    return refetchLentCredential({
      provider,
      id,
      attempted,
      ...(signal ? { signal } : {}),
      rows: this.#rows,
      lenders: this.#lenders,
      emit: () => this.#emit(),
    });
  }

  // info 读取指定作用域未过期的 block 截止时间
  block(id: number, providerKey: string, blockScope: string): number | undefined {
    return this.#blocks.block(id, providerKey, blockScope);
  }

  // info 读取某 provider 键下未过期的全部作用域 block
  blockScopes(id: number, providerKey: string): Map<string, number> {
    return this.#blocks.scopes(id, providerKey);
  }

  // info 读取 block 可被实时用量提前解除的最早时间
  blockReconcileAfter(id: number, providerKey: string, blockScope: string): number | undefined {
    return this.#blocks.reconcileAfter(id, providerKey, blockScope);
  }

  // info 写入 block
  upsertBlock(block: StoredLentBlock): void {
    this.#blocks.upsert(block);
  }

  // info 删除单个 block
  deleteBlock(id: number, providerKey: string, blockScope: string): void {
    this.#blocks.remove(id, providerKey, blockScope);
  }

  // info 删除某行全部 block
  deleteBlocks(id: number): void {
    this.#blocks.removeAll(id);
  }

  // info 清理过期 block
  cleanBlocks(nowMs: number): void {
    this.#blocks.clean(nowMs);
  }

  // info 列出指定行集合中未过期的 block
  listBlocks(ids: readonly number[]): StoredLentBlock[] {
    return this.#blocks.list(ids);
  }

  // info 停止 provider 的外部源并遗忘其登录；block 按 id 独立存活
  #drop(provider: string): boolean {
    const lender = this.#lenders.get(provider);
    if (!lender) return false;
    this.#lenders.delete(provider);
    clearInterval(lender.timer);
    lender.abort.abort();
    for (const row of lender.rows.values()) this.#rows.delete(row.id);
    return lender.rows.size > 0;
  }

  // info 单次列举；列举失败时保留先前借出的登录
  #list(lender: Lender): Promise<void> {
    lender.listing ??= (async () => {
      let listed: SourcedCredential[];
      try {
        listed = await lender.source.list(lender.abort.signal);
      } catch {
        return;
      }
      if (this.#lenders.get(lender.provider) === lender && mergeLentListing(lender, listed, this.#rows)) {
        this.#emit();
      }
    })().finally(() => {
      lender.listing = undefined;
    });
    return lender.listing;
  }

  // info 通知全部订阅者
  #emit(): void {
    for (const listener of Array.from(this.#listeners)) {
      listener();
    }
  }
}

