// info 语音讨论句级 TTS 队列：串行合成 + epoch 世代打断 + 重试降级
// info 合成函数与广播器均构造注入（不直接依赖 eventBus），保持可测性与调用方接线自由
import type { DiscussionEvent, DiscussionSpeaker } from '../../../../../../shared/ide/discussionSettings';
import type { TtsSynthesisResult } from './ttsEngines';

/** 帧广播回调（由会话核心接 discussionEventBus） */
export type TtsFrameBroadcaster = (evt: DiscussionEvent) => void;

/** 单句合成函数签名（文本 + 可选发言人音色；生效配置由调用方在注入时绑定） */
type SynthesizeFn = (text: string, speaker?: DiscussionSpeaker) => Promise<TtsSynthesisResult>;

/** 退避延时函数签名（默认 setTimeout 实现，测试注入 fake timers 驱动） */
type DelayFn = (ms: number) => Promise<void>;

/** 单句失败重试次数（首次 + 2 次重试） */
const MAX_ATTEMPTS = 3;

/** 未注入合成函数时的占位实现：抛错走重试/跳过路径（生产接线必须注入配置绑定的合成函数） */
async function unboundSynthesize(_text: string, _speaker?: DiscussionSpeaker): Promise<TtsSynthesisResult> {
  throw new Error('tts-synthesize-not-configured');
}

/** 退避间隔（毫秒）：第一次 400，第二次 800 */
const BACKOFF_MS = [400, 800];

/** 连续失败达到该句数触发降级 */
const DEGRADE_AFTER_CONSECUTIVE = 2;

/** 待合成句条目 */
interface PendingSentence {
  /** 句子文本 */
  text: string;
  /** 入队时的世代（广播前校验一致性） */
  epoch: number;
  /** 分配到的句 id（入队即分配保持单调） */
  sentenceId: number;
  /** 发言人音色信息（主持人模式传入；缺省即单助手路径） */
  speaker?: DiscussionSpeaker;
}

/**
 * 句级 TTS 队列：串行合成 + epoch 世代打断 + 重试降级
 */
export class DiscussionTtsQueue {
  /** 广播器（合成成功/跳过/降级事件经此发出） */
  private readonly broadcast: TtsFrameBroadcaster;

  /** 单句合成函数（可注入替身） */
  private readonly synthesizeFn: SynthesizeFn;

  /** 退避延时函数（可注入替身） */
  private readonly delayFn: DelayFn;

  /** 当前世代（enqueue 时按此过滤过期句） */
  private epoch = 0;

  /** 待合成队列（FIFO） */
  private pending: PendingSentence[] = [];

  /** 是否有合成任务在途（串行保证） */
  private draining = false;

  /** 全局句 id 计数器（单调递增，跨世代不复用） */
  private nextSentenceId = 0;

  /** 连续失败计数（达到 2 触发降级） */
  private consecutiveFailures = 0;

  /** 本世代已入队句子文本（按入队顺序；打断截断裁决读取） */
  private enqueuedSentences: string[] = [];

  /** 本世代已广播帧句数（合成完成近似已播；打断截断边界） */
  private spokenCount = 0;

  /** 降级标志（true 期间 enqueue 直接广播文本帧不合成） */
  private degraded = false;

  /** 销毁标志（true 后一切入队/合成/广播终止） */
  private disposed = false;

  /** 在途合成的取消控制器（dispose 时 abort） */
  private inflightAbort: AbortController | null = null;

  /** 构造注入广播器；合成与延时函数可选注入（测试用） */
  constructor(broadcast: TtsFrameBroadcaster, synthesizeFn?: SynthesizeFn, delayFn?: DelayFn) {
    this.broadcast = broadcast;
    // info 队列只关心文本维度，生效配置由调用方在注入时绑定；缺省占位实现走失败路径可见
    this.synthesizeFn = synthesizeFn ?? unboundSynthesize;
    this.delayFn =
      delayFn ??
      ((ms: number) =>
        new Promise<void>((resolve) => {
          setTimeout(resolve, ms);
        }));
  }

  /** 入队一句（epoch 不匹配当前世代直接丢弃）；异步串行合成并广播帧 */
  enqueue(sentence: string, epoch: number, speaker?: DiscussionSpeaker): void {
    // info 销毁后不再接受任何入队
    if (this.disposed) {
      return;
    }
    // info 过期世代静默丢弃
    if (epoch !== this.epoch) {
      return;
    }
    // info 降级期间直接广播文本帧（复用 llm-delta 让字幕流显示），不占合成队列
    if (this.degraded) {
      this.broadcast({ type: 'llm-delta', turnId: 'tts-fallback', delta: sentence });
      return;
    }
    // info 入队即分配句 id，保持全队列单调
    const sentenceId = this.nextSentenceId;
    this.nextSentenceId += 1;
    this.pending.push({ text: sentence, epoch, sentenceId, speaker });
    // info 本世代入队句记录（M3 打断截断裁决数据源）
    this.enqueuedSentences.push(sentence);
    // info 无在途任务时启动串行排空（有在途则由其接力消费）
    if (!this.draining) {
      void this.drain();
    }
  }

  /** 打断：作废当前世代所有在途/待合成句（epoch 由调用方递增后此处按代清理） */
  cancel(): void {
    // info 清空待队；在途结果广播前有 epoch 校验兜底
    this.pending = [];
  }

  /** 发言段边界（新回合起点）：清本世代播报计数与入队记录，残句归属只按本回合截断（不递增世代不打断在途播报） */
  beginSpeech(): void {
    this.enqueuedSentences = [];
    this.spokenCount = 0;
  }

  /** 当前世代 */
  getEpoch(): number {
    return this.epoch;
  }

  /** 本世代已播句数（合成完成近似已播；M3 打断截断边界） */
  getSpokenCount(): number {
    return this.spokenCount;
  }

  /** 本世代已入队句子文本（按入队顺序；M3 打断截断拼接用） */
  getEnqueuedSentences(): string[] {
    return [...this.enqueuedSentences];
  }

  /** 递增世代（打断裁决调用）并清队列，返回新值；降级标志与播报计数一并清除 */
  bumpEpoch(): number {
    this.epoch += 1;
    this.pending = [];
    this.degraded = false;
    this.consecutiveFailures = 0;
    this.enqueuedSentences = [];
    this.spokenCount = 0;
    return this.epoch;
  }

  /** 销毁（会话关闭）：清队列 + 在途合成 abort，此后不再出帧 */
  dispose(): void {
    this.disposed = true;
    this.pending = [];
    if (this.inflightAbort) {
      this.inflightAbort.abort();
      this.inflightAbort = null;
    }
  }

  /** 串行排空：逐句取出合成广播，直至队列清空 */
  private async drain(): Promise<void> {
    this.draining = true;
    while (this.pending.length > 0) {
      const item = this.pending.shift();
      // info 防御：队列可能被 cancel/bumpEpoch 清空
      if (!item) {
        break;
      }
      await this.processItem(item);
    }
    this.draining = false;
  }

  /** 处理单句：重试合成 → 成功广播帧 / 耗尽广播 skip，并维护降级计数 */
  private async processItem(item: PendingSentence): Promise<void> {
    for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt += 1) {
      // info 每次尝试前校验世代与销毁态：过期句不再消耗合成资源
      if (item.epoch !== this.epoch || this.disposed) {
        return;
      }
      try {
        this.inflightAbort = new AbortController();
        const result = await this.synthesizeFn(item.text, item.speaker);
        this.inflightAbort = null;
        // info 合成完成到广播前的竞态窗口：世代已变或已销毁则丢弃
        if (item.epoch !== this.epoch || this.disposed) {
          return;
        }
        this.consecutiveFailures = 0;
        // info M3：合成完成即视为该句已播（近似已播边界；用户可听到的最后一句）
        this.spokenCount += 1;
        this.broadcast({
          type: 'tts-frame',
          epoch: item.epoch,
          sentenceId: item.sentenceId,
          seq: 0,
          final: true,
          audio: result.audio.toString('base64'),
          mime: result.mime,
        });
        return;
      } catch {
        this.inflightAbort = null;
        // info 失败后世代已变/已销毁：不再重试
        if (item.epoch !== this.epoch || this.disposed) {
          return;
        }
        // info 还有重试机会：退避后进入下一次尝试
        if (attempt < MAX_ATTEMPTS - 1) {
          await this.delayFn(BACKOFF_MS[attempt]);
          continue;
        }
      }
    }
    // info 重试耗尽：广播 skip（句 id 已在入队时分配，保持单调）；仅当世代仍有效才计入失败
    if (item.epoch !== this.epoch || this.disposed) {
      return;
    }
    this.broadcast({ type: 'tts-skip', sentenceId: item.sentenceId });
    this.consecutiveFailures += 1;
    // info 连续失败达阈值：广播降级提示并置 degraded（bumpEpoch 清除）
    if (this.consecutiveFailures >= DEGRADE_AFTER_CONSECUTIVE) {
      this.degraded = true;
      this.consecutiveFailures = 0;
      this.broadcast({ type: 'error', code: 'tts-degraded', message: '语音合成连续失败，本轮转文字字幕' });
    }
  }
}
