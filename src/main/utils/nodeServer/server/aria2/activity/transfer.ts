import type { LogicFuncProps } from '../../../router';
import { aria2Logger } from '../../../../logger';
import {
  formatDateKey,
  getAria2HistoryStore,
} from '../../../../aria2/storage/Aria2HistoryStore';
import type { Aria2TransferDay } from '../../../../aria2/types/monitor';

/**
 * 传输统计请求参数
 */
export interface QueryTransferStatsRequest {
  /** 指定日期键，默认今天 */
  dateKey?: string;
}

/**
 * 传输统计响应
 */
export interface QueryTransferStatsResponse {
  /** 当日统计 */
  today: Aria2TransferDay | null;
  /** 全部统计 */
  allTime: { downloadBytes: number; uploadBytes: number };
  /** 统计精度说明 */
  accuracy: 'estimated';
  /** 查询时间戳 */
  updatedAt: number;
}

type QueryTransferStatsProps = LogicFuncProps<
  QueryTransferStatsRequest,
  QueryTransferStatsResponse
>;

/**
 * 查询传输统计
 * 基于本地采样累计，精度为估算值
 */
export default async function queryTransferStats({
  requestBody,
}: QueryTransferStatsProps): Promise<QueryTransferStatsResponse> {
  const { dateKey } = requestBody.body;
  const store = getAria2HistoryStore();
  const resolvedDateKey = dateKey ?? formatDateKey();

  aria2Logger.info('[Aria2-Server] 查询传输统计:', resolvedDateKey);

  return {
    today: store.queryTransferDay(resolvedDateKey) ?? null,
    allTime: store.queryTransferTotal(),
    accuracy: 'estimated',
    updatedAt: Date.now(),
  };
}
