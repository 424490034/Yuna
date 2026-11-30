// info 语音讨论 LLM 流式回合：用户消息入 → streamText 流式 → llm-delta 广播 → 切句 TTS 队列
// info 回合末 Rail 提取（阻塞完成）+ 根问题变更检测（后台并行，8s 超时放弃）
// info 会话核心（session core）通过 DiscussionTurnHost 注入状态与广播，deps 全部可注入便于单测
import type {
  DiscussionDepth,
  DiscussionEvent,
  DiscussionMessage,
  DiscussionRail,
} from '../../../../../../shared/ide/discussionSettings';
import { UNLOCKED_ROOT_QUESTION } from '../../../../../../shared/ide/discussionSettings';
import { SentenceSegmenter } from './sentenceSplitter';
import {
  buildChangeDetectionPrompt,
  buildDiscussionMessages,
  buildDiscussionSystemPrompt,
  buildRailExtractionPrompt,
  parseChangeDetection,
  parseRailJson,
  railSummaryBlock,
} from './prompts';

/** 回合输入 */
export interface DiscussionTurnInput {
  /** 本轮用户文本（与 attachment 二选一，都传时文本在前） */
  text?: string;
  /** 本轮附件 */
  attachment?: { name: string; content: string };
}

/**
 * 判断本轮用户文本是否已由会话核心写入历史（C1 去重，M6 收紧）：
 * 核心入历史的 id 为 segmentId（无 'msg-' 前缀），chat 自建消息 id 带 'msg-' 前缀。
 * 仅当尾部 user 同文本消息之后无任何 assistant 回复（回合未完成，如 LLM 出错）才跳过，
 * 已存在 assistant 回复的正常回合允许用户重复提问（不误伤）。
 */
function isTextAlreadyInHistory(host: DiscussionTurnHost, text: string): boolean {
  const messages = host.getMessages();
  /** 尾部最近一条非 msg- 前缀 user 消息下标（-1 表示无） */
  let lastUserIdx = -1;
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const msg = messages[i];
    if (msg.role === 'assistant') {
      // info 同文本 user 消息后已存在 assistant 回复：回合已完成，不跳过（M6 允许重复提问）
      return false;
    }
    if (!msg.id.startsWith('msg-')) {
      lastUserIdx = i;
      break;
    }
  }
  return lastUserIdx >= 0 && messages[lastUserIdx]!.text === text;
}

/**
 * 判断本轮附件是否已由会话核心写入历史（C1 去重·附件场景）：
 * 核心入历史的 file 消息 id 为 attach-<n>（非 'msg-' 前缀），chat 自建消息 id 带 'msg-' 前缀。
 * 历史尾部已存在同名的非 msg- 前缀 file user 消息时跳过入历史与广播，避免 Task 13 双写。
 */
function isAttachmentAlreadyInHistory(host: DiscussionTurnHost, name: string): boolean {
  const messages = host.getMessages();
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const msg = messages[i];
    if (msg.id.startsWith('msg-')) {
      // info 遇到 chat 自建消息仍未命中：历史尾部扫描继续向前（容忍 Rail 尾块等中间态）
      continue;
    }
    return msg.role === 'user' && msg.kind === 'file' && msg.attachment?.name === name;
  }
  return false;
}

/** 会话核心最小接口（Task 7 的 DiscussionSessionCore 实现它；本任务只依赖此形状，便于单测注入） */
export interface DiscussionTurnHost {
  /** 当前深度 */
  getDepth(): DiscussionDepth;
  /** 当前 Rail */
  getRail(): DiscussionRail;
  /** 消息历史（含本轮新消息前调用） */
  getMessages(): DiscussionMessage[];
  /** 追加消息 */
  addMessage(msg: DiscussionMessage): void;
  /** 更新 Rail（回合末提取成功时调用） */
  setRail(rail: DiscussionRail): void;
  /** 事件广播 */
  broadcast(evt: DiscussionEvent): void;
  /** TTS 队列 */
  getTtsQueue(): { enqueue(sentence: string, epoch: number): void };
  /** 当前 TTS 世代 */
  getTtsEpoch(): number;
  /** 回合中止信号（打断时外部 abort） */
  getAbortSignal(): AbortSignal | undefined;
}

/** 依赖注入（默认真实现；测试注入 mock） */
export interface DiscussionTurnDeps {
  /** 流式文本生成（默认包装 aiRuntime streamText）；tool-call 块用于广播 agent-working 状态 */
  streamText: (params: {
    system: string;
    messages: { role: 'user' | 'assistant'; content: string }[];
    abortSignal?: AbortSignal;
  }) => AsyncIterable<{ type: 'text-delta'; textDelta: string } | { type: 'tool-call'; toolName: string }>;
  /** 辅助单次生成（Rail 提取/变更检测；默认 generateText 包装，messages 为对话历史） */
  generateOnce: (params: {
    system: string;
    prompt: string;
    messages?: { role: 'user' | 'assistant'; content: string }[];
    /** 最大输出 token（可选；思考模型思考 token 计入输出预算，默认给足余量） */
    maxOutputTokens?: number;
    abortSignal?: AbortSignal;
  }) => Promise<string>;
  /** 模型标签（Rail 芯片展示；getter 惰性求值，调用时才解析当前模型） */
  getModelLabel?: () => string;
}

/** 根问题变更检测超时（后台任务不阻塞回合，超时自动放弃） */
const CHANGE_DETECT_TIMEOUT_MS = 8000;

/** 生成消息 id（msg-<时间戳>-<随机串>） */
function generateMessageId(): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `msg-${Date.now()}-${rand}`;
}

/** 回合 id 序号（turn-<时间戳>-<n> 的 n，进程内单调递增） */
let turnIdSeq = 0;

/** 生成回合 id（turn-<时间戳>-<序号>） */
function makeTurnId(): string {
  turnIdSeq += 1;
  return `turn-${Date.now()}-${turnIdSeq}`;
}

/** 讨论消息形状到回合 deps 消息形状的收窄映射（剔除 system 角色） */
function toTurnMessages(
  msgs: { role: 'system' | 'user' | 'assistant'; content: string }[],
): { role: 'user' | 'assistant'; content: string }[] {
  return msgs.flatMap((m) => (m.role === 'system' ? [] : [{ role: m.role, content: m.content }]));
}

/**
 * 运行一个讨论回合（用户消息 → LLM 流式 → 切句 TTS → Rail 提取 + 变更检测）
 */
export async function runDiscussionTurn(
  host: DiscussionTurnHost,
  input: DiscussionTurnInput,
  deps: DiscussionTurnDeps,
): Promise<void> {
  // info 组装本轮用户消息（text 与 attachment 同时传时文本在前，合并为一条 user 消息）
  const textParts: string[] = [];
  if (input.text && input.text.trim().length > 0) {
    textParts.push(input.text);
  }
  if (input.attachment) {
    textParts.push(`[附件] ${input.attachment.name}`);
  }
  if (textParts.length === 0) {
    return;
  }
  // info C1 去重：核心路径（handleSegment/handleSessionAttachment）已把同文本/同附件 user 消息入历史（id=segmentId/attach-<n>），
  // info 此处跳过双写；独立调用路径（不经核心）历史无该消息，正常入历史，保持 Task 6/13 独立可用
  const trimmedText = input.text?.trim() ?? '';
  const skipUserMessage =
    trimmedText.length > 0
      ? isTextAlreadyInHistory(host, trimmedText)
      : input.attachment
        ? isAttachmentAlreadyInHistory(host, input.attachment.name)
        : false;
  const userMsg: DiscussionMessage = {
    id: generateMessageId(),
    role: 'user',
    kind: input.attachment && (!input.text || input.text.trim().length === 0) ? 'file' : 'text',
    text: textParts.join('\n'),
    attachment: input.attachment,
    createdAt: Date.now(),
  };
  if (!skipUserMessage) {
    host.addMessage(userMsg);
    host.broadcast({ type: 'message', message: userMsg });
  }

  // info 打断即止：流式开始前已中止则直接返回（无 LLM 调用）
  const abortSignal = host.getAbortSignal();
  if (abortSignal?.aborted) {
    return;
  }

  const rail = host.getRail();
  const system = buildDiscussionSystemPrompt(host.getDepth(), rail);
  // info 流式输入：追加用户消息后的完整历史（剥离 discarded/截断边界）+ Rail 状态尾块
  const llmMessages = [
    ...toTurnMessages(buildDiscussionMessages(host.getMessages())),
    { role: 'user' as const, content: railSummaryBlock(rail) },
  ];
  const turnId = makeTurnId();
  const segmenter = new SentenceSegmenter();
  const ttsEpoch = host.getTtsEpoch();
  /** 完整回复累积 */
  let fullReply = '';
  try {
    for await (const chunk of deps.streamText({ system, messages: llmMessages, abortSignal })) {
      // info 工具调用步：广播 agent-working 状态事件后继续（不产出文本）
      if (chunk.type === 'tool-call') {
        host.broadcast({ type: 'agent-working', toolName: chunk.toolName });
        continue;
      }
      // info 每个增量：广播 llm-delta + 喂切句器，成句即入 TTS 队列
      fullReply += chunk.textDelta;
      host.broadcast({ type: 'llm-delta', turnId, delta: chunk.textDelta });
      const sentences = segmenter.push(chunk.textDelta);
      for (const sentence of sentences) {
        host.getTtsQueue().enqueue(sentence, ttsEpoch);
      }
      // info 中断时停止迭代，已收 delta 保留处理
      if (abortSignal?.aborted) {
        break;
      }
    }
  } catch (err) {
    // info 中止异常（AbortError）按打断语义静默返回，不做 Rail/变更检测
    if (abortSignal?.aborted) {
      return;
    }
    const message = err instanceof Error ? err.message : String(err);
    host.broadcast({ type: 'error', code: 'llm-error', message });
    return;
  }
  // info 流后再次校验：中断路径不追加 assistant 消息、不做提取
  if (abortSignal?.aborted) {
    return;
  }
  // info 冲出切句器残余（末句无终止符时也会入队）
  const tailSentences = segmenter.flush();
  for (const sentence of tailSentences) {
    host.getTtsQueue().enqueue(sentence, ttsEpoch);
  }

  // info 追加 assistant 完整回复入历史并广播
  const assistantMsg: DiscussionMessage = {
    id: generateMessageId(),
    role: 'assistant',
    kind: 'text',
    text: fullReply,
    createdAt: Date.now(),
  };
  host.addMessage(assistantMsg);
  host.broadcast({ type: 'message', message: assistantMsg });

  // info Rail 提取：await 完成（携带含 assistant 回复的对话历史；失败保持原 rail 不广播）
  try {
    const railText = await deps.generateOnce({
      system,
      prompt: buildRailExtractionPrompt(rail),
      messages: toTurnMessages(buildDiscussionMessages(host.getMessages())),
      abortSignal,
    });
    const nextRail = parseRailJson(railText);
    if (nextRail) {
      host.setRail(nextRail);
      host.broadcast({ type: 'rail', rail: nextRail });
    }
  } catch {
    // info Rail 提取失败保持原 rail，不打断回合
  }

  // info Rail 提取后再查中断：已打断则不启动变更检测（Minor 修复：await 后补 abort 检查）
  if (abortSignal?.aborted) {
    return;
  }

  // info 根问题变更检测：仅锁定后执行；后台并行不阻塞回合返回，8s 超时放弃
  if (rail.rootQuestion !== UNLOCKED_ROOT_QUESTION) {
    void detectRootQuestionChange(host, deps, rail, system, abortSignal);
  }
}

/** 后台根问题变更检测：解析成功且确有变更才广播 pending-change */
async function detectRootQuestionChange(
  host: DiscussionTurnHost,
  deps: DiscussionTurnDeps,
  rail: DiscussionRail,
  system: string,
  abortSignal: AbortSignal | undefined,
): Promise<void> {
  const timeoutSignal = AbortSignal.timeout(CHANGE_DETECT_TIMEOUT_MS);
  // info 外部打断与超时任一触发即中止（组合信号；环境不支持时回退仅超时）
  const combined = abortSignal ? AbortSignal.any([abortSignal, timeoutSignal]) : timeoutSignal;
  try {
    const text = await deps.generateOnce({
      system,
      prompt: buildChangeDetectionPrompt(rail.rootQuestion),
      messages: toTurnMessages(buildDiscussionMessages(host.getMessages())),
      abortSignal: combined,
    });
    const change = parseChangeDetection(text);
    if (!change) {
      return;
    }
    const newQuestion = change.newQuestion.trim();
    if (change.changed && newQuestion.length > 0 && newQuestion !== rail.rootQuestion) {
      host.broadcast({
        type: 'pending-change',
        change: {
          id: `chg-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
          oldQuestion: rail.rootQuestion,
          newQuestion,
          status: 'pending',
        },
      });
    }
  } catch {
    // info 超时/打断/失败静默放弃（非关键路径）
  }
}
