import { useCallback, useEffect, useRef } from 'react';
import type { PetSettings, PriceCurrency } from '../../../../../../../main/utils/petDesktop/petSettings';
import type {
  ThreadUsageSummary,
  HourBucket,
  DayBucket,
} from '../../../../../../../main/utils/petDesktop/petUsageCost';

/** 用量报表负载（📊 看板数据源，与主进程 PetUsageReportPayload 一致） */
export type UsageReportPayload = {
  type: 'usage-report';
  currency: PriceCurrency;
  hours: HourBucket[];
  days: DayBucket[];
  recent24h: { total: number; tokens: number; turns: number; currency: PriceCurrency };
  today: { total: number; tokens: number; turns: number; currency: PriceCurrency };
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
  | { type: 'notice'; kind: 'pomodoro' | 'night-care'; text: string }
  | {
      type: 'download-notice';
      kind: 'task' | 'operation' | 'engine';
      ok: boolean;
      title: string;
      body: string;
      speech: string;
    }
  | UsageReportPayload
  | {
      type: 'tool-event';
      threadId: string;
      phase: 'start' | 'done' | 'fail';
      toolName: string;
      toolLabel: string;
      summary: string;
      durationMs?: number;
    }
  | { type: 'milestone'; kind: 'git-commit' | 'tests-pass'; text: string; threadId: string | null }
  | { type: 'interaction'; threadId: string; kind: 'input' | 'approval'; title: string }
  | { type: 'turn-failed'; threadId: string; title: string; error: string }
  | { type: 'voice-settings-changed' }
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

/** 下载通知负载 */
export type DownloadNoticePayload = {
  /** 通知类别（task=任务状态；operation=用户操作；engine=引擎状态） */
  kind: 'task' | 'operation' | 'engine';
  /** 是否成功 */
  ok: boolean;
  /** 标题 */
  title: string;
  /** 详情 */
  body: string;
  /** 语音播报文本 */
  speech: string;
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
  /** 本地提醒（番茄钟/深夜关怀） */
  onNotice: (kind: 'pomodoro' | 'night-care', text: string) => void;
  /** 下载通知（任务/操作/引擎） */
  onDownloadNotice?: (payload: DownloadNoticePayload) => void;
  /** 用量报表（📊 看板数据源） */
  onUsageReport: (report: UsageReportPayload) => void;
  /** 设置快照推送 */
  onSettings: (settings: PetSettings) => void;
  /** 工具级事件（深度联动；可选，缺省忽略） */
  onToolEvent?: (payload: {
    threadId: string;
    phase: 'start' | 'done' | 'fail';
    toolLabel: string;
    summary: string;
    durationMs?: number;
  }) => void;
  /** 里程碑事件（git 提交/测试通过；可选） */
  onMilestone?: (payload: { kind: 'git-commit' | 'tests-pass'; text: string; threadId: string | null }) => void;
  /** 等待人工交互（用户输入/审批门；可选） */
  onInteraction?: (payload: { threadId: string; kind: 'input' | 'approval'; title: string }) => void;
  /** 轮次失败（可选） */
  onTurnFailed?: (payload: { threadId: string; title: string; error: string }) => void;
  /** 语音设置变更（可选；用于重取 TTS 音量/引擎自检） */
  onVoiceSettingsChanged?: () => void;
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

/** 订阅主进程 ide 工作事件（preload pet 频道；浏览器环境静默；enabled=false 时不订阅，用于多窗口去重） */
export const useIdeWorkEvents = (
  callbacks: IdeWorkEventCallbacks,
  enabled = true,
): void => {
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
      case 'download-notice':
        callbacksRef.current.onDownloadNotice?.({
          kind: event.kind,
          ok: event.ok,
          title: event.title,
          body: event.body,
          speech: event.speech,
        });
        break;
      case 'usage-report':
        callbacksRef.current.onUsageReport(event);
        break;
      case 'tool-event':
        callbacksRef.current.onToolEvent?.({
          threadId: event.threadId,
          phase: event.phase,
          toolLabel: event.toolLabel,
          summary: event.summary,
          durationMs: event.durationMs,
        });
        break;
      case 'milestone':
        callbacksRef.current.onMilestone?.({
          kind: event.kind,
          text: event.text,
          threadId: event.threadId,
        });
        break;
      case 'interaction':
        callbacksRef.current.onInteraction?.({
          threadId: event.threadId,
          kind: event.kind,
          title: event.title,
        });
        break;
      case 'turn-failed':
        callbacksRef.current.onTurnFailed?.({
          threadId: event.threadId,
          title: event.title,
          error: event.error,
        });
        break;
      case 'voice-settings-changed':
        callbacksRef.current.onVoiceSettingsChanged?.();
        break;
      default:
        break;
    }
  }, []);

  /** 挂载订阅，卸载退订（多窗口仅主实例窗口订阅，避免各窗重复响应全局事件） */
  useEffect(() => {
    if (!enabled) {
      return;
    }
    const unsubscribe = window.electron?.pet?.onEvent(dispatch);
    // info 订阅建立后请求主进程补推进行中任务：桌宠启动晚于 IDE 会话时轮询基线已吞掉首个 work-start
    window.electron?.pet?.syncWorkState?.();
    return () => {
      unsubscribe?.();
    };
  }, [dispatch, enabled]);
};
