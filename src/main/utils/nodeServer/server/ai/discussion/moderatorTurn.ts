// info 主持人/专家发言回合：角色专属 systemPrompt + 工具流式生成 → 切句 TTS（带 speaker 音色）→ 字幕消息（带 speaker）
// info 与 chat.ts runDiscussionTurn 同构但更轻：无用户消息入历史、无 Rail 提取（Rail/根问题检测由编排层每轮一次）
import type { DiscussionMessage, DiscussionSpeaker } from '../../../../../../shared/ide/discussionSettings';
import type { DiscussionSessionState } from './discussionSessionHost';
import type { SessionActionContext } from './discussionSessionActions';
import type { DiscussionTurnDeps } from './chat';
import { SentenceSegmenter } from './sentenceSplitter';

/** 发言回合输入 */
export interface ModeratorSpeechTurnOptions {
  /** 发言人（主持人或专家；决定 TTS 音色与字幕 chip） */
  speaker: DiscussionSpeaker;
  /** 角色专属 systemPrompt（编排层构建） */
  systemPrompt: string;
  /** 对话历史（user/assistant 角色，编排层组装） */
  messages: { role: 'user' | 'assistant'; content: string }[];
  /** 回合中止信号（打断时外部 abort） */
  abortSignal?: AbortSignal;
}

/** 生成消息 id（msg-<时间戳>-<随机串>，与 chat.ts 同构） */
function generateMessageId(): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `msg-${Date.now()}-${rand}`;
}

/** 回合 id 序号（进程内单调递增） */
let turnIdSeq = 0;

/** 生成回合 id（turn-<时间戳>-<序号>） */
function makeTurnId(): string {
  turnIdSeq += 1;
  return `turn-${Date.now()}-${turnIdSeq}`;
}

/**
 * 运行一个主持人/专家发言回合（流式生成 → llm-delta + agent-working 广播 → 切句 TTS 带 speaker → 字幕消息带 speaker）
 * @param ctx 动作层上下文（广播与状态表）
 * @param state 会话内部状态（消息历史/TTS 队列/世代）
 * @param opts 发言回合输入
 * @param deps 回合依赖（缺省惰性取 chatDeps 默认实现；测试注入 mock）
 */
export async function runModeratorSpeechTurn(
  ctx: SessionActionContext,
  state: DiscussionSessionState,
  opts: ModeratorSpeechTurnOptions,
  deps?: DiscussionTurnDeps,
): Promise<void> {
  // info 依赖解析：显式注入优先；缺省时惰性动态加载 chatDeps（避免测试拖入 aiRuntime 依赖链）
  const turnDeps = deps ?? (await import('./chatDeps')).defaultDiscussionTurnDeps;
  // info 流式开始前已中止则直接返回（无 LLM 调用）
  const abortSignal = opts.abortSignal;
  if (abortSignal?.aborted) {
    return;
  }
  const turnId = makeTurnId();
  const segmenter = new SentenceSegmenter();
  const ttsEpoch = state.ttsEpoch;
  /** 完整回复累积 */
  let fullReply = '';
  try {
    for await (const chunk of turnDeps.streamText({ system: opts.systemPrompt, messages: opts.messages, abortSignal })) {
      // info 工具调用步：广播带 speaker 的 agent-working 后继续（字幕显示「{角色名} 正在查询…」）
      if (chunk.type === 'tool-call') {
        ctx.publish({ type: 'agent-working', toolName: chunk.toolName, speaker: opts.speaker }, state.sessionId);
        continue;
      }
      fullReply += chunk.textDelta;
      ctx.publish({ type: 'llm-delta', turnId, delta: chunk.textDelta }, state.sessionId);
      // info 成句即入 TTS 队列并携带 speaker（音色映射在合成层解析）
      for (const sentence of segmenter.push(chunk.textDelta)) {
        state.ttsQueue.enqueue(sentence, ttsEpoch, opts.speaker);
      }
      // info 中断时停止迭代，已收 delta 保留处理
      if (abortSignal?.aborted) {
        break;
      }
    }
  } catch (err) {
    // info 中止异常按打断语义静默返回
    if (abortSignal?.aborted) {
      return;
    }
    const message = err instanceof Error ? err.message : String(err);
    ctx.publish({ type: 'error', code: 'llm-error', message }, state.sessionId);
    return;
  }
  // info 流后再次校验：中断路径不追加字幕消息
  if (abortSignal?.aborted) {
    return;
  }
  // info 冲出切句器残余（末句无终止符时也会入队）
  for (const sentence of segmenter.flush()) {
    state.ttsQueue.enqueue(sentence, ttsEpoch, opts.speaker);
  }
  // info 空回复不入字幕历史；打断/世代变化（期间被打断）也不回写
  if (fullReply.trim().length > 0 && state.ttsEpoch === ttsEpoch) {
    const speakerMsg: DiscussionMessage = {
      id: generateMessageId(),
      role: 'assistant',
      kind: 'text',
      text: fullReply,
      speaker: opts.speaker,
      createdAt: Date.now(),
    };
    state.messages.push(speakerMsg);
    ctx.publish({ type: 'message', message: speakerMsg }, state.sessionId);
  }
}
