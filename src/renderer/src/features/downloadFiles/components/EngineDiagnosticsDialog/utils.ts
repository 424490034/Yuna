import { t } from '../../i18n';
import type {
  DiagnosticsSessionSnapshot,
  DiagnosticsStatusSnapshot,
  DiagnosticsTrackerSnapshot,
  DiagnosticsVersionSnapshot,
  EngineDiagnosticsSnapshot,
} from './types';

/**
 * 解析诊断错误文案
 * @param error 原始错误
 * @returns 错误文案或 null
 */
export const resolveErrorMessage = (error: unknown): string | null => {
  if (!error) {
    return null;
  }
  if (error instanceof Error && error.message) {
    return error.message;
  }
  if (typeof error === 'object' && 'message' in error) {
    const message = (error as { message?: unknown }).message;
    if (typeof message === 'string' && message) {
      return message;
    }
  }
  return t('Diagnostics failed');
};

/** 诊断报告输入 */
interface DiagnosticsReportInput {
  /** 引擎快照 */
  engine: EngineDiagnosticsSnapshot;
  /** 引擎状态 */
  status?: DiagnosticsStatusSnapshot | null;
  /** 版本信息 */
  version?: DiagnosticsVersionSnapshot | null;
  /** 会话信息 */
  session?: DiagnosticsSessionSnapshot | null;
  /** Tracker 状态 */
  tracker?: DiagnosticsTrackerSnapshot | null;
}

/**
 * 生成脱敏诊断报告
 * 仅包含运行状态、版本、会话和 Tracker 摘要
 * @param input 诊断数据
 * @returns 可复制报告
 */
export const buildDiagnosticsReport = (input: DiagnosticsReportInput) => ({
  generatedAt: new Date().toISOString(),
  engine: {
    online: input.engine.online,
    isRunning: input.engine.isRunning,
    rpcReady: input.engine.rpcReady,
    version: input.engine.version ?? null,
    port: input.status?.port ?? input.engine.port ?? null,
    pid: input.status?.pid ?? input.engine.pid ?? null,
    reason: input.engine.reason ?? null,
  },
  session: {
    sessionId: input.session?.sessionId ?? null,
  },
  aria2: {
    version: input.version?.version ?? null,
    enabledFeatures: input.version?.enabledFeatures ?? [],
  },
  tracker: {
    phase: input.tracker?.phase ?? null,
    trackerCount: input.tracker?.trackerCount ?? 0,
    lastSyncAt: input.tracker?.lastSyncAt ?? null,
    error: input.tracker?.error ?? null,
  },
});
