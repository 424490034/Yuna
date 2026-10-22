/**
 * 流式 steering 通道（accepted / deferred 双列表）
 *
 * 口径：
 * - 提供方可在当前流式响应中「接受」纠偏消息（`accept`），也可「拒绝」（`reject`）；
 * - **一旦出现 deferred，后续纠偏不得再实时投递**（否则用户消息顺序会被打乱），
 *   必须在下一个边界按序注入；
 * - `wait()` 在已有 deferred 时立即返回（不再等待新输入被实时投递）；
 * - `claim()` 的 accept/reject 只能结算一次（幂等）。
 */

/** 纠偏消息最小形状 */
export interface SteerChannelMessage {
  /** 消息角色 */
  role: string;
  /** 正文 */
  content: string;
}

/** 纠偏领取结论 */
export interface LiveSteerClaim<T extends SteerChannelMessage> {
  /** 提供方视图中的消息 */
  messages: T[];
  /** 接受（进入已投递列表） */
  accept: () => void;
  /** 拒绝（进入延期列表） */
  reject: () => void;
}

/** 队列接口（由宿主注入，保持与既有队列解耦） */
export interface LiveSteeringQueueSource<T extends SteerChannelMessage> {
  /** 等待纠偏入队或中止（不消费） */
  wait(signal: AbortSignal): Promise<void>;
  /** 出队下一批纠偏 */
  take(signal: AbortSignal): Promise<T[]>;
  /** 转为提供方视图；无法纯用户消息表达时返回 undefined */
  toProvider(messages: T[], signal: AbortSignal): Promise<T[] | undefined>;
}

/** 流式 steering 通道 */
export interface LiveSteeringChannel<T extends SteerChannelMessage> {
  /** 已实时投递（顺序 = 队列顺序） */
  readonly accepted: T[];
  /** 已出队但未实时投递（总排在 accepted 之后） */
  readonly deferred: T[];
  /** 等待纠偏入队；已有 deferred 时立即返回 */
  wait(signal: AbortSignal): Promise<void>;
  /** 领取一批纠偏（已有 deferred 或已中止时返回 undefined） */
  claim(signal: AbortSignal): Promise<LiveSteerClaim<T> | undefined>;
}

/**
 * 创建流式 steering 通道
 *
 * @param queue 宿主队列
 * @returns 通道实例
 */
export function createLiveSteeringChannel<T extends SteerChannelMessage>(
  queue: LiveSteeringQueueSource<T>,
): LiveSteeringChannel<T> {
  const accepted: T[] = [];
  const deferred: T[] = [];

  const channel: LiveSteeringChannel<T> = {
    accepted,
    deferred,
    /** 等待纠偏入队；已有 deferred 时只等中止（不再实时投递） */
    async wait(signal: AbortSignal): Promise<void> {
      if (deferred.length === 0) {
        await queue.wait(signal);
        return;
      }
      if (signal.aborted) {
        return;
      }
      // info 已有延期消息：本轮放弃实时投递，只等本轮中止（避免空转与乱序）
      await new Promise<void>((resolve) => {
        signal.addEventListener('abort', () => resolve(), { once: true });
      });
    },
    /** 领取一批纠偏 */
    async claim(signal: AbortSignal): Promise<LiveSteerClaim<T> | undefined> {
      // info 一旦有延期消息，本轮不再实时投递
      if (deferred.length > 0 || signal.aborted) {
        return undefined;
      }
      let messages: T[];
      try {
        messages = await queue.take(signal);
      } catch {
        // info 出队失败：队列自行恢复，本轮不投递
        return undefined;
      }
      if (messages.length === 0) {
        return undefined;
      }
      let providerMessages: T[] | undefined;
      try {
        providerMessages = await queue.toProvider(messages, signal);
      } catch {
        providerMessages = undefined;
      }
      if (!providerMessages) {
        deferred.push(...messages);
        return undefined;
      }
      let settled = false;
      return {
        messages: providerMessages,
        /** 接受（进入已投递列表） */
        accept: (): void => {
          if (settled) {
            return;
          }
          settled = true;
          accepted.push(...messages);
        },
        /** 拒绝（进入延期列表） */
        reject: (): void => {
          if (settled) {
            return;
          }
          settled = true;
          deferred.push(...messages);
        },
      };
    },
  };
  return channel;
}
