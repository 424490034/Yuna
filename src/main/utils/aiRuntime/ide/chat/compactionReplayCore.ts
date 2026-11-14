/**
 * 原生压缩签名回放
 *
 * 口径：持久化摘要携带签名时，作为 user 角色 compaction 块回放；
 * 仅同一模型、同一 provider 身份且工具修订号一致时回放，否则退化为普通摘要文本。
 */
import type { ModelMessage } from 'ai';

import { canReplayRemoteCompaction } from './nativeCompaction/remoteCompactionReplayCore';

/** 回放输入 */
export interface CompactionReplayInput {
  /** 摘要正文 */
  summary: string;
  /** 签名块（Anthropic signature / Responses encrypted_content） */
  signature?: string;
  /** 产生签名的模型 id */
  modelId?: string;
  /** 当前请求模型 id */
  currentModelId: string;
  /** 产生签名的工具修订号 */
  toolsRevision?: string;
  /** 当前工具修订号 */
  currentToolsRevision?: string;
  /** 当前协议 */
  apiProtocol?: string;
  /** 产生签名的压缩适配器协议（跨 provider 判定用；缺省取当前协议） */
  compactorApiProtocol?: string;
  /** 产生签名的压缩线路（缺省按 native 处理） */
  line?: 'native' | 'local-summary';
  /** 产生签名的 provider */
  provider?: string;
  /** 当前请求 provider */
  currentProvider?: string;
}

/**
 * 构造可回放的压缩消息
 *
 * @param input 回放输入
 * @returns compaction 消息；不满足回放条件返回 null
 */
export function buildCompactionReplayMessage(input: CompactionReplayInput): ModelMessage | null {
  if (input.apiProtocol !== 'anthropic-messages') {
    return null;
  }
  const signature = input.signature?.trim();
  if (!signature || !input.summary.trim()) {
    return null;
  }
  // info 模型切换或工具集变化后签名可能失效，直接退化为摘要文本
  if (input.modelId && input.modelId !== input.currentModelId) {
    return null;
  }
  if (
    input.toolsRevision &&
    input.currentToolsRevision &&
    input.toolsRevision !== input.currentToolsRevision
  ) {
    return null;
  }
  // info 跨 provider 判定：provider 绑定载荷只在同 provider + 同线路时回放
  if (
    input.provider &&
    input.currentProvider !== undefined &&
    !canReplayRemoteCompaction(
      {
        line: input.line ?? 'native',
        provider: input.provider,
        apiProtocol: input.compactorApiProtocol ?? input.apiProtocol,
      },
      { provider: input.currentProvider, apiProtocol: input.apiProtocol ?? '' },
    )
  ) {
    return null;
  }
  return {
    role: 'user',
    content: [
      {
        type: 'compaction',
        content: input.summary,
        signature,
      },
    ],
  } as unknown as ModelMessage;
}
