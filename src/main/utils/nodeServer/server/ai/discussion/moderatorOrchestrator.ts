// info 主持人模式轮次编排：分析（主持人小模型）→ 主持人插话 → 专家顺序发言 → Rail 提取（每轮一次）
// info 分析失败返回 false 由调用方降级单助手直答；converge 幂等收敛；打断后下一段语音重新由主持人调度
import type {
  DesignBrief,
  DiscussionMessage,
  DiscussionSpeaker,
  ModeratorParticipant,
} from '../../../../../../shared/ide/discussionSettings';
import type { BuiltinTeamExpertSummary } from '../../../../aiRuntime/ide/team/builtinTeamCatalog';
import type { DiscussionSessionState } from './discussionSessionHost';
import type { SessionActionContext } from './discussionSessionActions';
import { analyzeModerator } from './discussionModerator';
import { buildModeratorRosterText } from './moderatorRoster';
import { SentenceSegmenter } from './sentenceSplitter';
import { buildExpertSpeechPrompt, buildRailExtractPrompt, parseRailExtraction } from './moderatorPrompts';
import { publishRoster, updateRosterStatus } from './moderatorRosterState';
import { runModeratorSpeechTurn } from './moderatorTurn';

/** 主持人发言角色（字幕 chip 与音色映射共用） */
export const MODERATOR_SPEAKER: DiscussionSpeaker = { id: 'moderator', name: '主持人', roleType: 'moderator' };

/** 编排依赖（默认真实现；测试注入 mock） */
export interface ModeratedTurnDeps {
  /** 内置专家目录（角色解析与名录构建） */
  loadCatalog: () => { experts: BuiltinTeamExpertSummary[] };
  /** 主持人分析（Task 2.2；外部中止信号经第三参透传） */
  analyze: typeof analyzeModerator;
  /** 发言回合（Task 2.4） */
  runSpeechTurn: typeof runModeratorSpeechTurn;
  /** 单次文本生成（主持人分析与 Rail 提取共用；与 DiscussionTurnDeps.generateOnce 同形） */
  generateOnce: (opts: { system: string; prompt: string; messages?: { role: 'user' | 'assistant'; content: string }[]; maxOutputTokens?: number; abortSignal?: AbortSignal }) => Promise<string>;
  /** 结束收敛（幂等在动作层） */
  endSession: (ctx: SessionActionContext, sessionId: string) => Promise<DesignBrief>;
}

/** 构建默认编排依赖（惰性动态加载 chatDeps，避免测试拖入依赖链） */
async function defaultDeps(): Promise<ModeratedTurnDeps> {
  const { scanBuiltinTeamCatalogSync } = await import('../../../../aiRuntime/ide/team/builtinTeamCatalog');
  const chatDeps = await import('./chatDeps');
  return {
    loadCatalog: () => {
      const catalog = scanBuiltinTeamCatalogSync();
      return { experts: catalog.experts };
    },
    analyze: analyzeModerator,
    runSpeechTurn: (ctx, state, opts) => runModeratorSpeechTurn(ctx, state, opts),
    generateOnce: (opts) => chatDeps.defaultDiscussionTurnDeps.generateOnce(opts),
    endSession: (ctx, sessionId) => import('./discussionSessionActions').then((m) => m.endSession(ctx, sessionId)),
  };
}

/** 字典序消息 id 序号（msg-moderator-<n>，进程内单调） */
let moderatorMsgSeq = 0;

/**
 * 运行一轮主持人编排
 * @returns true=编排已接管本回合；false=分析失败降级，调用方走单助手直答
 */
export async function runModeratedTurn(
  ctx: SessionActionContext,
  state: DiscussionSessionState,
  opts: { text: string; abortSignal?: AbortSignal },
  deps?: ModeratedTurnDeps,
): Promise<boolean> {
  const d = deps ?? (await defaultDeps());
  const abortSignal = opts.abortSignal;
  if (abortSignal?.aborted) {
    return true;
  }
  // info 分析阶段先点亮主持人，避免用户面对空台干等
  publishRoster(ctx, state, [{ speaker: MODERATOR_SPEAKER, status: 'analyzing' }]);
  // info 组装 LLM 历史：text 消息 + file 消息镜像为 user text（附件内容内联，与线程桥语义一致；否则专家回合 messages 为空抛 InvalidPromptError 且专家看不到需求）
  const llmMessages = state.messages
    .map((m): { role: 'user' | 'assistant'; content: string } | null => {
      if (m.kind === 'text') {
        return { role: m.role as 'user' | 'assistant', content: m.text };
      }
      if (m.kind === 'file' && m.attachment) {
        return { role: 'user', content: `[附件] ${m.attachment.name}\n${m.attachment.content}` };
      }
      return null;
    })
    .filter((m): m is { role: 'user' | 'assistant'; content: string } => m !== null);
  // info 编排历史（主持人分析输入）：去掉刚入历史的最新用户消息（question 单独传）
  const history = llmMessages.slice(0, -1).map((m) => ({ role: m.role, text: m.content }));

  // info ①主持人分析：20s 超时 + 外部打断信号合并（打断即中止不再空跑）+ 失败 null（调用方降级）
  const experts = d.loadCatalog().experts;
  const decision = await d.analyze(
    {
      question: opts.text,
      history,
      roster: buildModeratorRosterText({ experts }),
      validIds: experts.map((e) => e.assignmentKey),
      depth: state.depth,
    },
    { analyzeOnce: (o) => d.generateOnce({
      system: o.system,
      // info 分析输入为单条 user 消息：content 映射为 prompt，messages 置空走 prompt 通道
      prompt: o.messages[o.messages.length - 1]?.content ?? '',
      messages: o.messages.slice(0, -1),
      maxOutputTokens: o.maxOutputTokens,
      abortSignal: o.abortSignal,
    }) },
    abortSignal,
  );
  // info 打断优先于降级：分析期间被打断视为回合终止（回主持人重新调度），不广播 fallback
  if (!decision) {
    if (abortSignal?.aborted) {
      return true;
    }
    updateRosterStatus(ctx, state, MODERATOR_SPEAKER.id, 'failed');
    ctx.publish(
      { type: 'moderator-fallback', message: '主持人调度暂不可用，本轮由助手直接回答' },
      state.sessionId,
    );
    return false;
  }
  if (abortSignal?.aborted) {
    return true;
  }
  // info converge：广播主持人收敛宣告后幂等收敛（endSession 重复调用复用首次收敛）
  if (decision.converge) {
    updateRosterStatus(ctx, state, MODERATOR_SPEAKER.id, 'speaking');
    publishModeratorText(ctx, state, '各位的讨论已经足够充分，我来汇总本轮结论并生成设计简报。', abortSignal);
    await d.endSession(ctx, state.sessionId);
    updateRosterStatus(ctx, state, MODERATOR_SPEAKER.id, 'done');
    return true;
  }

  // info 点名后本轮专家同时进入思考态，后续逐个切发言中/已完成
  const selected = decision.nextSpeakers
    .map((speakerId) => experts.find((e) => e.assignmentKey === speakerId))
    .filter((expert): expert is BuiltinTeamExpertSummary => Boolean(expert))
    .map<ModeratorParticipant>((expert) => ({
      speaker: { id: expert.assignmentKey, name: expert.name, roleType: expert.roleType },
      status: 'thinking',
    }));
  publishRoster(ctx, state, [
    { speaker: MODERATOR_SPEAKER, status: decision.moderatorSpeaks ? 'speaking' : 'done' },
    ...selected,
  ]);

  // info ②主持人插话（先于专家发言；split 成句入 TTS 带主持人音色）
  if (decision.moderatorSpeaks && decision.moderatorText) {
    publishModeratorText(ctx, state, decision.moderatorText, abortSignal);
  }
  if (decision.moderatorSpeaks) {
    updateRosterStatus(ctx, state, MODERATOR_SPEAKER.id, 'done');
  }

  // info ③专家顺序发言：名录解析（未命中跳过）+ 打断即止（后续专家不再调度）
  for (const participant of selected) {
    if (abortSignal?.aborted) {
      break;
    }
    const expert = experts.find((e) => e.assignmentKey === participant.speaker.id);
    if (!expert) {
      continue;
    }
    updateRosterStatus(ctx, state, participant.speaker.id, 'speaking');
    try {
      await d.runSpeechTurn(ctx, state, {
        speaker: { id: expert.assignmentKey, name: expert.name, roleType: expert.roleType },
        systemPrompt: buildExpertSpeechPrompt(expert, state.depth),
        messages: llmMessages,
        abortSignal,
      });
    } catch (error) {
      updateRosterStatus(ctx, state, participant.speaker.id, 'failed');
      throw error;
    }
    updateRosterStatus(ctx, state, participant.speaker.id, abortSignal?.aborted ? 'skipped' : 'done');
  }

  // info ④Rail 提取（每轮一次，轮次末；打断后跳过）：失败保持原 rail 静默
  if (!abortSignal?.aborted) {
    try {
      const raw = await d.generateOnce({ system: buildRailExtractPrompt(), prompt: '', messages: llmMessages, abortSignal });
      const parsed = parseRailExtraction(raw);
      if (parsed) {
        if (parsed.focus !== undefined) {
          state.rail.focus = parsed.focus;
        }
        if (parsed.rootQuestion !== undefined && parsed.rootQuestion.length > 0) {
          state.rail.rootQuestion = parsed.rootQuestion;
        }
        if (parsed.you !== undefined) {
          state.rail.you = parsed.you;
        }
        if (parsed.understanding !== undefined) {
          state.rail.understanding = parsed.understanding;
        }
        if (parsed.advice !== undefined) {
          state.rail.advice = parsed.advice;
        }
        ctx.publish({ type: 'rail', rail: state.rail }, state.sessionId);
      }
    } catch {
      // info Rail 提取失败保持原值（不广播不阻塞）
    }
  }
  return true;
}

/** 发布一条主持人消息：切句入 TTS（主持人音色）+ 字幕消息入历史并广播 */
function publishModeratorText(
  ctx: SessionActionContext,
  state: DiscussionSessionState,
  text: string,
  abortSignal?: AbortSignal,
): void {
  // info 世代快照：入队句在打断（bumpEpoch）后由队列侧清队
  const ttsEpoch = state.ttsEpoch;
  const segmenter = new SentenceSegmenter();
  for (const sentence of segmenter.push(text)) {
    if (abortSignal?.aborted) {
      break;
    }
    state.ttsQueue.enqueue(sentence, ttsEpoch, MODERATOR_SPEAKER);
  }
  for (const sentence of segmenter.flush()) {
    if (!abortSignal?.aborted) {
      state.ttsQueue.enqueue(sentence, ttsEpoch, MODERATOR_SPEAKER);
    }
  }
  moderatorMsgSeq += 1;
  const message: DiscussionMessage = {
    id: `msg-moderator-${Date.now()}-${moderatorMsgSeq}`,
    role: 'assistant',
    kind: 'text',
    text,
    speaker: MODERATOR_SPEAKER,
    createdAt: Date.now(),
  };
  state.messages.push(message);
  ctx.publish({ type: 'message', message }, state.sessionId);
}
