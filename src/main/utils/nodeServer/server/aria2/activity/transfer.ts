import type { LogicFuncProps } from '../../../router';
import { aria2Logger } from '../../../../logger';
import {
  formatDateKey,
  getAria2HistoryStore,
} from '../../../../aria2/storage/Aria2HistoryStore';
import { Aria2Monitor } from '../../../../aria2/monitor/Aria2Monitor';
import {
  getLocalDayRange,
  serializeTransferRange,
} from '../../../../aria2/activity/transferStats';
import type { Aria2TransferStatsSnapshot } from '../../../../aria2/types/monitor';

/**
 * 传输统计请求参数
 */
export interface QueryTransferStatsRequest {
  /** 指定日期键，默认今天 */
  dateKey?: string;
  /** 当天起点（毫秒） */
  dayStartMs?: number;
  /** 当天终点（毫秒） */
  dayEndMs?: number;
}

/**
 * 传输统计响应
 */
export type QueryTransferStatsResponse = Aria2TransferStatsSnapshot;

type QueryTransferStatsProps = LogicFuncProps<
  QueryTransferStatsRequest,
  QueryTransferStatsResponse
>;

/**
 * 解析当天区间
 * @param request 请求参数
 * @returns 起止时间
 */
const resolveDayRange = (request: QueryTransferStatsRequest) => {
  const { dayStartMs, dayEndMs, dateKey } = request;
  if (
    Number.isSafeInteger(dayStartMs) &&
    Number.isSafeInteger(dayEndMs) &&
    Number(dayEndMs) > Number(dayStartMs)
  ) {
    return { startMs: Number(dayStartMs), endMs: Number(dayEndMs) };
  }
  if (dateKey) {
    const [year, month, day] = dateKey.split('-').map(Number);
    if (
      Number.isInteger(year) &&
      Number.isInteger(month) &&
      Number.isInteger(day)
    ) {
      const start = new Date(year, month - 1, day);
      const end = new Date(start);
      end.setDate(start.getDate() + 1);
      return { startMs: start.getTime(), endMs: end.getTime() };
    }
  }
  return getLocalDayRange();
};

/**
 * 查询传输统计
 * 基于 15 分钟分桶累计，精度为估算值
 */
export default async function queryTransferStats({
  requestBody,
}: QueryTransferStatsProps): Promise<QueryTransferStatsResponse> {
  const { startMs, endMs } = resolveDayRange(requestBody.body);
  const store = getAria2HistoryStore();
  const pending = Aria2Monitor.getPendingTransferBuckets();

  aria2Logger.info(
    '[Aria2-Server] 查询传输统计:',
    formatDateKey(startMs),
  );

  const persisted = store.queryPersistedTransfer(startMs, endMs);
  let pendingDownloadBytes = 0n;
  let pendingUploadBytes = 0n;
  let pendingTodayDownloadBytes = 0n;
  let pendingTodayUploadBytes = 0n;
  pending.forEach((delta, bucketStartMs) => {
    pendingDownloadBytes += delta.downloadBytes;
    pendingUploadBytes += delta.uploadBytes;
    if (bucketStartMs >= startMs && bucketStartMs < endMs) {
      pendingTodayDownloadBytes += delta.downloadBytes;
      pendingTodayUploadBytes += delta.uploadBytes;
    }
  });

  const todayDownloadBytes =
    persisted.todayDownloadBytes + pendingTodayDownloadBytes;
  const todayUploadBytes =
    persisted.todayUploadBytes + pendingTodayUploadBytes;
  const latestSampleAt = Aria2Monitor.getLatestTransferSampleAt();
  const updatedAt =
    persisted.updatedAt === null
      ? latestSampleAt
      : latestSampleAt === null
        ? persisted.updatedAt
        : Math.max(persisted.updatedAt, latestSampleAt);

  return {
    today: {
      ...serializeTransferRange(
        todayDownloadBytes,
        todayUploadBytes,
        startMs,
        Math.max(startMs, persisted.trackingStartedAt),
        endMs,
      ),
      endsAt: endMs,
    },
    allTime: serializeTransferRange(
      persisted.downloadBytes + pendingDownloadBytes,
      persisted.uploadBytes + pendingUploadBytes,
      persisted.trackingStartedAt,
      persisted.trackingStartedAt,
    ),
    range: { startMs, endMs },
    coverage: {
      trackingStartedAt: persisted.trackingStartedAt,
      coverageStartedAt: Math.max(startMs, persisted.trackingStartedAt),
      coverageGapAt: persisted.coverageGapAt,
    },
    revision: persisted.revision,
    updatedAt,
    accuracy: 'estimated',
  };
}
