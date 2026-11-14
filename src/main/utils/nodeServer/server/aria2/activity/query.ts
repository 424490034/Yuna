import type { LogicFuncProps } from '../../../router';
import { aria2Logger } from '../../../../logger';
import { getAria2HistoryStore, formatDateKey } from '../../../../aria2/storage/Aria2HistoryStore';
import type {
  Aria2ActivityEvent,
  Aria2SpeedSample,
  Aria2TaskDay,
} from '../../../../aria2/types/monitor';

/**
 * 活动查询请求参数
 */
export interface QueryActivityRequest {
  /** 采样起始时间戳 */
  since?: number;
  /** 采样最大条数 */
  sampleLimit?: number;
  /** 任务统计天数 */
  dayCount?: number;
}

/**
 * 活动查询响应
 */
export interface QueryActivityResponse {
  /** 速度采样点 */
  samples: Aria2SpeedSample[];
  /** 每日任务统计 */
  days: Aria2TaskDay[];
  /** 最近活动事件 */
  events: Aria2ActivityEvent[];
}

type QueryActivityProps = LogicFuncProps<
  QueryActivityRequest,
  QueryActivityResponse
>;

/**
 * 查询下载活动数据
 * 汇总速度采样、每日任务统计与最近事件
 */
export default async function queryActivity({
  requestBody,
}: QueryActivityProps): Promise<QueryActivityResponse> {
  const { since, sampleLimit = 3600, dayCount = 371 } = requestBody.body;
  aria2Logger.info('[Aria2-Server] 查询下载活动数据');

  const store = getAria2HistoryStore();
  const safeSampleLimit = Math.min(
    5000,
    Math.max(1, Number(sampleLimit) || 3600),
  );
  const safeDayCount = Math.min(3710, Math.max(1, Number(dayCount) || 371));
  const sampleSince = since ?? Date.now() - 7 * 24 * 60 * 60 * 1000;
  const daySince = formatDateKey(
    Date.now() - safeDayCount * 24 * 60 * 60 * 1000,
  );

  return {
    samples: store.querySamples(sampleSince, safeSampleLimit),
    days: store.queryTaskDays(daySince),
    events: store.queryActivityEvents(200),
  };
}
