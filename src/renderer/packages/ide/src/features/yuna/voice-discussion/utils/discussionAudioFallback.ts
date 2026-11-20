/**
 * 语音讨论 TTS 降级播放器：解码不可用时以 <audio> 元素 data URL 顺序队列播放，
 * onended 接续下一帧；受停止代际与 epoch 拒线控制，Web Audio 有活跃源时等待排空再起播。
 */

/** 降级队列条目 */
interface AudioQueueEntry {
  /** 停止代际（stopAll 代际核对） */
  generation: number;
  /** 帧世代（epoch 拒线核对） */
  epoch: number;
  /** 句 id */
  sentenceId: number;
  /** 数据 URL（data:<mime>;base64,<audio>） */
  url: string;
}

/** 待入队的音频条目（调用方已完成帧校验） */
export interface AudioFallbackInput {
  /** 数据 URL */
  url: string;
  /** 句 id */
  sentenceId: number;
}

/** 降级播放器宿主回调 */
export interface DiscussionAudioFallbackCallbacks {
  /** speaking 变化上抛 */
  onSpeakingChange: (speaking: boolean) => void;
  /** 进度句 id 上抛 */
  onProgressSentence: (sentenceId: number) => void;
  /** Web Audio 是否仍有活跃源（有则等待排空再起播） */
  hasWebSources: () => boolean;
  /** 条目是否已过期（停止代际不符或世代已推进） */
  isEntryStale: (generation: number, epoch: number) => boolean;
}

/** 语音讨论 TTS 降级播放器（<audio> 顺序队列） */
export class DiscussionAudioFallback {
  /** 宿主回调 */
  private readonly callbacks: DiscussionAudioFallbackCallbacks;
  /** 待播队列 */
  private readonly queue: AudioQueueEntry[] = [];
  /** 当前播放中的 audio 元素 */
  private el: HTMLAudioElement | null = null;

  constructor(callbacks: DiscussionAudioFallbackCallbacks) {
    this.callbacks = callbacks;
  }

  /** 是否仍有播放内容（播放中元素或排队） */
  isBusy(): boolean {
    return this.el !== null || this.queue.length > 0;
  }

  /** 清空队列并停掉播放中元素（stopAll / dispose 用） */
  clear(): void {
    this.queue.length = 0;
    const el = this.el;
    if (el) {
      el.onended = null;
      el.onerror = null;
      try {
        el.pause();
      } catch {
        // info 暂停异常忽略
      }
    }
    this.el = null;
  }

  /** 句子逐帧入队（顺序播放即还原多帧整句）并尝试起播 */
  enqueue(entries: AudioFallbackInput[], generation: number, epoch: number): void {
    for (const entry of entries) {
      this.queue.push({ generation, epoch, sentenceId: entry.sentenceId, url: entry.url });
    }
    this.callbacks.onSpeakingChange(this.isBusy());
    this.tryPlay();
  }

  /** 当句结束/失败后的恢复：出队并接续下一句（迟到回调经 el 比对拒线） */
  private advanceFromEl(el: HTMLAudioElement): void {
    // info 非 当前 元素（clear 或已推进）的迟到回调直接忽略，防双重出队
    if (this.el !== el) {
      return;
    }
    el.onended = null;
    el.onerror = null;
    this.el = null;
    this.queue.shift();
    this.tryPlay();
    this.callbacks.onSpeakingChange(this.isBusy());
  }

  /** 启动队列头部播放（Web Audio 有活跃源时等待排空，避免双路同时出声） */
  tryPlay(): void {
    while (this.el === null && !this.callbacks.hasWebSources() && this.queue.length > 0) {
      const entry = this.queue[0];
      // info 停止代际或世代已过期的队列头直接出队
      if (this.callbacks.isEntryStale(entry.generation, entry.epoch)) {
        this.queue.shift();
        continue;
      }
      const el = document.createElement('audio');
      el.src = entry.url;
      // info 播完接续下一句
      el.onended = () => this.advanceFromEl(el);
      // info data 加载/解码失败按当句结束处理，防止队列头卡死阻塞后续句
      el.onerror = () => this.advanceFromEl(el);
      this.el = el;
      this.callbacks.onProgressSentence(entry.sentenceId);
      try {
        const played = el.play();
        if (played) {
          // info play() 拒绝（自动播放策略等）走同一恢复路径，避免队列停摆
          void played.catch(() => this.advanceFromEl(el));
        }
      } catch {
        // info 播放启动同步异常忽略，等待 onerror / 拒绝回调恢复队列
      }
      break;
    }
  }
}
