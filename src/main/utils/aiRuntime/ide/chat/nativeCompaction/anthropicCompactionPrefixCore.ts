/**
 * 原生压缩前缀切分与签名回放
 *
 * 口径：
 * - 把常规轮请求拆成 `system` / `tools` / `history` / `thinking` 四段，
 *   保证压缩请求与真实发送**逐字段同源**（不做任何重排或补字段）；
 * - 签名块按**字节原样**存储与回放，禁止字符串归一化（归一化会导致服务端校验失败）；
 * - 签名缺失的压缩块判失败，由调用方回退本地摘要。
 */

/** 消息最小形状（按类型块判别） */
export interface PrefixMessage {
  /** 角色 */
  role?: string;
  /** 正文（字符串或内容块） */
  content?: unknown;
}

/** 切分结果 */
export interface CompactionPrefixSplit {
  /** 系统提示 */
  system?: string;
  /** 工具定义 */
  tools: unknown[];
  /** 历史消息（不含思考块） */
  history: PrefixMessage[];
  /** 思考块（按出现顺序） */
  thinking: unknown[];
}

/** 判定内容块是否为思考块 */
function isThinkingBlock(block: unknown): boolean {
  if (!block || typeof block !== 'object') {
    return false;
  }
  const type = (block as { type?: unknown }).type;
  return type === 'thinking' || type === 'redacted_thinking' || type === 'reasoning';
}

/**
 * 切分压缩前缀
 *
 * @param input 常规轮请求要素
 * @returns 四段切分结果（历史顺序不变）
 */
export function splitCompactionPrefix(input: {
  system?: string;
  tools?: readonly unknown[];
  messages: readonly PrefixMessage[];
}): CompactionPrefixSplit {
  const thinking: unknown[] = [];
  const history: PrefixMessage[] = [];
  for (const message of input.messages) {
    if (typeof message.content === 'string' || !Array.isArray(message.content)) {
      history.push(message);
      continue;
    }
    const blocks = message.content as unknown[];
    const kept: unknown[] = [];
    for (const block of blocks) {
      if (isThinkingBlock(block)) {
        thinking.push(block);
        continue;
      }
      kept.push(block);
    }
    history.push({ ...message, content: kept });
  }
  return {
    ...(input.system ? { system: input.system } : {}),
    tools: [...(input.tools ?? [])],
    history,
    thinking,
  };
}

/** 签名块 */
export interface SignedBlock {
  /** 正文 */
  text?: string;
  /** 签名 */
  signature?: string;
  /** 原始载荷（按字节保留） */
  raw?: unknown;
}

/** 回放结论 */
export interface SignatureReplayResult {
  /** 是否可回放 */
  ok: boolean;
  /** 回放块（原样） */
  blocks: SignedBlock[];
  /** 失败原因 */
  reason?: 'missing-signature';
  /** 说明 */
  message: string;
}

/**
 * 校验并原样回放签名块
 *
 * @param blocks 签名块序列
 * @returns 回放结论
 */
export function replaySignedBlocks(blocks: readonly SignedBlock[]): SignatureReplayResult {
  for (const block of blocks) {
    if (!block.signature) {
      return {
        ok: false,
        blocks: [...blocks],
        reason: 'missing-signature',
        message: '签名块缺少签名，无法原样回放',
      };
    }
  }
  return { ok: true, blocks: [...blocks], message: '签名块可原样回放' };
}

/**
 * 断言回放字节未被归一化
 *
 * @param original 原始文本
 * @param replayed 回放文本
 * @returns 是否逐字节相同
 */
export function isByteIdentical(original: string, replayed: string): boolean {
  if (original.length !== replayed.length) {
    return false;
  }
  for (let index = 0; index < original.length; index += 1) {
    if (original.charCodeAt(index) !== replayed.charCodeAt(index)) {
      return false;
    }
  }
  return true;
}
