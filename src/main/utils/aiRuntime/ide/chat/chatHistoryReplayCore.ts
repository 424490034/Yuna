// src/main/utils/aiRuntime/ide/chat/chatHistoryReplayCore.ts
/**
 * 历史消息回放内核：把结构化助手消息展开为 AI SDK v6 原生 tool 序列，
 * 并在中断/畸形/重复场景做配对修复，保证发 API 的消息序列合法。
 */
// info tool-result output 遵循 AI SDK ToolResultOutput 标准形状（text/error-text），避免 provider 转换层静默丢弃。

import type { ModelMessage } from 'ai';
import type { ToolResultOutput } from '@ai-sdk/provider-utils';
// info xd:// 设备调用名归一（历史重放剥前缀，provider 拒绝 :// 函数名）
import { stripXdUrlPrefix } from './ideToolLoadModeCore';
import {
  isStructuredAssistantMessage,
  parseAgentAssistantPayload,
  parseAgentAssistantPayloadRepaired,
  dedupeToolUseIds,
  type AgentAssistantReasoningBlock,
  type AgentAssistantToolPart,
  type AgentToolResultContentBlock,
} from './structuredAssistantCore';
import { stripToolRenderDetailsMarker } from '../../../../../shared/ide/toolRenderDetails';
// info 已外置图片引用前缀（外置引用回放必须降级为文本，禁止再伪装成 media 块发送）
import { EXTERNALIZED_IMAGE_REF_PREFIX } from './assistantPayloadSpillCore';

/** 中断工具调用的合成结果文案 */
export const INTERRUPTED_TOOL_RESULT = '工具调用被中断，未获得执行结果';

/** AI SDK content 输出块（本场景使用的最小子集） */
type AiSdkContentBlock =
  | { type: 'text'; text: string }
  | { type: 'media'; data: string; mediaType: string };

/** 外置图片引用解析结果（回放时从工具产物文件恢复多模态图片块） */
export interface ExternalizedImagePayload {
  /** 图片 base64 载荷（不含 data URL 前缀） */
  data: string;
  /** 图片 MIME 类型 */
  mediaType: string;
}

/** 外置图片引用解析器（由 IO 层注入；返回 null 时沿用文本降级） */
export type ExternalizedImageResolver = (ref: string) => ExternalizedImagePayload | null;

/** 结构化助手回放选项 */
export interface AssistantReplayOptions {
  /** 外置图片引用解析回调（缺省时外置引用降级为文本） */
  resolveExternalizedImage?: ExternalizedImageResolver;
}

/** 结构化结果块 → AI SDK content 输出块（text 直转；image → media；tool_reference 降级文本占位） */
function contentBlockFromStructured(
  block: AgentToolResultContentBlock,
  options?: AssistantReplayOptions,
): AiSdkContentBlock {
  if (block.type === 'text') {
    return { type: 'text', text: stripToolRenderDetailsMarker(block.text) };
  }
  if (block.type === 'image') {
    const src = (block.source ?? {}) as Record<string, unknown>;
    const data = typeof src.data === 'string' ? src.data : '';
    const trimmed = data.trim();
    if (trimmed.startsWith(EXTERNALIZED_IMAGE_REF_PREFIX)) {
      // info 已外置引用：工具产物文件仍存在时恢复多模态图片块，文件缺失/未注入解析器时降级文本
      const resolved = options?.resolveExternalizedImage?.(trimmed);
      if (resolved && resolved.data.length > 0) {
        return {
          type: 'media',
          data: resolved.data,
          mediaType:
            resolved.mediaType.startsWith('image/') ? resolved.mediaType : 'image/png',
        };
      }
      return { type: 'text', text: trimmed };
    }
    // info 空载荷不是可发送图片：降级为文本占位，避免空 media 块被 provider 拒绝
    if (!trimmed) {
      return { type: 'text', text: '[image omitted]' };
    }
    // info 内联 base64 图片 source → AI SDK media 块（多模态结果发回 provider，后续统一提升/裁剪）
    return {
      type: 'media',
      data,
      mediaType: typeof src.media_type === 'string' ? src.media_type : 'application/octet-stream',
    };
  }
  return { type: 'text', text: `[工具引用: ${block.tool_name}]` };
}

/** edit 回执尾部真实 diff 围栏标记（渲染展示用；回放发 LLM 前剥离防上下文膨胀） */
const EDIT_RESULT_DIFF_FENCE_LANG = 'yuna-edit-diff';

/**
 * 剥离 edit 回执尾部附加的真实 diff 围栏（```yuna-edit-diff ... ```）。
 * 围栏仅供渲染层展示修改卡，模型上下文无收益（与模型刚提交的 input 高度冗余），
 * 回放发 LLM 前剥除；无围栏或剥离后为空时按原文处理。
 */
export function stripEditResultDiffFence(text: string): string {
  const openMarker = `\n\`\`\`${EDIT_RESULT_DIFF_FENCE_LANG}\n`;
  const openIdx = text.indexOf(openMarker);
  if (openIdx < 0) {
    return text;
  }
  return text.slice(0, openIdx).trimEnd();
}

/**
 * 出站消息剥离 edit diff 展示围栏（live 与 replay 同字节，护前缀缓存）。
 * 工具结果正文在落库时保留围栏供渲染层展示修改卡；发给模型前统一剥离，
 * 与 chatHistoryReplayCore 回放路径（toolResultOutput）保持完全一致。
 * @param messages 出站 ModelMessage 数组
 * @returns 剥离围栏后的新数组（无命中零拷贝直通）
 */
export function stripEditDiffFenceFromModelMessages(messages: ModelMessage[]): ModelMessage[] {
  let arrayChanged = false;
  const next = messages.map((message) => {
    if (message.role !== 'tool' || !Array.isArray(message.content)) {
      return message;
    }
    let contentChanged = false;
    const content = message.content.map((part) => {
      if (part.type !== 'tool-result') {
        return part;
      }
      const output = part.output as { type?: string; value?: unknown } | undefined;
      if (output?.type !== 'text' || typeof output.value !== 'string') {
        return part;
      }
      const stripped = stripToolRenderDetailsMarker(stripEditResultDiffFence(output.value));
      if (stripped === output.value) {
        return part;
      }
      contentChanged = true;
      return { ...part, output: { ...output, value: stripped } };
    });
    if (!contentChanged) {
      return message;
    }
    arrayChanged = true;
    return { ...message, content } as ModelMessage;
  });
  return arrayChanged ? next : messages;
}

/** 工具块 → 标准ToolResultOutput（中断/失败合成 error-text；结构化多模态走 content；其余回放文本值） */
function toolResultOutput(
  part: AgentAssistantToolPart,
  options?: AssistantReplayOptions,
): ToolResultOutput {
  // info 只有未成功（或缺失成功标记）的空结果才是中断；成功的空结果必须回放为空文本，
  // 与 live 出站 content="" 同字节，否则下一轮前缀在此处断裂、后续整段缓存失效
  if (part.result === '' && part.success !== true) {
    return { type: 'error-text', value: INTERRUPTED_TOOL_RESULT };
  }
  // info 失败工具回放 error-text：让模型把历史失败识别为错误结果而非成功文本
  if (part.success === false) {
    return { type: 'error-text', value: stripToolRenderDetailsMarker(part.result) };
  }
  // info 多模态结构化结果：展开为 AI SDK content 输出（Anthropic 循环 structuredContent 优先发回语义）
  if (Array.isArray(part.resultStructured) && part.resultStructured.length > 0) {
    return {
      type: 'content',
      value: part.resultStructured.map((block) => contentBlockFromStructured(block, options)),
    };
  }
  // info edit 回执剥离展示用 diff 围栏与历史渲染尾注（渲染层从落库全文提取，LLM 回放不携带）
  return {
    type: 'text',
    value: stripToolRenderDetailsMarker(stripEditResultDiffFence(part.result)),
  };
}

/** 结构化（或纯文本）助手内容 → ModelMessage 数组 */
export function buildAssistantModelMessages(
  content: string,
  // info 跨消息 toolCallId 全局去重（apiConversationRepair globalSeenToolCallIds）：
  // 消息分支/恢复/复制场景的跨消息重复 id 会触发 provider tool_use 冲突，由调用方跨消息持有共享 set
  seenToolCallIds?: Set<string>,
  options?: AssistantReplayOptions,
): ModelMessage[] {
  if (!isStructuredAssistantMessage(content)) {
    return [{ role: 'assistant', content }];
  }
  // info 修复性解析兜底：历史脏数据（合法包络 + 尾部裸文本）按最长可解析前缀恢复，
  // 避免整条降级纯文本回放（协议 JSON 会以原文混入模型上下文）
  const payload =
    parseAgentAssistantPayload(content) ??
    parseAgentAssistantPayloadRepaired(content);
  if (!payload) {
    // info 畸形 JSON：整条按纯文本回放，避免历史丢失
    return [{ role: 'assistant', content }];
  }
  const deduped = dedupeToolUseIds(payload);
  /** 输出消息序列（按实时循环的「助手响应边界」切分：工具结果之后的文本属于新一次助手响应） */
  const messages: ModelMessage[] = [];
  /** 当前助手响应累积的内容块（文本 + tool-call） */
  let assistantContent: Array<Record<string, unknown>> = [];
  /** 当前助手响应触发的工具结果块 */
  let toolResults: Array<Record<string, unknown>> = [];
  /** 思考块按助手响应序号归组（回放时整体置于该响应正文之前） */
  const reasoningByStep = new Map<number, AgentAssistantReasoningBlock[]>();
  for (const block of payload.reasoning ?? []) {
    const key = block.step ?? 0;
    const bucket = reasoningByStep.get(key);
    if (bucket) {
      bucket.push(block);
    } else {
      reasoningByStep.set(key, [block]);
    }
  }
  /** 思考块 → AI SDK reasoning part（Anthropic 必须携带 signature，否则 provider 端丢弃/报错） */
  const reasoningPartsFor = (step: number | undefined): Array<Record<string, unknown>> => {
    if (step === undefined) {
      return [];
    }
    const blocks = reasoningByStep.get(step);
    if (!blocks || blocks.length === 0) {
      return [];
    }
    return blocks
      .filter((block) => block.text || block.redactedData)
      .map((block) => {
        // info 完整性载荷：签名或脱敏密文（Anthropic 回放必需，缺失会被 provider 跳过）
        const integrity = block.signature
          ? { signature: block.signature }
          : block.redactedData
            ? { redactedData: block.redactedData }
            : undefined;
        if (!integrity) {
          return { type: 'reasoning', text: block.text };
        }
        return {
          type: 'reasoning',
          text: block.text,
          providerOptions: {
            anthropic: integrity,
            // info 签发模型戳（发送前门据此做跨模型签名剔除；SDK 只读 anthropic 键，其余命名空间忽略）
            ...(block.model ? { yuna: { issuingModel: block.model } } : {}),
          },
        };
      });
  };
  /** 落定「一个助手响应 + 其工具结果」为一个 assistant 消息 + 一个 tool 消息（顺序：assistant 在前） */
  const flushExchange = (step: number | undefined): void => {
    if (assistantContent.length > 0) {
      // info thinking 模式要求历史 assistant 消息回传 reasoning：思考块必须位于内容首位
      const reasoningParts = reasoningPartsFor(step);
      const content =
        reasoningParts.length > 0 ? [...reasoningParts, ...assistantContent] : assistantContent;
      messages.push({ role: 'assistant', content: content as unknown } as ModelMessage);
      assistantContent = [];
    }
    if (toolResults.length > 0) {
      messages.push({ role: 'tool', content: toolResults as unknown } as ModelMessage);
      toolResults = [];
    }
  };
  /** 当前 part 所属助手响应序号（跨 step 即落定上一响应） */
  let currentStep: number | undefined;
  for (const part of deduped.parts) {
    const step = (part as { step?: number }).step;
    // info 响应边界：step 变化即落定「上一响应 + 其工具结果」，新响应单独起 assistant
    // info（还原实时循环「同响应多工具 = 一条 assistant」/「跨响应 = 各自独立 assistant」）
    if (step !== undefined) {
      if (currentStep !== undefined && step !== currentStep) {
        flushExchange(currentStep);
      }
      currentStep = step;
    }
    if (part.type === 'text') {
      if (part.text) {
        // info 无 step（历史数据）兜底：工具结果之后的文本视为新响应
        if (step === undefined && toolResults.length > 0) {
          flushExchange(currentStep);
        }
        assistantContent.push({ type: 'text', text: part.text });
      }
      continue;
    }
    // info 跨消息重复 toolUseId：整对（call+result）跳过保留首现，防 provider 端 id 冲突
    if (seenToolCallIds) {
      if (seenToolCallIds.has(part.toolUseId)) {
        continue;
      }
      seenToolCallIds.add(part.toolUseId);
    }
    // info xd:// 设备调用名归一：历史重放剥前缀为裸设备名
    // （provider 拒绝含 :// 的函数名会 400；call id 不变，配对不受影响）
    const canonicalName = stripXdUrlPrefix(part.name);
    assistantContent.push({
      type: 'tool-call',
      toolCallId: part.toolUseId,
      toolName: canonicalName,
      input: part.args,
    });
    toolResults.push({
      type: 'tool-result',
      toolCallId: part.toolUseId,
      toolName: canonicalName,
      input: part.args,
      output: toolResultOutput(part, options),
    });
  }
  // info 落定最后一个助手响应（ToolResultPart 不含观察性 input 字段，output 为标准联合类型，桥接保留类型安全的最小 cast）
  flushExchange(currentStep);
  return messages;
}

/**
 * 规范化 tool 消息内 tool-result 的排列顺序为「调用序」（与前置 assistant 的 tool-call 顺序一致）。
 *
 * 背景：AI SDK 对并行工具调用按**完成序**回填 tool-result（`executeTools` 输出顺序非确定），
 * 而结构化回放（buildAssistantModelMessages）按**调用序**展开——两者不一致会让「上一轮请求」
 * 与「下一轮回放」在该 tool 消息处字节分叉，令其后整段前缀缓存失效。
 * 本函数把实时请求里的 tool-result 归一到调用序（回放本就调用序），使两侧字节一致（护前缀缓存）。
 * provider 侧 tool_result 按 id 关联，重排不改语义。
 * @param messages 发往模型的消息序列（含 assistant 与 tool 消息）
 * @returns 重排后的新数组（无需重排时原样返回，保持引用稳定）
 */
export function canonicalizeToolResultOrder(
  messages: readonly ModelMessage[],
): ModelMessage[] {
  let changed = false;
  const out = messages.map((message, index) => {
    if (message.role !== 'tool' || !Array.isArray(message.content) || message.content.length < 2) {
      return message;
    }
    // info 向前找最近的 assistant（跨过相邻 tool 消息），取其 tool-call 顺序作为规范序
    let order: string[] = [];
    for (let j = index - 1; j >= 0; j -= 1) {
      const prev = messages[j];
      if (prev.role === 'tool') {
        continue;
      }
      if (prev.role === 'assistant' && Array.isArray(prev.content)) {
        const calls: string[] = [];
        for (const part of prev.content) {
          if (part.type === 'tool-call') {
            calls.push(part.toolCallId);
          }
        }
        order = calls;
      }
      break;
    }
    if (order.length === 0) {
      return message;
    }
    const rank = new Map(order.map((id, idx) => [id, idx]));
    const parts = [...message.content];
    const sorted = [...parts].sort(
      (a, b) =>
        (rank.get((a as { toolCallId?: string }).toolCallId ?? '') ?? Number.MAX_SAFE_INTEGER) -
        (rank.get((b as { toolCallId?: string }).toolCallId ?? '') ?? Number.MAX_SAFE_INTEGER),
    );
    if (sorted.every((part, k) => part === parts[k])) {
      return message;
    }
    changed = true;
    return { ...message, content: sorted } as ModelMessage;
  });
  return changed ? out : (messages as ModelMessage[]);
}
