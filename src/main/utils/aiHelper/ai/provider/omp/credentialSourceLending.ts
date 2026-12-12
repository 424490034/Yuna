// info 借用登录的列举合并与回源重取（纯逻辑，便于单测）

import {
  type CredentialSource,
  type LentCredentialRow,
  type LentOAuthCredential,
  type SourcedCredential,
  type SourcedOAuthCredential,
} from './credentialSourceTypes';
import { lentId, lendCredential, lentUnavailable, ompCredentialEquals } from './credentialSourceUtils';

// info 列举所需的最小 provider 源视图
export interface LendLender {
  // info 所属 provider
  readonly provider: string;
  // info 外部源
  readonly source: CredentialSource;
  // info key → 登录行（按列举顺序）
  readonly rows: Map<string, LentCredentialRow>;
}

// info 回源重取入参
export interface RefetchLentInput {
  // info 目标 provider
  provider: string;
  // info 借用行 id
  id: number;
  // info 本次尝试使用的旧令牌
  attempted: { accessToken?: string };
  // info 取消信号
  signal?: AbortSignal;
  // info 全部借用行索引
  rows: Map<number, LentCredentialRow>;
  // info 全部源索引
  lenders: Map<string, LendLender>;
  // info 变更通知
  emit: () => void;
}

// info 采纳一次列举；返回池可见内容是否变化
export function mergeLentListing(
  lender: LendLender,
  listed: readonly SourcedCredential[],
  allRows: Map<number, LentCredentialRow>,
): boolean {
  const seen = new Set<string>();
  let changed = false;
  for (const entry of listed) {
    const credential = lendCredential(entry.credential);
    if (!credential || !entry.key) continue;
    seen.add(entry.key);
    const row = lender.rows.get(entry.key);
    if (!row) {
      const id = lentId(lender.provider, entry.key);
      if (allRows.has(id)) continue;
      const added: LentCredentialRow = {
        id,
        provider: lender.provider,
        key: entry.key,
        credential,
        retired: undefined,
      };
      lender.rows.set(entry.key, added);
      allRows.set(id, added);
      changed = true;
      continue;
    }
    if (
      (credential.expiresAt ?? 0) >= (row.credential.expiresAt ?? 0) &&
      !ompCredentialEquals(row.credential, credential)
    ) {
      row.credential = credential;
      changed = true;
    }
    if (row.retired !== undefined && row.retired !== row.credential.accessToken) {
      row.retired = undefined;
      changed = true;
    }
  }
  for (const [key, row] of lender.rows) {
    if (seen.has(key)) continue;
    lender.rows.delete(key);
    allRows.delete(row.id);
    changed = true;
  }
  return changed;
}

/**
 * 以源 fetch 替代刷新：返回源当前令牌。
 * 源失败、停止借出、无更新令牌或令牌已过期，一律抛临时错误（block 而非 disable）。
 */
export async function refetchLentCredential(input: RefetchLentInput): Promise<LentOAuthCredential> {
  const { provider, id, attempted, signal, rows, lenders, emit } = input;
  const row = rows.get(id);
  const lender = row && lenders.get(row.provider);
  if (!row || !lender || row.provider !== provider) throw lentUnavailable(provider, 'it is no longer lent');
  let fetched: SourcedOAuthCredential | null;
  try {
    fetched = await lender.source.fetch(row.key, signal);
  } catch (error) {
    if (signal?.aborted) throw error;
    throw lentUnavailable(provider, `its source failed: ${String(error)}`, error);
  }
  if (fetched === null) {
    if (lender.rows.get(row.key) === row) {
      lender.rows.delete(row.key);
      rows.delete(id);
      emit();
    }
    throw lentUnavailable(provider, 'its source no longer lends it');
  }
  const credential = lendCredential(fetched);
  if (!credential) throw lentUnavailable(provider, 'its source returned no usable token');
  if (credential.accessToken === attempted.accessToken) throw lentUnavailable(provider, 'its source holds no newer token');
  if ((credential.expiresAt ?? 0) <= Date.now()) throw lentUnavailable(provider, "its source's token has expired");
  return credential;
}
