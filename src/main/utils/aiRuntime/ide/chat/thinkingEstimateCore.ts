/**
 * thinkingEstimateCore — 思考块估算口径纯核心（洋葱圈 Core 层）
 *
 * 背景：模型切换后，先前模型签发的思考块在发送时可能被剥离
 * （OpenAI 兼容端点未声明思考回传能力位时，出站请求体不携带历史思考），
 * 上下文 token 估算若仍按「思考全文计入」就会虚高——估算与实际发送内容不一致，
 * 会导致 thinking budget 压档与压缩触发判定提前误动作。
 *
 * 口径：协议矩阵标定思考回放（anthropic-messages 等）的协议恒计入，能力位不参与；
 * 其余协议按能力位判定——声明回放（requires 系 / replay 系 / thinkingAsText / 密文请求）→
 * 思考全文计入；未声明 → 思考内容不计入（排除出估算），并对首次差值打一条 info 日志（防刷屏）。
 */

import { supportsProtocolCapability } from '../../core/protocolCapabilityMatrix';

/** 估算口径所需的思考回传能力位（与 ModelCapabilities 思考族字段同形状） */
export interface ThinkingReplayCapabilityLike {
  /** 工具轮次必须回传思考 */
  requiresReasoningContentForToolCalls?: boolean;
  /** 带 tools 时所有轮次必须回传思考 */
  requiresReasoningContentForAllAssistantTurns?: boolean;
  /** 软性回放（有则传） */
  replayReasoningContentWhenAvailable?: boolean;
  /** 思考按文本形态回传（并入正文） */
  requiresThinkingAsText?: boolean;
  /** 声明端点接受思考密文回放（Responses include） */
  requestsReasoningEncryptedContent?: boolean;
}

/** 单条消息投影时的思考剥离结论 */
export interface ReasoningStripDecision {
  /** 该消息的思考内容是否参与估算（false = 发送时会剥离，应排除） */
  countReasoning: boolean;
  /** 被排除的思考字符数（0 = 未排除；供日志汇总） */
  strippedChars: number;
}

/** 单条消息投影时的思考剥离判定入参 */
export interface ReasoningStripInput {
  /** 端点思考回传能力位 */
  capabilities: ThinkingReplayCapabilityLike | undefined;
  /** 投影内容（字符串正文或 JSON 序列化 content） */
  content: string;
  /** API 协议标识（协议矩阵标定思考回放的协议恒计入；缺省跳过协议判定） */
  apiProtocol?: string;
}

/**
 * 判定端点是否会把历史思考回传：
 * 1. 协议维度：协议矩阵标定 thinkingReplay 的协议（anthropic-messages/bedrock-converse 等）
 *    思考真实上送，无论能力位如何恒视为回放（不排除）；
 * 2. 能力位维度：其余协议按回放能力位判定（缺省协议参数时仅走该判定，既有口径不变）。
 */
export function endpointReplaysThinking(
  capabilities: ThinkingReplayCapabilityLike | undefined,
  apiProtocol?: string,
): boolean {
  if (apiProtocol && supportsProtocolCapability(apiProtocol, 'thinkingReplay')) {
    return true;
  }
  if (!capabilities) {
    return false;
  }
  return (
    capabilities.requiresReasoningContentForToolCalls === true ||
    capabilities.requiresReasoningContentForAllAssistantTurns === true ||
    capabilities.replayReasoningContentWhenAvailable === true ||
    capabilities.requiresThinkingAsText === true ||
    capabilities.requestsReasoningEncryptedContent === true
  );
}

/**
 * 投影单条消息的思考剥离决策：
 * 协议标定回放或能力位声明回放 → 全文计入；否则排除并统计被排除的字符数。
 * reasoning 内容取自消息 content 数组中 type=reasoning 块的 text 字段（宽松投影）。
 * @param input 含能力位、投影内容与协议标识
 */
export function decideReasoningStripForProjection(input: ReasoningStripInput): ReasoningStripDecision {
  if (endpointReplaysThinking(input.capabilities, input.apiProtocol)) {
    return { countReasoning: true, strippedChars: 0 };
  }
  // info 宽松投影中的思考文本从序列化 content 提取：
  // info 结构化 reasoning part 形如 {"type":"reasoning","text":"..."}，
  // info 无能力位端点发送时不携带该内容，估算同步排除
  let strippedChars = 0;
  const reasoningPattern = /\{"type":"reasoning","text":"((?:[^"\\]|\\.)*)"/g;
  let match: RegExpExecArray | null;
  while ((match = reasoningPattern.exec(input.content)) !== null) {
    try {
      const decoded = JSON.parse(`"${match[1]}"`) as string;
      strippedChars += decoded.length;
    } catch {
      // info 转义还原失败按原始片段长度近似（估算口径，不影响判定）
      strippedChars += match[1].length;
    }
  }
  return { countReasoning: false, strippedChars };
}

/**
 * 从投影文本中剔除思考内容（估算伴生操作）：
 * reasoning part 序列化块整体替换为无 text 的壳，保留块结构其余字段参与计量，
 * 保证剔除后的投影与实际发送（无思考）口径一致。
 */
export function stripReasoningFromProjection(projected: string): string {
  return projected.replace(
    /\{"type":"reasoning","text":"(?:[^"\\]|\\.)*"/g,
    '{"type":"reasoning","text":""',
  );
}
