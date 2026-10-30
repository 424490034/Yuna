/**
 * credentialPinPersistence — 会话钉账户持久化存储适配器
 *
 * 口径：
 * - 实现 CredentialPinStore 读写接口，底层经独立 electron-store 单例落盘，
 *   钉住跨重启恢复（进程内实现升级为持久化实现的适配层）；
 * - 写入频次低（每轮成功一次），直写即可；
 * - 读取带形状校验兜底：非对象/缺字段/字段类型不符按无钉记录处理，脏数据不阻断选路；
 * - 写入失败静默：钉住丢失仅损失缓存亲和，不得阻断轮次收口路径。
 */

import type { CredentialPinRecord, CredentialPinStore } from './credentialPinCore';
import { getIdeCredentialPinStore } from './credentialPinStore';

/** 底层存储键（threadId）下钉记录的存储形状 */
interface PersistedPinRecord {
  accountId?: unknown;
  pinnedAt?: unknown;
}

/**
 * 校验底层读取值为合法钉记录（脏数据兜底：形状不符返回 undefined）
 *
 * @param value 底层存储原始值
 * @returns 合法钉记录（非法返回 undefined）
 */
function coercePersistedRecord(value: unknown): CredentialPinRecord | undefined {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return undefined;
  }
  const candidate = value as PersistedPinRecord;
  if (typeof candidate.accountId !== 'string' || candidate.accountId.length === 0) {
    return undefined;
  }
  if (typeof candidate.pinnedAt !== 'number' || !Number.isFinite(candidate.pinnedAt)) {
    return undefined;
  }
  return { accountId: candidate.accountId, pinnedAt: candidate.pinnedAt };
}

/**
 * 创建持久化钉账户存储（threadId→钉记录落盘，跨重启恢复）
 *
 * @returns 钉账户存储
 */
export function createPersistedCredentialPinStore(): CredentialPinStore {
  const store = getIdeCredentialPinStore();
  return {
    /** 读取会话钉记录（脏数据兜底为无钉记录） */
    load(threadId: string): CredentialPinRecord | undefined {
      try {
        return coercePersistedRecord(store.get(threadId));
      } catch {
        return undefined;
      }
    },
    /** 写入/清除（undefined 为清除）会话钉记录（写失败静默，不阻断调用方） */
    save(threadId: string, record: CredentialPinRecord | undefined): void {
      try {
        if (record) {
          store.set(threadId, record);
          return;
        }
        store.delete(threadId);
      } catch {
        /* 写入失败静默：钉住丢失仅损失缓存亲和，不影响轮次正确性 */
      }
    },
  };
}
