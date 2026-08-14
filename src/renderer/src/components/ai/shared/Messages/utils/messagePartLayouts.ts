import type { YuanMessagePart } from '../../types/parts';
import {
  isAgentTaskPart,
  isSubagentPart,
  isToolCallPart,
  isToolResultPart,
} from '../../types/parts';

/** Part 分类类别 — 判断归属 Process 区还是 Result 区 */
export type PartCategory = 'process' | 'result';

/** 投影结果 — Process 组和 Result 组 */
export interface ProjectedParts {
  /** Process parts — 归入折叠组（reasoning + tool-call + tool-result + subagent） */
  processEntries: YuanMessagePart[];
  /** Result parts — 始终展示（text + data-translation + file + error + citation） */
  resultEntries: YuanMessagePart[];
}

/**
 * 检测是否为 AskUserQuestion 工具调用
 * AskUserQuestion 需用户交互，归入 Result 区始终展示
 * @param part - tool-call part
 * @returns 是否 AskUserQuestion
 */
function isAskUserQuestionTool(part: YuanMessagePart): boolean {
  // 兼容守卫：匹配 data-tool-call 与旧持久化 tool-call
  if (!isToolCallPart(part)) return false;
  return part.data.toolName === 'askUserQuestion';
}

/**
 * 分类单个 part — 判断归属 Process 区还是 Result 区
 * Process 区：reasoning（思维链）、tool-call（工具调用/MCP/Skills）、tool-result、subagent（子智能体）
 * Result 区：text（最终文本）、data-translation（翻译）、file（文件附件）、error（错误）、citation（引用来源）
 * 特殊处理：AskUserQuestion 工具虽为 tool-call，但需用户交互，归入 Result 区
 * @param part - 消息 part
 * @returns Part 类别
 */
export function classifyPart(part: YuanMessagePart): PartCategory {
  // info Process 区 — reasoning / tool-call / tool-result / subagent / agent-task-event
  // info 使用兼容守卫匹配旧格式字符串与新 data-* 格式
  if (
    part.type === 'reasoning' ||
    isToolCallPart(part) ||
    isToolResultPart(part) ||
    isSubagentPart(part) ||
    isAgentTaskPart(part)
  ) {
    // info AskUserQuestion 特殊处理 — 归入 Result 区
    if (isToolCallPart(part) && isAskUserQuestionTool(part)) {
      return 'result';
    }
    return 'process';
  }

  // info Result 区 — text / data-translation / file / error / citation / knowledge-ref
  return 'result';
}

/**
 * 投影 parts 数组 — 分为 Process 组和 Result 组
 * Process 组内容归入折叠组（思考过程+工具调用），Result 组内容始终展示在折叠组下方
 * @param parts - 消息 parts 数组
 * @param isActive - 是否流式中（保留参数用于未来 active/completed 差异化投影）
 * @returns 分区后的 parts
 */
export function projectParts(
  parts: YuanMessagePart[],
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  _isActive: boolean
): ProjectedParts {
  const processEntries: YuanMessagePart[] = [];
  const resultEntries: YuanMessagePart[] = [];

  for (const part of parts) {
    const category = classifyPart(part);
    if (category === 'process') {
      processEntries.push(part);
    } else {
      resultEntries.push(part);
    }
  }

  return { processEntries, resultEntries };
}

/**
 * 从 Process parts 中提取 reasoning parts（思维链）
 * @param processEntries - Process 区 parts
 * @returns reasoning parts
 */
export function extractReasoningParts(
  processEntries: YuanMessagePart[]
): YuanMessagePart[] {
  return processEntries.filter((p) => p.type === 'reasoning');
}

/**
 * 从 Process parts 中提取 tool-call parts（工具调用）
 * 排除 AskUserQuestion（已归入 Result 区）
 * @param processEntries - Process 区 parts
 * @returns tool-call parts
 */
export function extractToolCallParts(
  processEntries: YuanMessagePart[]
): YuanMessagePart[] {
  return processEntries.filter((p) => isToolCallPart(p));
}

/**
 * 从 Process parts 中提取 subagent parts（子智能体）
 * @param processEntries - Process 区 parts
 * @returns subagent parts
 */
export function extractSubagentParts(
  processEntries: YuanMessagePart[]
): YuanMessagePart[] {
  return processEntries.filter((p) => isSubagentPart(p));
}

/**
 * 判断 part 是否为实质性回答内容 — 用于定位已完成消息的锚点
 * 实质性回答：非空 text 或 data-translation
 * @param part - 消息 part
 * @returns 是否为实质性回答
 */
export function isSubstantiveAnswerPart(part: YuanMessagePart): boolean {
  if (part.type === 'text' && part.text.trim().length > 0) return true;
  if (part.type === 'data-translation' && part.data.translatedText?.trim().length > 0) return true;
  return false;
}

/**
 * 从右向左查找第一个满足条件的元素索引
 * @param array - 数组
 * @param predicate - 判定函数
 * @returns 索引，未找到返回 -1
 */
function findLastIndex<T>(array: T[], predicate: (item: T) => boolean): number {
  for (let i = array.length - 1; i >= 0; i--) {
    if (predicate(array[i])) return i;
  }
  return -1;
}

/**
 * 已完成消息的分区算法 — 以最后一个实质性回答内容为锚点，
 * 锚点之前为 Process 区（思维链+工具调用），锚点之后为 Result 区（最终产出）
 * 无锚点时回退到 projectParts 逻辑
 * @param parts - 已完成消息的 parts 数组
 * @returns 分区后的 Process 和 Result parts
 */
export function projectCompletedMessageParts(
  parts: YuanMessagePart[]
): ProjectedParts {
  if (parts.length === 0) return { processEntries: [], resultEntries: [] };

  const anchorIndex = findLastIndex(parts, isSubstantiveAnswerPart);
  if (anchorIndex === -1) return projectParts(parts, false);

  return {
    processEntries: parts.slice(0, anchorIndex),
    resultEntries: parts.slice(anchorIndex),
  };
}

/**
 * 活跃消息（流式中）的分区算法 — 从右向左找到最后一个 process part，
 * 该 part 及之前全部归入 processEntries，之后归入 resultEntries
 *
 * 流式消息中，中间文本（如 tool-call 之间的文本）作为 process 历史的一部分，
 * 只有末尾的文本才是真正的 result 内容。与已完成消息的锚点算法不同，
 * 活跃消息不需要精确定位锚点，只需要找到 process 内容的边界。
 *
 * @param parts - 流式消息的 parts 数组
 * @returns 分区后的 Process 和 Result parts
 */
export function projectLiveMessageParts(parts: YuanMessagePart[]): ProjectedParts {
  if (parts.length === 0) return { processEntries: [], resultEntries: [] };

  // 从右向左扫描，找到最后一个 process part 的索引
  // 跳过空 reasoning（流式标记器，无实际内容）
  let lastProcessIdx = -1;

  for (let i = parts.length - 1; i >= 0; i--) {
    const part = parts[i];

    // info 跳过空 reasoning（流式占位，无实际内容）
    if (part.type === 'reasoning' && !part.text?.trim()) continue;

    // info tool-result 归入 process 区（跟随 tool-call，不作为独立 process 边界但需包含在 processEntries 中）
    if (isToolResultPart(part)) {
      lastProcessIdx = i;
      break;
    }

    // info 判定是否为 process part
    if (part.type === 'reasoning' ||
        isSubagentPart(part) ||
        isAgentTaskPart(part)) {
      lastProcessIdx = i;
      break;
    }

    // info Tool-call：AskUserQuestion 需用户交互，归入 result 区
    if (isToolCallPart(part)) {
      if (part.data.toolName !== 'askUserQuestion') {
        lastProcessIdx = i;
        break;
      }
      // info AskUserQuestion：继续向左扫描
      continue;
    }

    // Result parts（text, file, error, citation, data-translation, knowledge-ref）
    // 继续向左扫描，查找是否有 process part 在更前面
    continue;
  }

  if (lastProcessIdx === -1) {
    return { processEntries: [], resultEntries: [...parts] };
  }

  return {
    processEntries: parts.slice(0, lastProcessIdx + 1),
    resultEntries: parts.slice(lastProcessIdx + 1),
  };
}
