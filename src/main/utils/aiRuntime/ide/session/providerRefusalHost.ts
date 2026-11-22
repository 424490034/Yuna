/**
 * providerRefusalHost — 拒绝标记的会话落盘宿主
 *
 * 仅真实内容拒绝写入 custom 条目；限流、鉴权、余额与未知错误不落标记，
 * 避免普通失败污染会话历史并被误当作拒绝跳过回放。
 */

import {
  buildProviderRefusalRecord,
  type ProviderRefusalRecordInput,
} from './providerRefusalRecordCore';
import { appendCustomEntry, type SessionThreadMeta } from './sessionStoreCore';

/** 追加拒绝标记的输入 */
export interface AppendProviderRefusalInput extends ProviderRefusalRecordInput {
  /** 会话存储根 */
  root: string;
  /** 线程元数据 */
  meta: SessionThreadMeta;
  /** 线程 id */
  threadId: string;
  /** 显式父条目 id */
  parentId?: string | null;
  /** 时间戳注入（测试用） */
  now?: () => number;
}

/**
 * 追加会话拒绝标记。
 * @param input 存储位置与失败上下文
 * @returns 写入结果；非拒绝返回 null 且不写盘
 */
export async function appendProviderRefusalMark(
  input: AppendProviderRefusalInput,
): Promise<{ id: string; parentId: string | null; ok: boolean } | null> {
  const timestamp = input.timestamp ?? (input.now ? input.now() : Date.now());
  const record = buildProviderRefusalRecord({ ...input, timestamp });
  if (!record) {
    return null;
  }
  return appendCustomEntry({
    root: input.root,
    meta: input.meta,
    threadId: input.threadId,
    data: record,
    ...(input.parentId !== undefined ? { parentId: input.parentId } : {}),
    ...(input.now ? { now: input.now } : {}),
  });
}
