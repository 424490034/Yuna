// info 存储覆盖层（SourcedCredentialStore）：在基础凭据存储之上叠加借用登录
// info 借用行只在本进程内存；不落基础存储、不发远端、不由本进程刷新，用量本机探测

import type { OmpOAuthCredential } from './credentialGate';
import {
  type CredentialSource,
  type LentOAuthCredential,
  type StoredLentBlock,
} from './credentialSourceTypes';
import { CredentialSources } from './credentialSources';
import {
  isLentId,
  resolveCredentialIdentityKey,
} from './credentialSourceUtils';

// info 存储行持有凭据（可携带身份键用于与借用行去重）
export type StoredOmpCredential = {
  // info 行 id
  id: number;
  // info 所属 provider
  provider: string;
  // info 凭据
  credential: LentOAuthCredential;
  // info 禁用原因（null 表示启用）
  disabledCause: string | null;
};

// info 基础凭据存储契约（下游实现方可为本地配置/DB/加密存储）
export interface OmpCredentialStore {
  // info 列出存储行
  listAuthCredentials(provider?: string): StoredOmpCredential[];
  // info 更新存储行
  updateAuthCredential(id: number, credential: LentOAuthCredential): void;
  // info 删除（禁用）存储行
  deleteAuthCredential(id: number, disabledCause: string): Promise<boolean>;
  // info 对存储行做 compare-and-set 后禁用
  tryDisableAuthCredentialIfMatches(id: number, expectedData: string, disabledCause: string): boolean;
  // info 删除 provider 全部存储行
  deleteAuthCredentials(provider: string, disabledCause: string): Promise<void>;
  // info 刷新存储行（缺省表示由本机直连铸造）
  refreshOAuthCredential?(
    provider: string,
    id: number,
    credential: OmpOAuthCredential,
    signal?: AbortSignal,
  ): Promise<OmpOAuthCredential>;
  // info 刷新是否在本进程铸造令牌
  refreshMintsLocally?(id: number): boolean;
  // info 上游用量钩子是否覆盖该凭据
  coversUsage?(provider: string, credential: OmpOAuthCredential): boolean;
  // info 读取存储行 block
  getCredentialBlock?(id: number, providerKey: string, blockScope: string): number | undefined;
  // info 读取存储行 block 作用域
  getCredentialBlockScopes?(id: number, providerKey: string): Map<string, number>;
  // info 读取存储行 block 可提前解除时间
  getCredentialBlockReconcileAfter?(id: number, providerKey: string, blockScope: string): number | undefined;
  // info 写入存储行 block
  upsertCredentialBlock?(block: StoredLentBlock): void;
  // info 删除单个存储行 block
  deleteCredentialBlock?(id: number, providerKey: string, blockScope: string): void;
  // info 删除某行全部 block
  deleteCredentialBlocks?(id: number): void;
  // info 清理过期 block
  cleanExpiredCredentialBlocks?(nowMs: number): void;
  // info 列出存储行 block
  listCredentialBlocks?(ids: readonly number[]): StoredLentBlock[];
  // info 关闭存储
  close?(): void;
}

// info 判断存储是否实现可选钩子
function has<K extends keyof OmpCredentialStore>(
  store: OmpCredentialStore,
  key: K,
): store is OmpCredentialStore & Required<Pick<OmpCredentialStore, K>> {
  return typeof store[key] === 'function';
}

/**
 * 把借用登录叠加到基础存储之上。
 * 选择/轮转/block/用量把借用行视同存储行，但写入、禁用、block 只留在内存。
 */
export class SourcedCredentialStore implements OmpCredentialStore {
  // info 基础存储
  readonly #base: OmpCredentialStore;
  // info 借用登录登记处
  readonly #sources: CredentialSources;

  // info 透传基础存储的 block 钩子（仅当基础存储具备）
  readonly getCredentialBlock?: OmpCredentialStore['getCredentialBlock'];
  readonly getCredentialBlockScopes?: OmpCredentialStore['getCredentialBlockScopes'];
  readonly getCredentialBlockReconcileAfter?: OmpCredentialStore['getCredentialBlockReconcileAfter'];
  readonly upsertCredentialBlock?: OmpCredentialStore['upsertCredentialBlock'];
  readonly deleteCredentialBlock?: OmpCredentialStore['deleteCredentialBlock'];
  readonly deleteCredentialBlocks?: OmpCredentialStore['deleteCredentialBlocks'];
  readonly cleanExpiredCredentialBlocks?: OmpCredentialStore['cleanExpiredCredentialBlocks'];
  readonly listCredentialBlocks?: OmpCredentialStore['listCredentialBlocks'];

  constructor(base: OmpCredentialStore, sources: CredentialSources) {
    this.#base = base;
    this.#sources = sources;
    // info 透传只在基础存储具备时存在；block 钩子混合放行基础行与借用行
    if (has(base, 'getCredentialBlock')) {
      this.getCredentialBlock = (id, providerKey, scope) =>
        isLentId(id) ? sources.block(id, providerKey, scope) : base.getCredentialBlock(id, providerKey, scope);
    }
    if (has(base, 'getCredentialBlockScopes')) {
      this.getCredentialBlockScopes = (id, providerKey) =>
        isLentId(id) ? sources.blockScopes(id, providerKey) : base.getCredentialBlockScopes(id, providerKey);
    }
    if (has(base, 'getCredentialBlockReconcileAfter')) {
      this.getCredentialBlockReconcileAfter = (id, providerKey, scope) =>
        isLentId(id)
          ? sources.blockReconcileAfter(id, providerKey, scope)
          : base.getCredentialBlockReconcileAfter(id, providerKey, scope);
    }
    if (has(base, 'upsertCredentialBlock')) {
      this.upsertCredentialBlock = (block) =>
        isLentId(block.credentialId) ? sources.upsertBlock(block) : base.upsertCredentialBlock(block);
    }
    if (has(base, 'deleteCredentialBlock')) {
      this.deleteCredentialBlock = (id, providerKey, scope) =>
        isLentId(id) ? sources.deleteBlock(id, providerKey, scope) : base.deleteCredentialBlock(id, providerKey, scope);
    }
    if (has(base, 'deleteCredentialBlocks')) {
      this.deleteCredentialBlocks = (id) => (isLentId(id) ? sources.deleteBlocks(id) : base.deleteCredentialBlocks(id));
    }
    if (has(base, 'cleanExpiredCredentialBlocks')) {
      this.cleanExpiredCredentialBlocks = (nowMs) => {
        base.cleanExpiredCredentialBlocks(nowMs);
        sources.cleanBlocks(nowMs);
      };
    }
    if (has(base, 'listCredentialBlocks')) {
      this.listCredentialBlocks = (ids) => {
        const lent = ids.filter(isLentId);
        if (lent.length === 0) return base.listCredentialBlocks(ids);
        return [...base.listCredentialBlocks(ids.filter((id) => !isLentId(id))), ...sources.listBlocks(lent)];
      };
    }
  }

  // info 登记 provider 的外部源（<setSource> 语义）
  setSource(provider: string, source: CredentialSource): void {
    this.#sources.set(provider, source);
  }

  // info 撤回 provider 的外部源及其借出的登录
  removeSource(provider: string): void {
    this.#sources.remove(provider);
  }

  // info 关闭基础存储（借用源由登记处独立生命周期管理）
  close(): void {
    this.#base.close?.();
  }

  // info 列出存储行 + 未退役且不与存储账户同身份的借用行
  listAuthCredentials(provider?: string): StoredOmpCredential[] {
    return this.#withLent(this.#base.listAuthCredentials(provider), provider);
  }

  // info 更新：借用行走内存，存储行走基础存储
  updateAuthCredential(id: number, credential: LentOAuthCredential): void {
    if (isLentId(id)) this.#sources.update(id, credential);
    else this.#base.updateAuthCredential(id, credential);
  }

  // info 删除（禁用）：借用行仅退役隐藏，绝不写基础存储
  async deleteAuthCredential(id: number, disabledCause: string): Promise<boolean> {
    return isLentId(id) ? this.#sources.retire(id) : this.#base.deleteAuthCredential(id, disabledCause);
  }

  // info compare-and-set 禁用：借用行仅退役，不 disable
  tryDisableAuthCredentialIfMatches(id: number, expectedData: string, disabledCause: string): boolean {
    return isLentId(id)
      ? this.#sources.retireIfMatches(id, expectedData)
      : this.#base.tryDisableAuthCredentialIfMatches(id, expectedData, disabledCause);
  }

  // info 登出：禁用存储行并隐藏借用行直到源借出新令牌
  async deleteAuthCredentials(provider: string, disabledCause: string): Promise<void> {
    await this.#base.deleteAuthCredentials(provider, disabledCause);
    this.#sources.retireAll(provider);
  }

  // info 刷新：借用行回源 fetch 重取，存储行走基础存储
  refreshOAuthCredential(
    provider: string,
    id: number,
    credential: OmpOAuthCredential,
    signal?: AbortSignal,
  ): Promise<OmpOAuthCredential> {
    if (isLentId(id)) return this.#sources.refetch(provider, id, credential, signal);
    if (!this.#base.refreshOAuthCredential) {
      return Promise.reject(new Error(`Base credential store cannot refresh ${provider}`));
    }
    return this.#base.refreshOAuthCredential(provider, id, credential, signal);
  }

  // info 用量覆盖：借用行恒为 false（本机探测，绝不匹配远端 broker 报告）
  coversUsage(provider: string, credential: OmpOAuthCredential): boolean {
    if (this.#sources.lends(provider, credential.accessToken ?? '')) return false;
    return this.#base.coversUsage?.(provider, credential) ?? true;
  }

  // info 借用行永不由本进程铸造令牌
  refreshMintsLocally(id: number): boolean {
    if (isLentId(id)) return false;
    return this.#base.refreshOAuthCredential === undefined || this.#base.refreshMintsLocally?.(id) === true;
  }

  // info 追加 provider 借用行，剔除与存储账户同身份者（避免重复剪枝删掉存储行）
  #withLent(rows: StoredOmpCredential[], provider: string | undefined): StoredOmpCredential[] {
    let lent: StoredOmpCredential[] | undefined;
    const providers = provider === undefined ? Array.from(this.#sources.providers()) : [provider];
    for (const lentProvider of providers) {
      const active = this.#sources.active(lentProvider);
      if (active.length === 0) continue;
      const held = new Set<string>();
      for (const row of rows) {
        if (row.provider !== lentProvider) continue;
        const identity = resolveCredentialIdentityKey(lentProvider, row.credential);
        if (identity) held.add(identity);
      }
      for (const row of active) {
        const identity = resolveCredentialIdentityKey(lentProvider, row.credential);
        if (identity) {
          if (held.has(identity)) continue;
          held.add(identity);
        }
        (lent ??= []).push({ id: row.id, provider: lentProvider, credential: row.credential, disabledCause: null });
      }
    }
    return lent ? [...rows, ...lent] : rows;
  }
}
