import path from 'node:path';
import type { PetDownloadNoticePayload } from '../../petDesktop/petIdeEventBridge';

/** 下载操作类别 */
export type DownloadOperationAction =
  | 'add'
  | 'pause'
  | 'resume'
  | 'remove'
  | 'restart';

/** 下载操作通知输入 */
export interface DownloadOperationNotice {
  /** 操作类别 */
  action: DownloadOperationAction;
  /** 是否成功 */
  ok: boolean;
  /** 影响任务数（为空表示全部任务） */
  count?: number;
  /** 失败任务数（批量部分失败） */
  failedCount?: number;
  /** 失败原因 */
  error?: string;
}

/** 任务快照 */
export interface TaskSnapshot {
  /** 任务 id */
  gid: string;
  /** 任务状态 */
  status: string;
  /** 展示名 */
  name: string;
  /** 失败原因 */
  error: string;
}

/** 通知轮询字段 */
export const NOTICE_KEYS = [
  'gid',
  'status',
  'errorCode',
  'errorMessage',
  'files',
  'bittorrent',
];

/** 单次拉取等待/停止任务数量 */
export const TASK_LIST_LIMIT = 1000;

/** 失败原因最大长度 */
const MAX_ERROR_LENGTH = 80;

/** 截断文本 */
const truncate = (text: string, max: number): string =>
  text.length > max ? `${text.slice(0, max)}…` : text;

/** 判断任务是否终态 */
export const isTerminalStatus = (status: string): boolean =>
  status === 'complete' || status === 'error';

/** 转为数组 */
export const toArray = (value: unknown): unknown[] =>
  Array.isArray(value) ? value : [];

/** 读取任务展示名 */
const readTaskName = (
  record: Record<string, unknown>,
  gid: string,
): string => {
  const bittorrent = record.bittorrent;
  if (bittorrent && typeof bittorrent === 'object') {
    const info = (bittorrent as Record<string, unknown>).info;
    if (info && typeof info === 'object') {
      const name = (info as Record<string, unknown>).name;
      if (typeof name === 'string' && name.trim()) {
        return name.trim();
      }
    }
  }
  const first = toArray(record.files)[0];
  if (first && typeof first === 'object') {
    const filePath = (first as Record<string, unknown>).path;
    if (typeof filePath === 'string' && filePath.trim()) {
      return path.basename(filePath);
    }
  }
  return `任务 ${gid}`;
};

/** 读取失败原因 */
const readTaskError = (record: Record<string, unknown>): string => {
  const message =
    typeof record.errorMessage === 'string' ? record.errorMessage.trim() : '';
  const code =
    typeof record.errorCode === 'string' ? record.errorCode.trim() : '';
  if (message) {
    return truncate(message, MAX_ERROR_LENGTH);
  }
  return code && code !== '0' ? `错误码 ${code}` : '';
};

/** 规范化任务快照 */
export const readTaskSnapshot = (raw: unknown): TaskSnapshot | null => {
  if (!raw || typeof raw !== 'object') {
    return null;
  }
  const record = raw as Record<string, unknown>;
  const gid = typeof record.gid === 'string' ? record.gid : '';
  const status = typeof record.status === 'string' ? record.status : '';
  if (!gid || !status) {
    return null;
  }
  return {
    gid,
    status,
    name: readTaskName(record, gid),
    error: readTaskError(record),
  };
};

/** 构建操作通知文案 */
export const buildOperationPayload = (
  input: DownloadOperationNotice,
): Omit<PetDownloadNoticePayload, 'type'> => {
  const noun = input.action === 'add' ? '下载任务' : '任务';
  const verbMap: Record<DownloadOperationAction, string> = {
    add: '添加',
    pause: '暂停',
    resume: '恢复',
    remove: '删除',
    restart: '重新下载',
  };
  const verb = verbMap[input.action];
  if (!input.ok) {
    const error = input.error
      ? truncate(input.error, MAX_ERROR_LENGTH)
      : '未知错误';
    if (input.failedCount !== undefined && input.count !== undefined) {
      return {
        kind: 'operation',
        ok: false,
        title: `${verb}${noun}部分失败`,
        body: `成功 ${input.count} 个，失败 ${input.failedCount} 个\n${error}`,
        speech: `${verb}${noun}部分失败`,
      };
    }
    return {
      kind: 'operation',
      ok: false,
      title: `${verb}${noun}失败`,
      body: error,
      speech: `${verb}${noun}失败`,
    };
  }
  const title =
    input.count === undefined
      ? `已${verb}全部${noun}`
      : `已${verb} ${input.count} 个${noun}`;
  return {
    kind: 'operation',
    ok: true,
    title,
    body: '',
    speech: title,
  };
};
