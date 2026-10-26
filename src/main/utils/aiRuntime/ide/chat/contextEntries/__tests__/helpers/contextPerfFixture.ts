/**
 * 装配性能基线夹具（混合历史构造 + 稳定前缀复用器）
 *
 * 口径：
 * - 混合历史覆盖近期装配路径：结构化块（工具对）、压缩卡折叠、分支投影、预算裁剪占位；
 * - 内容按序号唯一（估算内容指纹不互撞），文本密度与真实长会话同量级；
 * - 压缩锚点单调推进（贴近真实压缩时序），分支锚点指向尾部消息（保留全部既有项）。
 */
import type { ModelMessage } from 'ai';
import { entryIdAt, initEntryLedger } from '../../sendPathWiring';
import { computeStablePrefix } from '../../stablePrefix';
import {
  createStablePrefixTurnReuser,
  type StablePrefixTurnRebuildCallbacks,
  type StablePrefixTurnReuseRequest,
  type StablePrefixTurnReuser,
} from '../../stablePrefixTurnReuse';
import { CONTEXT_ENTRY_VERSION, type ContextEntry } from '../../types';

/** 固定起始时间戳（保证夹具可复现） */
const FIXED_NOW = 1_700_000_000_000;

/** 压缩卡间距（每 150 条消息一张） */
const COMPACTION_SPACING = 150;

/** 分支卡间距（每 400 条消息一张） */
const BRANCH_SPACING = 400;

/** 预算裁剪目标数（末尾若干条消息正文替换为占位） */
export const TRIM_TARGET_COUNT = 3;

/**
 * 构造混合历史（文本轮 + 工具对，总条数精确等于 messageCount）
 *
 * @param messageCount 目标消息条数
 * @returns 模型消息序列
 */
export function makeMixedHistory(messageCount: number): ModelMessage[] {
  const messages: ModelMessage[] = [];
  let turn = 0;
  while (messages.length < messageCount) {
    const remaining = messageCount - messages.length;
    if (turn % 5 === 4 && remaining >= 2) {
      // 工具对：assistant 携带结构化调用块，tool 消息回放结构化结果块
      messages.push({
        role: 'assistant',
        content: [
          { type: 'text', text: `第 ${turn} 步决定读取文件：`.concat('分析'.repeat(40)) },
          {
            type: 'tool-call',
            toolCallId: `call_${turn}`,
            toolName: 'read_file',
            input: { path: `src/module_${turn}.ts` },
          },
        ],
      });
      messages.push({
        role: 'tool',
        content: [
          {
            type: 'tool-result',
            toolCallId: `call_${turn}`,
            toolName: 'read_file',
            output: { type: 'text', value: `第 ${turn} 步输出：`.concat('结果'.repeat(60)) },
          },
        ],
      });
    } else {
      // 文本轮：用户与助手交替，正文密度与真实长会话同量级
      messages.push({
        role: turn % 2 === 0 ? 'user' : 'assistant',
        content: `第 ${turn} 条消息：`.concat('内容'.repeat(120)),
      });
    }
    turn += 1;
  }
  return messages;
}

/**
 * 由混合历史构造条目账本（追加压缩卡 / 分支卡 / 预算裁剪）
 *
 * @param messageCount 目标消息条数
 * @returns 条目账本
 */
export function buildMixedEntries(messageCount: number): ContextEntry[] {
  const entries = initEntryLedger(makeMixedHistory(messageCount), FIXED_NOW);
  const messageTotal = entries.length;
  // 裁剪目标取末尾消息 id（位于全部压缩锚点之后，必在发送视图中存活）
  const trimTargets: string[] = [];
  for (let offset = 1; offset <= TRIM_TARGET_COUNT && offset <= messageTotal; offset += 1) {
    trimTargets.push(entryIdAt(entries, messageTotal - offset));
  }
  // 压缩卡：锚点单调推进，遮蔽锚点之前的消息
  for (let anchor = COMPACTION_SPACING; anchor < messageTotal; anchor += COMPACTION_SPACING) {
    entries.push({
      id: `c_${anchor}`,
      parentId: null,
      timestamp: FIXED_NOW + anchor,
      version: CONTEXT_ENTRY_VERSION,
      kind: 'compaction',
      summary: `压缩摘要（前 ${anchor} 条）：`.concat('摘要'.repeat(60)),
      firstKeptEntryId: entryIdAt(entries, anchor),
      tokensBefore: 1000 + anchor,
      tokensAfter: 600 + anchor,
    });
  }
  // 分支卡：parentId 指向尾部消息（锚点命中，保留全部既有项，生成卡片）
  for (let anchor = BRANCH_SPACING; anchor < messageTotal; anchor += BRANCH_SPACING) {
    entries.push({
      id: `b_${anchor}`,
      parentId: entryIdAt(entries, messageTotal - 1),
      timestamp: FIXED_NOW + anchor,
      version: CONTEXT_ENTRY_VERSION,
      kind: 'branch_summary',
      summary: `分支摘要 ${anchor}：`.concat('说明'.repeat(40)),
    });
  }
  // 预算裁剪：末尾消息正文替换为占位（只换正文，不丢消息）
  entries.push({
    id: 't_tail',
    parentId: null,
    timestamp: FIXED_NOW + messageTotal,
    version: CONTEXT_ENTRY_VERSION,
    kind: 'budget_trim',
    targetTokens: 8000,
    freedTokens: 600,
    trimmedEntryIds: trimTargets,
    placeholder: '（早期工具输出已按预算裁剪）',
  });
  return entries;
}

/**
 * 预期压缩卡数量（与夹具间距口径一致，供测试断言）
 *
 * @param messageCount 消息条数
 * @returns 压缩卡数量
 */
export function expectedCompactionCount(messageCount: number): number {
  let count = 0;
  for (let anchor = COMPACTION_SPACING; anchor < messageCount; anchor += COMPACTION_SPACING) {
    count += 1;
  }
  return count;
}

/**
 * 消息条目文本投影（估算入参口径：角色 + 正文）
 *
 * @param entries 条目账本
 * @returns 文本条目序列
 */
export function messageTextItems(entries: readonly ContextEntry[]): Array<{ role: string; content: string }> {
  const items: Array<{ role: string; content: string }> = [];
  for (const entry of entries) {
    if (entry.kind === 'message' || entry.kind === 'custom_message') {
      items.push({ role: entry.role, content: entry.content });
    }
  }
  return items;
}

/** 稳定前缀复用夹具（复用器 + 固定请求 + 现算回调） */
export interface PrefixReuseFixture {
  /** 轮次复用器 */
  reuser: StablePrefixTurnReuser;
  /** 复用请求（固定作用域与身份） */
  request: StablePrefixTurnReuseRequest;
  /** 现算回调（未命中时执行） */
  callbacks: StablePrefixTurnRebuildCallbacks;
}

/**
 * 构造稳定前缀复用夹具（KB 级 system + 10 个带 schema 工具）
 *
 * @returns 复用夹具
 */
export function createPrefixReuseFixture(): PrefixReuseFixture {
  // 代表性 system 正文（KB 级，覆盖前缀字节序列化成本）
  const system = '你是编码助手，遵循仓库规范。'.concat('规范条目。'.repeat(200));
  // 代表性工具定义（名称 + 描述 + JSON Schema）
  const tools: unknown[] = Array.from({ length: 10 }, (_, index) => ({
    name: `tool_${index}`,
    description: `工具 ${index}：读取或写入工作区文件。`.concat('说明'.repeat(20)),
    inputSchema: {
      type: 'object',
      properties: {
        path: { type: 'string', description: '相对路径' },
        content: { type: 'string', description: '内容' },
      },
      required: ['path'],
    },
  }));
  const reuser = createStablePrefixTurnReuser();
  return {
    reuser,
    request: { scope: 'perf|gpt-4o', system, tools },
    callbacks: {
      buildPrefix: (input) => computeStablePrefix({ system: input.system, tools: [...input.tools] }),
      buildCompaction: () => ({ system, tools }),
    },
  };
}
