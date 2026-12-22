// src/main/utils/aiRuntime/ide/chat/structuredAssistantCore.ts
/**
 * Agent 助手消息的结构化持久化协议（主进程侧）：
 * 磁盘存 JSON（{_asyncAssistant:1, v:1, parts}），发 API 时由 chatHistoryReplayCore 展开为原生 tool 序列。
 * 协议字段与渲染层 agentStructuredMessage（及外部统一数据源）互通：
 * tool 块支持 resultStructured（多模态结构化结果：text/image/tool_reference）与
 * subParent/subDepth（嵌套子 agent 工具轨迹标记）。
 */

// info 落库载荷内工具结果截断（洋葱圈 Core 层；防单条载荷数百 KB 撑爆会话历史）
import {
  spillStructuredImage,
  truncateAssistantPayloadParts,
  type StructuredImageSpiller,
} from './assistantPayloadSpillCore';
// info 思考块定义/校验/落库预算/畸形急救（独立模块，本文件仅做载荷组装并再导出）
import {
  budgetReasoningBlocks,
  salvageReasoningBlocks,
  type AgentAssistantReasoningBlock,
} from './reasoningBlocksCore';
import {
  normalizeToolRenderDetails,
  stripToolRenderDetailsMarker,
  type ToolRenderDetails,
} from '../../../../../shared/ide/toolRenderDetails';
import { takeToolRenderDetails } from '../../../../../shared/ide/toolRenderDetailsChannel';

/** 结构化结果文本块 */
export type AgentToolResultTextBlock = { type: 'text'; text: string };

/** 结构化结果图片块（source 为 base64/url 来源描述） */
export type AgentToolResultImageBlock = { type: 'image'; source: Record<string, unknown> };

/** 结构化结果工具引用块 */
export type AgentToolResultReferenceBlock = { type: 'tool_reference'; tool_name: string };

/** 结构化工具结果内容块联合 */
export type AgentToolResultContentBlock =
  | AgentToolResultTextBlock
  | AgentToolResultImageBlock
  | AgentToolResultReferenceBlock;

/** 结构化工具结果内容（纯文本或块数组） */
export type AgentToolResultContent = string | AgentToolResultContentBlock[];

/** 工具结果附带的媒体展示元数据（可选） */
export type AgentToolMediaRef = {
  /** 媒体源文件绝对路径 */
  mediaPath?: string;
  /** 应展示的目标列表 */
  displayTargets?: string[];
};

/** 文本块 */
export type AgentAssistantTextPart = { type: 'text'; text: string; step?: number };

/** 工具块：一次工具调用与其结果（result 为空串且 success 为 false 表示中断未完成） */
export type AgentAssistantToolPart = {
  type: 'tool';
  toolUseId: string;
  name: string;
  args: Record<string, unknown>;
  result: string;
  /** 多模态结构化结果，与文本 result 并存 */
  resultStructured?: AgentToolResultContent;
  /** 媒体源文件绝对路径（工具结果显式提供时透传展示） */
  mediaPath?: string;
  /** 媒体应展示的目标列表（工具结果显式提供时透传展示） */
  displayTargets?: string[];
  /** 工具渲染细节（notice/checkoutNotice/access/changes；不进入模型文本） */
  renderDetails?: ToolRenderDetails;
  success: boolean;
  /** 嵌套子 agent 工具轨迹标记：所属主工具调用 id */
  subParent?: string;
  /** 嵌套子 agent 深度（从 1 起） */
  subDepth?: number;
  /**
   * 所属助手响应序号（从 0 起；同序号 = 同一次请求响应）。
   * 回放时据此还原「同一响应的多工具并行 → 一条 assistant + 工具结果」与
   * 「跨响应 → 各自独立 assistant + 工具结果」，保证回放字节与实时循环一致（护前缀缓存）。
   */
  step?: number;
};

/** 协议块联合 */
export type AgentAssistantPart = AgentAssistantTextPart | AgentAssistantToolPart;

/**
 * 思考块（provider 原生 reasoning 原文，按助手响应分组）：
 * 仅用于跨轮请求回传（thinking 模式要求历史 assistant 消息带回 reasoning），
 * 不参与正文渲染、不进入可读轨迹与压缩摘要。
 *
 * info 定义、校验与落库预算独立成模块（reasoningBlocksCore），本模块仅做载荷组装与再导出
 */
export type { AgentAssistantReasoningBlock } from './reasoningBlocksCore';
export { isValidReasoningBlocks } from './reasoningBlocksCore';
export {
  REASONING_BLOCK_MAX_CHARS,
  REASONING_SIGNATURE_MAX_CHARS,
  REASONING_TOTAL_MAX_CHARS,
} from './reasoningBlocksCore';

/**
 * 结构化助手消息载荷。
 * reasoning 为可选增量字段：旧版载荷无此字段（视为该轮无思考），
 * 未识别该字段的消费方（渲染层解析、压缩、摘要）按 parts 工作即可，互不影响。
 */
export type AgentAssistantPayload = {
  _asyncAssistant: 1;
  v: 1;
  parts: AgentAssistantPart[];
  /** 各助手响应的思考块（think 事件累积）；缺失表示该轮无思考或旧版数据 */
  reasoning?: AgentAssistantReasoningBlock[];
};

/** 快速判定：字符串是否为结构化助手消息 */
export function isStructuredAssistantMessage(raw: string): boolean {
  const s = raw.trimStart();
  return s.startsWith('{') && s.includes('"_asyncAssistant":1');
}

/** 结构化结果内容校验（与渲染层 agentStructuredMessage 相同规则；畸形返回 false） */
export function isValidStructuredToolResultContent(value: unknown): value is AgentToolResultContent {
  if (typeof value === 'string') {
    return true;
  }
  if (!Array.isArray(value)) {
    return false;
  }
  for (const item of value) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      return false;
    }
    const block = item as Record<string, unknown>;
    if (block.type === 'text') {
      if (typeof block.text !== 'string') return false;
      continue;
    }
    if (block.type === 'tool_reference') {
      if (typeof block.tool_name !== 'string') return false;
      continue;
    }
    if (block.type === 'image') {
      if (!block.source || typeof block.source !== 'object') return false;
      continue;
    }
    return false;
  }
  return true;
}

/** 解析并校验结构化载荷（畸形返回 null） */
export function parseAgentAssistantPayload(raw: string): AgentAssistantPayload | null {
  try {
    const d = JSON.parse(raw) as unknown;
    if (!d || typeof d !== 'object' || Array.isArray(d)) {
      return null;
    }
    const o = d as Record<string, unknown>;
    if (o._asyncAssistant !== 1 || o.v !== 1 || !Array.isArray(o.parts)) {
      return null;
    }
    for (const p of o.parts as unknown[]) {
      if (!p || typeof p !== 'object' || Array.isArray(p)) {
        return null;
      }
      const pt = p as Record<string, unknown>;
      if (pt.type === 'text') {
        if (typeof pt.text !== 'string') {
          return null;
        }
      } else if (pt.type === 'tool') {
        if (typeof pt.toolUseId !== 'string' || typeof pt.name !== 'string') {
          return null;
        }
        if (!pt.args || typeof pt.args !== 'object' || Array.isArray(pt.args)) {
          return null;
        }
        if (typeof pt.result !== 'string' || typeof pt.success !== 'boolean') {
          return null;
        }
        if (
          pt.resultStructured !== undefined &&
          !isValidStructuredToolResultContent(pt.resultStructured)
        ) {
          return null;
        }
        if (pt.subParent !== undefined && typeof pt.subParent !== 'string') {
          return null;
        }
        if (pt.subDepth !== undefined && typeof pt.subDepth !== 'number') {
          return null;
        }
        // info 可选渲染细节：畸形只丢该字段，不连坐整条历史载荷
        if (pt.renderDetails !== undefined) {
          const normalized = normalizeToolRenderDetails(pt.renderDetails);
          if (normalized) {
            pt.renderDetails = normalized;
          } else {
            delete pt.renderDetails;
          }
        }
      } else {
        return null;
      }
    }
    // info 可选思考块急救：单条畸形只丢该块（无合法块则删键），不连坐整个载荷
    if (o.reasoning !== undefined) {
      const salvaged = salvageReasoningBlocks(o.reasoning);
      if (salvaged) {
        o.reasoning = salvaged;
      } else {
        delete o.reasoning;
      }
    }
    return d as AgentAssistantPayload;
  } catch {
    return null;
  }
}

/** 序列化结构化载荷 */
export function stringifyAgentAssistantPayload(payload: AgentAssistantPayload): string {
  return JSON.stringify(payload);
}

/**
 * 纯文本结构化 assistant 载荷（_asyncAssistant v1 text part）。
 * 供「起步即失败（如模型 400 无任何产出）」的失败轮兜底落库：结构化非空才被存储层接受，
 * 落库后线程末条变为 assistant，threadListSummary.isAwaitingReply 翻转为 false。
 */
export function buildFailedTurnStructuredContent(text: string): string {
  return stringifyAgentAssistantPayload({
    _asyncAssistant: 1,
    v: 1,
    parts: [{ type: 'text', text }],
  });
}

/** 包络闭合样式的候选截断点（从尾部向头部回扫；与渲染层 agentStructuredMessage 相同） */
const STRUCTURED_CLOSE_PATTERN = /"\}?\]?\}|\]\}/g;

/**
 * 修复性解析（与渲染层 agentStructuredMessage.parseAgentAssistantPayloadRepaired 相同）：
 * 历史数据可能存在「合法包络 + 尾部裸文本」（旧版脚注裸拼等污染），整体 parse 失败时
 * 从尾部向头部回扫包络闭合边界取最长可解析前缀恢复；严格 parse 成功原样返回；
 * 非结构化内容返回 null。
 */
export function parseAgentAssistantPayloadRepaired(raw: string): AgentAssistantPayload | null {
  if (!isStructuredAssistantMessage(raw)) {
    return null;
  }
  const strict = parseAgentAssistantPayload(raw);
  if (strict) {
    return strict;
  }
  STRUCTURED_CLOSE_PATTERN.lastIndex = 0;
  const candidates: number[] = [];
  let m: RegExpExecArray | null;
  while ((m = STRUCTURED_CLOSE_PATTERN.exec(raw)) !== null) {
    candidates.push(m.index + m[0].length);
  }
  for (let i = candidates.length - 1; i >= 0; i--) {
    const cut = candidates[i];
    if (cut < raw.length) {
      const parsed = parseAgentAssistantPayload(raw.slice(0, cut));
      if (parsed) {
        return parsed;
      }
    }
  }
  return null;
}

/**
 * 读取出口净化：载荷跨进渲染侧前移除思考完整性字段（signature / redactedData）。
 *
 * info 渲染侧只消费思考正文（展示与导出），完整性字段仅主进程历史回放消费，
 * info 无须出进程；快路径按标记字符串判断，绝大多数载荷零解析开销原样返回；
 * info 解析失败的载荷原样返回（渲染侧本就按协议原文降级展示，无可净化内容）
 */
export function stripReasoningIntegrityFromPayloadJson(content: string): string {
  if (typeof content !== 'string' || !content.includes('"reasoning"')) {
    return content;
  }
  if (!content.includes('"signature"') && !content.includes('"redactedData"')) {
    return content;
  }
  try {
    const payload = parseAgentAssistantPayload(content);
    if (!payload || !payload.reasoning || payload.reasoning.length === 0) {
      return content;
    }
    const cleaned = payload.reasoning.map((block) => {
      if (block.signature === undefined && block.redactedData === undefined) {
        return block;
      }
      const next = { ...block };
      delete next.signature;
      delete next.redactedData;
      return next;
    });
    return stringifyAgentAssistantPayload({ ...payload, reasoning: cleaned });
  } catch {
    return content;
  }
}

/** 去除重复 toolUseId 的工具块（保留首次出现），避免回放时 tool_use id 冲突 */
export function dedupeToolUseIds(payload: AgentAssistantPayload): AgentAssistantPayload {
  const seen = new Set<string>();
  const parts = payload.parts.filter((part) => {
    if (part.type !== 'tool') {
      return true;
    }
    if (seen.has(part.toolUseId)) {
      return false;
    }
    seen.add(part.toolUseId);
    return true;
  });
  return { ...payload, parts };
}

/**
 * 单条工具结果硬上限（字符）：发送路径统一闸门——
 * 任何单条结果超过该值一律首尾截断，避免单个超大结果（超长单行读取/全量目录树）
 * 直接撑爆下一步请求体（既有硬上限只覆盖结构化载荷路径的最新条，ModelMessage 路径无闸门）
 */
export const TOOL_RESULT_HARD_CAP_CHARS = 200_000;

/**
 * 最新工具结果单条硬上限（字符；XML 路径 chatContextCore 同值引用）：
 * 超限尾部截断——单个超大结果（超长单行文件读取/全量目录树）会直接撑爆下一步请求体
 */
export const LAST_TOOL_RESULT_MAX_CHARS = 80_000;

/** 超长结果截断标注（与正文合计恒 ≤ 上限，保证重复压缩幂等） */
const TAIL_TRUNCATE_NOTICE = '...(truncated — re-read precisely if needed)';

/** 单条结果超硬上限时的截断标注（提示模型按需重新读取所需片段） */
const HARD_CAP_TRUNCATE_NOTICE = '...(结果过大已截断，保留首尾；可重新读取所需片段)...';

/**
 * 超长文本中段省略（保留头部 40% + 尾部 60%）：
 * 只保留头部会丢掉命令/校验输出的最终结论，模型只能靠猜补全——
 * 首尾都保留才能让「报错在末尾」「汇总在末尾」的输出可被如实转述。
 * @param body 原始文本
 * @param maxChars 截断后总长上限（含标注）
 * @param tailNotice 尾部标注（缺省为通用截断提示）
 */
export function middleTruncateToolResult(
  body: string,
  maxChars: number,
  tailNotice: string = TAIL_TRUNCATE_NOTICE,
): string {
  if (body.length <= maxChars) {
    return body;
  }
  const marker = `\n...(中间省略 ${body.length} 字符，保留首尾)...\n`;
  const keep = Math.max(0, maxChars - marker.length - tailNotice.length);
  const headLen = Math.floor(keep * 0.4);
  const tailLen = Math.max(0, keep - headLen);
  const head = body.slice(0, headLen);
  const tail = tailLen > 0 ? body.slice(body.length - tailLen) : '';
  return `${head}${marker}${tail}${tailNotice}`;
}

/**
 * 单条工具结果硬上限截断（发送入口闸门）：
 * 未超上限原样返回（零拷贝），超限保留首尾并插入「结果过大已截断」提示；
 * 截断结果自身长度恒 ≤ maxChars，重复调用幂等。
 * @param text 工具结果文本
 * @param maxChars 字符上限（缺省 {@link TOOL_RESULT_HARD_CAP_CHARS}）
 */
export function capToolResultText(
  text: string,
  maxChars: number = TOOL_RESULT_HARD_CAP_CHARS,
): string {
  if (text.length <= maxChars) {
    return text;
  }
  return middleTruncateToolResult(text, maxChars, HARD_CAP_TRUNCATE_NOTICE);
}

/** 最新工具结果超限截断（含标注总长恒 ≤ LAST_TOOL_RESULT_MAX_CHARS） */
function tailTruncatePartResult(body: string): string {
  return middleTruncateToolResult(body, LAST_TOOL_RESULT_MAX_CHARS);
}

/**
 * 按预算裁剪 tool 块 result（统一「单条 assistant 内全部 tool 结果总和」口径，
 * 与 XML 路径 applyTurnToolResultBudget 口径一致——旧 per-part 各自裁 maxChars 会让
 * N 个 tool part 达 N×maxChars 总量，预算语义随消息格式漂移）：
 * 超预算从最旧开始整条替换为占位摘要；最后一条 tool 超单条硬上限时尾部截断
 * （此前「恒保留且无上限」会让单个超大结果直接撑爆下一步请求体）。
 * 未变化返回原引用避免多余序列化
 */
export function budgetToolResults(
  payload: AgentAssistantPayload,
  maxChars: number,
): AgentAssistantPayload {
  if (maxChars <= 0) {
    return payload;
  }
  // info 统计全部 tool 块 result 总和
  const toolIndexes: number[] = [];
  let total = 0;
  payload.parts.forEach((part, idx) => {
    if (part.type === 'tool') {
      toolIndexes.push(idx);
      total += part.result.length;
    }
  });
  if (toolIndexes.length === 0) {
    return payload;
  }
  // info 单条硬上限前置：最后一条 tool 结果超限时尾部截断（总预算继续按裁剪后口径计算）
  const parts = [...payload.parts];
  const lastIdx = toolIndexes[toolIndexes.length - 1];
  const lastPart = parts[lastIdx] as AgentAssistantToolPart;
  const lastOversized = lastPart.result.length > LAST_TOOL_RESULT_MAX_CHARS;
  if (lastOversized) {
    const truncated = tailTruncatePartResult(lastPart.result);
    parts[lastIdx] = { ...lastPart, result: truncated };
    total = total - lastPart.result.length + truncated.length;
  }
  if (total <= maxChars) {
    // info 无任何变化时保持原引用（避免多余序列化；截断发生时返回新对象）
    return lastOversized ? { ...payload, parts } : payload;
  }
  // info 从最旧开始整条替换（最后一条保留；单条硬上限已前置），占位长度计入预算口径（替换消息计入总量）
  for (let i = 0; i < toolIndexes.length - 1 && total > maxChars; i += 1) {
    const idx = toolIndexes[i];
    const part = parts[idx] as AgentAssistantToolPart;
    const placeholder = `...(truncated for context budget; original ${part.result.length} chars)`;
    total = total - part.result.length + placeholder.length;
    parts[idx] = { ...part, result: placeholder };
  }
  return { ...payload, parts };
}

/** 单轮对话的结构化构建器：流式事件累积为 parts */
export interface StructuredTurnBuilder {
  /** 追加文本增量（相邻文本合并进同一文本块） */
  appendText(text: string): void;
  /**
   * 追加思考块（同 step 的思考合并进同一块）；
   * text 仅携带到达（signature/redactedData 为空文本增量时并入当前思考块，可多块）；
   * redactedData 到达时独立成块（脱敏思考无正文，不与普通思考混块）；
   * model 为签名/密文签发模型（回放发送前据此做跨模型签名剔除）
   */
  appendReasoning(options: {
    /** 思考正文增量（空串 = 仅携带签名到达） */
    text: string;
    /** provider 思考签名（Anthropic signature_delta） */
    signature?: string;
    /** provider 脱敏思考密文（Anthropic redacted_thinking） */
    redactedData?: string;
    /** 签名/密文的签发模型 id */
    model?: string;
  }): void;
  /** 标记新一次助手响应开始（响应边界；后续 part 归属新 step） */
  markStepBoundary(): void;
  /** 登记一次工具调用（参数为已解析对象） */
  pushTool(
    toolUseId: string,
    name: string,
    args: Record<string, unknown>,
    resultStructured?: AgentToolResultContent,
  ): void;
  /** 回填工具结果（result 空串约定为中断未完成；resultStructured 可选多模态结构化结果） */
  fillResult(
    toolUseId: string,
    result: string,
    success: boolean,
    resultStructured?: AgentToolResultContent,
    media?: AgentToolMediaRef,
  ): void;
  /** 是否无任何内容 */
  isEmpty(): boolean;
  /** 序列化为落库字符串 */
  serialize(): string;
  /**
   * 距上次序列化以来内容是否发生变更（参考 DSH 把流式累积与持久提交分离：
   * 调用方按需决定是否重新序列化，避免长轮次里每次工具调用都同步 JSON.stringify 整轮内容）。
   */
  hasUnserializedChanges(): boolean;
  /** 拼接全部文本块（预览/命名用，忽略工具块） */
  flattenText(): string;
  /** 工具调用总数 */
  countToolCalls(): number;
}

/** 文本/思考块内部字符缓冲（避免流式热路径反复字符串拼接） */
interface ChunkedTextBuffer {
  /** 字符块列表 */
  chunks: string[];
  /** 合并缓存 */
  cached: string | null;
}

/** 文本/思考块内部缓冲表 */
const chunkedTextBuffers = new WeakMap<object, ChunkedTextBuffer>();

/** 将对象 text 字段改为按块合并访问器（读取时惰性 join） */
function attachChunkedText<T extends { text: string }>(target: T, initial: string): T {
  const buffer: ChunkedTextBuffer = {
    chunks: initial ? [initial] : [],
    cached: initial,
  };
  chunkedTextBuffers.set(target, buffer);
  Object.defineProperty(target, 'text', {
    enumerable: true,
    configurable: true,
    get: () => {
      if (buffer.cached === null) {
        buffer.cached = buffer.chunks.join('');
      }
      return buffer.cached;
    },
  });
  return target;
}

/** 向文本/思考块追加字符块 */
function appendChunkedText(target: { text: string }, text: string): void {
  if (!text) {
    return;
  }
  let buffer = chunkedTextBuffers.get(target);
  if (!buffer) {
    // info 外部直接构造的对象首次追加入表
    const current = target.text;
    const holder: ChunkedTextBuffer = { chunks: current ? [current] : [], cached: current };
    buffer = holder;
    chunkedTextBuffers.set(target, holder);
    Object.defineProperty(target, 'text', {
      enumerable: true,
      configurable: true,
      get: () => {
        if (holder.cached === null) {
          holder.cached = holder.chunks.join('');
        }
        return holder.cached;
      },
      set: (value: string) => {
        holder.chunks = value ? [value] : [];
        holder.cached = value;
      },
    });
  }
  buffer.chunks.push(text);
  buffer.cached = null;
}

/** 创建构建器实例（options.spillImage：多模态图片外置回调，缺省则图片保持原样） */
export function createStructuredTurnBuilder(options?: {
  spillImage?: StructuredImageSpiller;
}): StructuredTurnBuilder {
  /** 内部累积的块序列 */
  const parts: AgentAssistantPart[] = [];
  /** 内部累积的思考块序列（按助手响应分组，落库为 payload.reasoning） */
  const reasoningBlocks: AgentAssistantReasoningBlock[] = [];
  /** 当前助手响应序号（markStepBoundary 递增；part 打标供回放还原响应边界） */
  let currentStep = 0;
  /** 文本拼接缓存（追加文本时失效） */
  let flattenCache: string | null = '';
  /** 工具调用计数（pushTool 时递增） */
  let toolCallCount = 0;
  /** 内容在最近一次 serialize 之后是否发生变更（惰性序列化依据） */
  let serializedDirty = true;

  return {
    markStepBoundary(): void {
      currentStep += 1;
      serializedDirty = true;
    },
    appendText(text: string): void {
      if (!text) {
        return;
      }
      flattenCache = null;
      serializedDirty = true;
      const last = parts[parts.length - 1];
      if (last?.type === 'text' && last.step === currentStep) {
        appendChunkedText(last, text);
        return;
      }
      // 文本块初始 type 字面量收窄，避免宽化为 string 后与联合类型失配
      parts.push(attachChunkedText({ type: 'text' as const, text: '', step: currentStep }, text));
    },
    appendReasoning(options: {
      text: string;
      signature?: string;
      redactedData?: string;
      model?: string;
    }): void {
      const { text, signature, redactedData, model } = options;
      serializedDirty = true;
      // info 脱敏思考独立成块（正文为空、不带签名，回放为 redacted_thinking，不与普通思考混块）
      if (redactedData) {
        reasoningBlocks.push({
          text: '',
          redactedData,
          ...(model ? { model } : {}),
          step: currentStep,
        });
        return;
      }
      const last = reasoningBlocks[reasoningBlocks.length - 1];
      const currentKey = last?.step ?? -1;
      const sameStep = last !== undefined && currentKey === currentStep;
      // info 封块判定：已签名或已脱敏的块为封块——后续正文/异签另起新块，
      // info 防止签名与内容失配（失配签名回传会被 provider 拒绝，400）
      const sealed =
        sameStep && (last.signature !== undefined || last.redactedData !== undefined);

      if (!text) {
        if (!sameStep) {
          // info 孤立签名（无同 step 前置块）丢弃：不新起空块
          return;
        }
        if (last.redactedData) {
          // info 脱敏块不挂签名（挂了会走 thinking 分支而正文为空 → 400）；签名另起新块
          if (signature) {
            reasoningBlocks.push({
              text: '',
              signature,
              ...(model ? { model } : {}),
              step: currentStep,
            });
          }
          return;
        }
        if (last.signature === undefined) {
          // info 未封块：首签附着到当前块（含签发模型戳）
          last.signature = signature;
          if (model) {
            last.model = model;
          }
          return;
        }
        if (signature === last.signature) {
          // info 同签幂等：重复到达不另起块（仅刷新签发戳）
          if (model) {
            last.model = model;
          }
          return;
        }
        // info 封块后异签：另起空文本签名块
        reasoningBlocks.push({
          text: '',
          signature,
          ...(model ? { model } : {}),
          step: currentStep,
        });
        return;
      }

      if (sameStep && !sealed) {
        appendChunkedText(last, text);
        if (signature) {
          last.signature = signature;
          if (model) {
            last.model = model;
          }
        }
        return;
      }
      // info 无块 / 已封块：新块（封块后到达的正文不得并入已签块）
      reasoningBlocks.push(
        attachChunkedText(
          {
            text: '',
            ...(signature ? { signature } : {}),
            ...(signature && model ? { model } : {}),
            step: currentStep,
          },
          text,
        ),
      );
    },
    pushTool(
      toolUseId: string,
      name: string,
      args: Record<string, unknown>,
      resultStructured?: AgentToolResultContent,
    ): void {
      toolCallCount += 1;
      serializedDirty = true;
      parts.push({
        type: 'tool',
        toolUseId,
        name,
        args,
        result: '',
        ...(resultStructured !== undefined ? { resultStructured } : {}),
        success: false,
        step: currentStep,
      });
    },
    fillResult(
      toolUseId: string,
      result: string,
      success: boolean,
      resultStructured?: AgentToolResultContent,
      media?: AgentToolMediaRef,
    ): void {
      for (let i = parts.length - 1; i >= 0; i--) {
        const p = parts[i];
        if (p.type === 'tool' && p.toolUseId === toolUseId) {
          serializedDirty = true;
          p.result = result;
          p.success = success;
          if (resultStructured !== undefined) {
            // info 入账即外置图片 base64：内存 part 与落库/回放载荷同形，避免实时轮与落库链路各存一份巨型 base64
            const spilled = options?.spillImage
              ? spillStructuredImage(resultStructured, options.spillImage)
              : { content: resultStructured, spilled: 0 };
            p.resultStructured = (
              spilled.spilled > 0 ? spilled.content : resultStructured
            ) as AgentToolResultContent;
          }
          if (media?.mediaPath) {
            p.mediaPath = media.mediaPath;
          }
          if (media?.displayTargets && media.displayTargets.length > 0) {
            p.displayTargets = [...media.displayTargets];
          }
          // info 渲染细节旁路回收：执行层已按 toolCallId 登记，落盘为可选字段供 UI 消费
          const renderDetails = takeToolRenderDetails(toolUseId);
          if (renderDetails) {
            p.renderDetails = renderDetails;
          }
          return;
        }
      }
    },
    isEmpty(): boolean {
      return parts.length === 0;
    },
    hasUnserializedChanges(): boolean {
      return serializedDirty;
    },
    serialize(): string {
      // info 落库前截断 parts 内工具结果全文：单条载荷可达数百 KB，是会话历史膨胀主因；
      // info 截断只影响落库载荷（实时事件流与回放预览不受影响），完整原文仍可从工具产物文件回读
      const spilled = truncateAssistantPayloadParts(parts, {
        ...(options?.spillImage ? { spillImage: options.spillImage } : {}),
      });
      // info reasoning 置于末尾：parts 是主数据排前，思考为辅助尾字段；前缀回扫截断落在
      // info reasoning 内与落在 parts 内同样退化为纯文本回放（截断语义一致，无优先丢弃收益）
      // info 落库前对思考内容设预算：思考会逐轮累积，无上限会让落库载荷与后续请求体无限膨胀
      let toolSteps: Set<number | undefined> | null = null;
      for (const part of parts) {
        if (part.type === 'tool') {
          if (!toolSteps) {
            toolSteps = new Set<number | undefined>();
          }
          toolSteps.add(part.step);
        }
      }
      const budgetedReasoning = budgetReasoningBlocks(reasoningBlocks, toolSteps ?? new Set());
      const serialized = stringifyAgentAssistantPayload({
        _asyncAssistant: 1,
        v: 1,
        parts: spilled.parts,
        ...(budgetedReasoning.length > 0 ? { reasoning: budgetedReasoning } : {}),
      });
      // info 只在成功产出序列化结果后清除脏标记：抛错时可重试，不会丢最新变更提示
      serializedDirty = false;
      return serialized;
    },
    flattenText(): string {
      if (flattenCache !== null) {
        return flattenCache;
      }
      const chunks: string[] = [];
      for (const part of parts) {
        if (part.type === 'text') {
          chunks.push(part.text);
        }
      }
      flattenCache = chunks.join('');
      return flattenCache;
    },
    countToolCalls(): number {
      return toolCallCount;
    },
  };
}

/** 工具调用结果展开时的单条裁剪长度（结果多为文件内容/命令输出，保留摘要即可） */
const READABLE_TOOL_RESULT_CLIP_CHARS = 400;

/** 工具调用参数展开时的裁剪长度 */
const READABLE_TOOL_ARGS_CLIP_CHARS = 200;

/**
 * 结构化 assistant 消息展开为可读轨迹文本（协议的可读视图）：
 * text 原文保留；tool 展开为单行摘要（参数/成败/结果裁剪）；
 * 子代理嵌套轨迹（subDepth>0）为下游消费噪声直接跳过；
 * 非结构化内容（旧文本消息）原样返回。
 * 供记忆/技能抽取源、团队规划上下文、extractive 摘要兜底等
 * 「把落库消息当纯文本消费」的组装点统一使用，防止序列化 JSON 噪声泄漏进 LLM 输入。
 */
export function flattenStructuredAssistantText(
  raw: string,
  toolResultClip = READABLE_TOOL_RESULT_CLIP_CHARS,
): string {
  const payload = parseAgentAssistantPayload(raw);
  if (!payload) {
    return raw;
  }
  const lines: string[] = [];
  for (const part of payload.parts as AgentAssistantPart[]) {
    if (part.type === 'text') {
      const text = part.text.trim();
      if (text) {
        lines.push(text);
      }
      continue;
    }
    if (part.subDepth !== undefined && part.subDepth > 0) {
      continue;
    }
    let argsText: string;
    try {
      argsText = JSON.stringify(part.args ?? {});
    } catch {
      argsText = '{}';
    }
    if (argsText.length > READABLE_TOOL_ARGS_CLIP_CHARS) {
      argsText = `${argsText.slice(0, READABLE_TOOL_ARGS_CLIP_CHARS)}…`;
    }
    const readableResult = stripToolRenderDetailsMarker(part.result);
    const result =
      readableResult.length > toolResultClip
        ? `${readableResult.slice(0, toolResultClip)}…（已截断）`
        : readableResult;
    lines.push(
      `[工具调用 ${part.name}] 参数: ${argsText}; ${part.success ? '成功' : '失败'}; 结果: ${result}`,
    );
  }
  return lines.join('\n');
}
