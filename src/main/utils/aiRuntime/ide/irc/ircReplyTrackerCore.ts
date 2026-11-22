// info IRC 回复状态跟踪：直接提问、进度承诺、直接回复与任务结果代答
import type { IrcMessage } from './ircMailboxCore';

// info 发送序号（同一毫秒内按发送顺序结算回复状态）
export interface IrcSendMark {
  // info 发送时间戳
  ts: number;
  // info 发送序号
  seq: number;
}

// info 回复状态跟踪器
export class IrcReplyTracker {
  // info 最近一次成功投递（from→to→mark）
  private readonly lastSent = new Map<string, Map<string, IrcSendMark>>();
  // info 最近一次直接发送（非广播/非进度/非唤醒中转）
  private readonly lastDirect = new Map<string, Map<string, IrcSendMark>>();
  // info 最近一次非广播回复（含唤醒中转）
  private readonly lastReply = new Map<string, Map<string, IrcSendMark>>();
  // info 最近一次进度注（承诺随后有正式回复）
  private readonly lastProgress = new Map<string, Map<string, IrcSendMark>>();
  // info 最近一次任务结果代答（子任务结算视为其回复）
  private readonly lastJobReply = new Map<string, Map<string, IrcSendMark>>();
  // info 发送序号（同一毫秒内保持先后）
  private sendSeq = 0;

  // info 取下一个发送标记（投递前取，保证回复顺序）
  nextMark(ts: number): IrcSendMark {
    this.sendSeq += 1;
    return { ts, seq: this.sendSeq };
  }

  // info 记录成功投递后的回复状态
  recordDelivery(message: IrcMessage, mark: IrcSendMark): void {
    const base = { from: message.from, to: message.to, mark };
    if (message.progress) {
      this.recordMark({ ...base, table: this.lastProgress });
      return;
    }
    this.recordMark({ ...base, table: this.lastSent });
    if (message.broadcast) {
      return;
    }
    this.recordMark({ ...base, table: this.lastReply });
    if (!message.wakeRelay) {
      this.recordMark({ ...base, table: this.lastDirect });
    }
  }

  // info 记录发送标记（同一目标保留序号更新的一次）
  private recordMark(input: {
    table: Map<string, Map<string, IrcSendMark>>;
    from: string;
    to: string;
    mark: IrcSendMark;
  }): void {
    const { table, from, to, mark } = input;
    let sent = table.get(from);
    if (!sent) {
      sent = new Map();
      table.set(from, sent);
    }
    if ((sent.get(to)?.seq ?? 0) < mark.seq) {
      sent.set(to, mark);
    }
  }

  // info 把子任务结算记作 from 对 to 的回复
  recordReply(from: string, to: string): void {
    this.recordMark({
      table: this.lastJobReply,
      from,
      to,
      mark: { ts: Date.now(), seq: ++this.sendSeq },
    });
  }

  // info 取 from 最近一次成功发给 to 的时刻（无投递返回 undefined）
  lastMessageAt(from: string, to: string): number | undefined {
    return this.lastSent.get(from)?.get(to)?.ts;
  }

  // info 自 sinceTs 起 from 是否成功发给过 to（含进度注）
  sentSince(from: string, to: string, sinceTs: number): boolean {
    const sent = this.lastSent.get(from)?.get(to);
    const progress = this.lastProgress.get(from)?.get(to);
    return (sent?.ts ?? -1) >= sinceTs || (progress?.ts ?? -1) >= sinceTs;
  }

  // info 列出 sinceTs 起仍未获回复的直接提问
  unansweredSends(
    from: string,
    sinceTs: number,
  ): Array<{ to: string; sentAt: number; promised: boolean }> {
    const sends = this.lastDirect.get(from);
    if (!sends) {
      return [];
    }
    const unanswered: Array<{ to: string; sentAt: number; promised: boolean }> = [];
    for (const [to, sent] of sends) {
      if (sent.ts < sinceTs) {
        continue;
      }
      // info 回复方向为 to→from；进度承诺方向为 from→to
      const afterReply = (table: Map<string, Map<string, IrcSendMark>>): boolean =>
        (table.get(to)?.get(from)?.seq ?? 0) > sent.seq;
      const promised = (this.lastProgress.get(from)?.get(to)?.seq ?? 0) > sent.seq;
      if (afterReply(this.lastReply) || (!promised && afterReply(this.lastJobReply))) {
        continue;
      }
      unanswered.push({ to, sentAt: sent.ts, promised });
    }
    return unanswered;
  }
}
