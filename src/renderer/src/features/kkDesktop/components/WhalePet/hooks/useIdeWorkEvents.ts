import { useCallback, useEffect, useRef } from 'react';
import type { PetSettings } from '../../../../../../../main/utils/petDesktop/petSettings';
import type {
  ThreadUsageSummary,
  HourBucket,
  DayBucket,
} from '../../../../../../../main/utils/petDesktop/petUsageCost';

/** 用量报表负载（📊 看板数据源，与主进程 PetUsageReportPayload 一致） */
export type UsageReportPayload = {
  type: 'usage-report';
  hours: HourBucket[];
  days: DayBucket[];
  recent24h: { total: number; tokens: number; turns: number };
  today: { total: number; tokens: number; turns: number };
  cacheHitRate: number | null;
};

/** ide 工作事件负载（与主进程 petIdeEventBridge 联合形状一致） */
export type PetIdeEvent =
  | { type: 'work-start'; threadId: string; title: string }
  | {
      type: 'work-end';
      threadId: string;
      title: string;
      durationMs: number;
      ok: boolean;
      resultSummary: string;
      usage: ThreadUsageSummary | null;
    }
  | { type: 'work-long'; threadId: string; title: string; durationMs: number }
  | {
      type: 'waiting-input';
      threadId: string;
      title: string;
      inputSummary: string;
    }
  | {
      type: 'subtask-settled';
      taskId: string;
      threadId: string;
      title: string;
      ok: boolean;
      durationMs: number;
      resultSummary: string;
      usage: ThreadUsageSummary | null;
    }
  | { type: 'work-output'; threadId: string; text: string }
  | { type: 'notice'; kind: 'pomodoro' | 'night-care' | 'theater'; text: string }
  | UsageReportPayload
  | { settings: PetSettings };

/** 收工结果负载 */
export type WorkEndResult = {
  /** 任务标题 */
  title: string;
  /** 是否成功完成 */
  ok: boolean;
  /** 用时（毫秒） */
  durationMs: number;
  /** 结果摘要 */
  summary: string;
  /** 归属线程 id（跳转目标） */
  threadId: string;
  /** 本轮 token 用量与费用（ide 用量统计未启用时为 null） */
  usage: ThreadUsageSummary | null;
};

/** 等待输入负载 */
export type WaitingInputPayload = {
  /** 任务标题 */
  title: string;
  /** 输入摘要 */
  inputSummary: string;
  /** 归属线程 id（跳转目标） */
  threadId: string;
};

/** 长任务负载 */
export type WorkLongPayload = {
  /** 任务标题 */
  title: string;
  /** 已运行时长（毫秒） */
  durationMs: number;
  /** 归属线程 id（跳转目标） */
  threadId: string;
};

/** 子任务终态负载 */
export type SubTaskSettledPayload = {
  /** 任务标题 */
  title: string;
  /** 是否成功 */
  ok: boolean;
  /** 用时（毫秒） */
  durationMs: number;
  /** 结果摘要 */
  summary: string;
  /** 归属线程 id（跳转目标） */
  threadId: string;
  /** 子任务用量与费用（无数据为 null） */
  usage: ThreadUsageSummary | null;
};

/** 事件回调集合 */
export type IdeWorkEventCallbacks = {
  /** 开工 */
  onWorkStart: (title: string) => void;
  /** 收工（含标题与结果信息） */
  onWorkEnd: (result: WorkEndResult) => void;
  /** 长任务超时 */
  onWorkLong: (payload: WorkLongPayload) => void;
  /** 等待输入 */
  onWaitingInput: (payload: WaitingInputPayload) => void;
  /** 子任务终态 */
  onSubTaskSettled: (payload: SubTaskSettledPayload) => void;
  /** 工作输出打字机文本 */
  onWorkOutput: (text: string) => void;
  /** 本地提醒（番茄钟/深夜关怀/小剧场） */
  onNotice: (kind: 'pomodoro' | 'night-care' | 'theater', text: string) => void;
  /** 用量报表（📊 看板数据源） */
  onUsageReport: (report: UsageReportPayload) => void;
  /** 设置快照推送 */
  onSettings: (settings: PetSettings) => void;
};

/** 毫秒转人类可读时长（X分X秒） */
export const formatDuration = (durationMs: number): string => {
  const totalSeconds = Math.max(0, Math.floor(durationMs / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  if (minutes === 0) {
    return `${seconds} 秒`;
  }
  return `${minutes} 分 ${seconds} 秒`;
};

/** 判定负载是否为设置快照（settings 负载无 type 字段，以字段存在性区分） */
const isSettingsPayload = (
  event: PetIdeEvent,
): event is Extract<PetIdeEvent, { settings: PetSettings }> => {
  return 'settings' in event;
};

/** 订阅主进程 ide 工作事件（preload pet 频道；浏览器环境静默） */
export const useIdeWorkEvents = (callbacks: IdeWorkEventCallbacks): void => {
  /** 回调引用（避免监听器闭包过期） */
  const callbacksRef = useRef(callbacks);
  callbacksRef.current = callbacks;

  /** 稳定的分发函数 */
  const dispatch = useCallback((payload: unknown) => {
    const event = payload as PetIdeEvent | null;
    if (!event || typeof event !== 'object') {
      return;
    }
    // info 设置快照负载：无 type 字段，按 settings 字段分发
    if (isSettingsPayload(event)) {
      callbacksRef.current.onSettings(event.settings);
      return;
    }
    if (typeof event.type !== 'string') {
      return;
    }
    switch (event.type) {
      case 'work-start':
        callbacksRef.current.onWorkStart(event.title);
        break;
      case 'work-end':
        callbacksRef.current.onWorkEnd({
          title: event.title,
          ok: event.ok,
          durationMs: event.durationMs,
          summary: event.resultSummary,
          threadId: event.threadId,
          usage: event.usage ?? null,
        });
        break;
      case 'work-long':
        callbacksRef.current.onWorkLong({
          title: event.title,
          durationMs: event.durationMs,
          threadId: event.threadId,
        });
        break;
      case 'waiting-input':
        callbacksRef.current.onWaitingInput({
          title: event.title,
          inputSummary: event.inputSummary,
          threadId: event.threadId,
        });
        break;
      case 'subtask-settled':
        callbacksRef.current.onSubTaskSettled({
          title: event.title,
          ok: event.ok,
          durationMs: event.durationMs,
          summary: event.resultSummary,
          threadId: event.threadId,
          usage: event.usage ?? null,
        });
        break;
      case 'work-output':
        callbacksRef.current.onWorkOutput(event.text);
        break;
      case 'notice':
        callbacksRef.current.onNotice(event.kind, event.text);
        break;
      case 'usage-report':
        callbacksRef.current.onUsageReport(event);
        break;
      default:
        break;
    }
  }, []);

  /** 挂载订阅，卸载退订 */
  useEffect(() => {
    const unsubscribe = window.electron?.pet?.onEvent(dispatch);
    return () => {
      unsubscribe?.();
    };
  }, [dispatch]);
};
