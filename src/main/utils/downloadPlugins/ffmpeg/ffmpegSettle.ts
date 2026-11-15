import type { FfmpegSessionContext } from './ffmpegContext';
import type { FfmpegRunResult } from './ffmpegRunner';
import type { OperationRecord } from './ffmpegStore';
import type { FfmpegOperationState } from './ffmpegTypes';

/**
 * 失败并清理输出
 * @param record 操作记录
 * @param code 错误码
 * @param message 错误信息
 * @param state 目标状态
 * @param deleteOutput 是否删除输出
 */
export const failRecord = async (
  record: OperationRecord,
  code: string,
  message: string,
  state: FfmpegOperationState,
  deleteOutput = true,
): Promise<void> => {
  if (record.settledAt) {
    return;
  }
  record.state = state;
  record.error = { code, message };
  record.settledAt = Date.now();
  record.resolveSettled();
  if (deleteOutput) {
    await record.storage.delete(record.outputPath).catch(() => false);
  }
};

/**
 * 成功完成并校验配额
 * @param context 会话上下文
 * @param record 操作记录
 */
export const completeRecord = async (
  context: FfmpegSessionContext,
  record: OperationRecord,
): Promise<void> => {
  if (record.abortRequested) {
    await failRecord(
      record,
      'plugin.ffmpeg.aborted',
      'FFmpeg 操作已终止',
      'aborted',
    );
    return;
  }
  try {
    const usage = await context.storage.usage();
    if (record.abortRequested) {
      await failRecord(
        record,
        'plugin.ffmpeg.aborted',
        'FFmpeg 操作已终止',
        'aborted',
      );
      return;
    }
    if (usage.bytes > usage.quotaBytes) {
      await failRecord(
        record,
        'plugin.ffmpeg.quota_exceeded',
        '输出超过插件存储配额',
        'failed',
      );
      return;
    }
    record.state = 'completed';
    record.settledAt = Date.now();
    record.resolveSettled();
  } catch (error) {
    await failRecord(
      record,
      'plugin.ffmpeg.storage_error',
      error instanceof Error ? error.message : String(error),
      'failed',
    );
  }
};

/**
 * 处理子进程结束
 * @param context 会话上下文
 * @param record 操作记录
 * @param result 运行结果
 */
export const handleRunExit = (
  context: FfmpegSessionContext,
  record: OperationRecord,
  result: FfmpegRunResult,
): void => {
  if (result.timedOut) {
    void failRecord(
      record,
      'plugin.ffmpeg.timeout',
      'FFmpeg 操作超时',
      'aborted',
    );
    return;
  }
  if (result.aborted || record.abortRequested) {
    void failRecord(
      record,
      'plugin.ffmpeg.aborted',
      'FFmpeg 操作已终止',
      'aborted',
    );
    return;
  }
  if (result.spawnError) {
    void failRecord(
      record,
      'plugin.ffmpeg.spawn_error',
      `FFmpeg 启动失败：${result.spawnError}`,
      'failed',
    );
    return;
  }
  if (result.code !== 0) {
    const detail = result.stderr.trim().slice(-500);
    void failRecord(
      record,
      'plugin.ffmpeg.exit_nonzero',
      detail
        ? `FFmpeg 退出码 ${result.code}：${detail}`
        : `FFmpeg 退出码 ${result.code}`,
      'failed',
    );
    return;
  }
  void completeRecord(context, record);
};
