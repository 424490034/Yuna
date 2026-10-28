/**
 * credentialPinCore — 会话钉账户纯核心（洋葱圈 Core 层）
 *
 * 口径：
 * - provider 侧 prompt cache 按账户计费，换账户等于全量缓存重写——本轮服务的
 *   OAuth 账户以钉记录形式随会话保存，恢复/续聊时优先钉回同账户（进程内粘性的跨会话版）；
 * - 钉账户失效（被移出池）或冷却时优雅解钉，回退鉴权池既有选择规则；
 * - 旧会话无钉记录字段时按未钉处理，行为与现状完全一致；
 * - 提供禁用开关位（环境变量或显式入参），关闭后读写均为空操作。
 */

import type { AuthPool, AuthSelection } from './authPoolCore';

/** 钉账户记录（账户 id + 钉住时间） */
export interface CredentialPinRecord {
  /** 钉住的账户 id（鉴权池内注册 id） */
  accountId: string;
  /** 钉住时间（毫秒时间戳） */
  pinnedAt: number;
}

/** 钉账户存储（读写适配：默认进程内实现，可注入持久化实现升级为跨重启恢复） */
export interface CredentialPinStore {
  /** 读取会话钉记录（无记录返回 undefined；实现需自防御损坏数据） */
  load(threadId: string): CredentialPinRecord | undefined;
  /** 写入/清除（undefined 为清除）会话钉记录 */
  save(threadId: string, record: CredentialPinRecord | undefined): void;
}

/** 钉账户解析结论（池选择结论 + 钉状态） */
export interface CredentialPinResolution {
  /** 鉴权池选择结论（透传） */
  selection: AuthSelection;
  /** 解析后仍生效的钉账户 id（未钉或已解钉时缺省） */
  pinnedAccountId?: string;
  /** 本次是否发生解钉（钉账户失效/冷却回退） */
  unpinned: boolean;
}

/** 禁用开关环境变量（真值时全局关闭钉账户行为） */
export const CREDENTIAL_PIN_DISABLE_ENV = 'YUAN_DISABLE_CREDENTIAL_PIN';

/**
 * 解析钉账户开关：显式入参优先，缺省读环境变量（1/true/on/yes 视为关闭）
 *
 * @param explicit 显式开关（可注入，便于测试与调用方硬开关）
 * @returns 启用 true
 */
export function resolveCredentialPinEnabled(explicit?: boolean): boolean {
  if (explicit !== undefined) {
    return explicit;
  }
  const raw = (process.env[CREDENTIAL_PIN_DISABLE_ENV] ?? '').trim().toLowerCase();
  return !['1', 'true', 'on', 'yes'].includes(raw);
}

/**
 * 创建进程内钉账户存储（默认实现；跨重启持久化经同接口注入文件/会话字段适配器）
 *
 * @returns 钉账户存储
 */
export function createInMemoryCredentialPinStore(): CredentialPinStore {
  const pins = new Map<string, CredentialPinRecord>();
  return {
    /** 读取会话钉记录 */
    load(threadId: string): CredentialPinRecord | undefined {
      return pins.get(threadId);
    },
    /** 写入/清除会话钉记录 */
    save(threadId: string, record: CredentialPinRecord | undefined): void {
      if (record) {
        pins.set(threadId, record);
        return;
      }
      pins.delete(threadId);
    },
  };
}

/**
 * 钉住本轮服务的账户（开关关闭或账户 id 为空时空操作）
 *
 * @param store 钉账户存储
 * @param threadId 会话 id
 * @param accountId 本轮服务的账户 id
 * @param now 钉住时间（可注入，便于测试确定性）
 */
export function pinServedAccount(
  store: CredentialPinStore,
  threadId: string,
  accountId: string,
  now: number = Date.now(),
): void {
  if (!resolveCredentialPinEnabled() || !accountId) {
    return;
  }
  store.save(threadId, { accountId, pinnedAt: now });
}

/**
 * 解钉会话账户（优雅回退入口；开关关闭时仍执行清除以收敛状态）
 *
 * @param store 钉账户存储
 * @param threadId 会话 id
 */
export function unpinServedAccount(store: CredentialPinStore, threadId: string): void {
  store.save(threadId, undefined);
}

/**
 * 读取会话钉住的账户 id（旧会话无字段返回 undefined，调用方走现状路径）
 *
 * @param store 钉账户存储
 * @param threadId 会话 id
 * @returns 钉账户 id
 */
export function getPinnedAccount(store: CredentialPinStore, threadId: string): string | undefined {
  return store.load(threadId)?.accountId;
}

/**
 * 带钉账户的池选择解析：
 * 1. 开关关闭 → 现状池选择（与未接入钉账户时行为一致）；
 * 2. 无钉记录（旧会话）→ 现状池选择；
 * 3. 钉账户已移出池 → 快速解钉并回退池选择；
 * 4. 钉账户健康 → 亲和命中同账户（池粘性优先级保证），钉记录保持；
 * 5. 钉账户冷却/不可用 → 优雅解钉，回退池选择（含全冷却降级语义透传）。
 *
 * @param args 解析输入（池 / 存储 / 会话 id / 时间 / 显式开关）
 * @returns 解析结论（选择 + 钉状态）
 */
export function resolveWithCredentialPin(args: {
  pool: AuthPool;
  store: CredentialPinStore;
  threadId: string;
  now?: number;
  enabled?: boolean;
}): CredentialPinResolution {
  const { pool, store, threadId, now, enabled } = args;
  const selectInput = now === undefined ? {} : { now };
  if (!resolveCredentialPinEnabled(enabled)) {
    return { selection: pool.select(selectInput), unpinned: false };
  }
  // info 读取钉记录：存储实现异常按无钉记录兼容（旧会话/损坏数据不阻断选择）
  let record: CredentialPinRecord | undefined;
  try {
    record = store.load(threadId);
  } catch {
    record = undefined;
  }
  if (!record) {
    return { selection: pool.select(selectInput), unpinned: false };
  }
  // info 账户已移出池（登出/注销）：查询接口快速判定，立即解钉回退
  if (!pool.getAccount(record.accountId)) {
    unpinServedAccount(store, threadId);
    return { selection: pool.select(selectInput), unpinned: true };
  }
  // info 钉账户亲和选择：健康时池粘性直接命中；冷却时池侧绕开降级
  const selection = pool.select({ ...selectInput, affinityAccountId: record.accountId });
  // info 降级结论（全冷却强制选最早解冻）即使恰好返回钉账户也不视为亲和命中——
  // info 钉账户已不可用，保持解钉语义，下次解析按池规则重新收敛
  if (!selection.degraded && selection.accountId === record.accountId) {
    return { selection, pinnedAccountId: record.accountId, unpinned: false };
  }
  // info 钉账户不可用：优雅解钉回退（新服务账户由调用方在成功后重新钉住）
  unpinServedAccount(store, threadId);
  return { selection, unpinned: true };
}
