import type {
  BtStorageJournalFile,
  BtStorageJournalRecord,
  BtStorageMode,
  BtStoragePhase,
  StorageOperationState,
} from './types';

/** 合法操作模式 */
const MODES: BtStorageMode[] = ['move', 'locate', 'recheck'];

/** 合法操作阶段 */
const PHASES: BtStoragePhase[] = [
  'prepared',
  'checking',
  'moving',
  'rebinding',
  'resuming',
  'completed',
  'failed',
  'cancelling',
  'cancelled',
];

/** 合法操作状态 */
const STATES: StorageOperationState[] = [
  'running',
  'success',
  'error',
  'cancelled',
];

/**
 * 判断是否为普通对象
 * @param value 原始值
 * @returns 是否对象
 */
export const isPlainRecord = (
  value: unknown,
): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * 判断是否为文件计划
 * @param value 原始值
 * @returns 是否文件计划
 */
export const isJournalFile = (
  value: unknown,
): value is BtStorageJournalFile => {
  if (!isPlainRecord(value)) {
    return false;
  }
  return (
    typeof value.relativePath === 'string' &&
    typeof value.source === 'string' &&
    typeof value.target === 'string' &&
    typeof value.selected === 'boolean' &&
    typeof value.padding === 'boolean'
  );
};

/**
 * 归一化字符串字段
 * @param value 原始值
 * @param fallback 兜底值
 * @returns 字符串
 */
const text = (value: unknown, fallback = ''): string =>
  typeof value === 'string' ? value : fallback;

/**
 * 归一化 journal 记录
 * @param value 原始值
 * @returns 记录或 null
 */
export const normalizeJournalRecord = (
  value: unknown,
): BtStorageJournalRecord | null => {
  if (!isPlainRecord(value)) {
    return null;
  }
  const id = text(value.id);
  const taskId = text(value.taskId);
  if (!id || !taskId) {
    return null;
  }
  const mode = MODES.find((item) => item === value.mode) ?? 'move';
  const phase = PHASES.find((item) => item === value.phase) ?? 'failed';
  const state = STATES.find((item) => item === value.state) ?? 'error';
  const files = Array.isArray(value.files)
    ? value.files.filter(isJournalFile)
    : [];
  const taskOptions: Record<string, string> = {};
  if (isPlainRecord(value.taskOptions)) {
    for (const [key, item] of Object.entries(value.taskOptions)) {
      if (typeof item === 'string') {
        taskOptions[key] = item;
      }
    }
  }
  const record: BtStorageJournalRecord = {
    id,
    taskId,
    mode,
    infoHash: text(value.infoHash),
    oldStatus: text(value.oldStatus),
    sourceDir: text(value.sourceDir),
    targetDir: text(value.targetDir),
    sourceName: text(value.sourceName),
    targetName: text(value.targetName),
    sourceRoot: text(value.sourceRoot),
    targetRoot: text(value.targetRoot),
    files,
    taskOptions,
    phase,
    state,
    newGid: text(value.newGid),
    resume: value.resume === true,
    error: text(value.error),
    createdAt: typeof value.createdAt === 'number' ? value.createdAt : 0,
    updatedAt: typeof value.updatedAt === 'number' ? value.updatedAt : 0,
  };
  if (isPlainRecord(value.verification)) {
    const verification = value.verification;
    if (
      typeof verification.complete === 'boolean' &&
      typeof verification.checkedPieces === 'number' &&
      typeof verification.totalPieces === 'number' &&
      typeof verification.validPieces === 'number' &&
      Array.isArray(verification.missingFiles) &&
      Array.isArray(verification.invalidFiles)
    ) {
      record.verification = {
        complete: verification.complete,
        checkedPieces: verification.checkedPieces,
        totalPieces: verification.totalPieces,
        validPieces: verification.validPieces,
        missingFiles: verification.missingFiles.filter(
          (item): item is string => typeof item === 'string',
        ),
        invalidFiles: verification.invalidFiles.filter(
          (item): item is string => typeof item === 'string',
        ),
      };
    }
  }
  return record;
};
