import type { LogicFuncProps } from '../../../router';
import { aria2Logger } from '../../../../logger';
import { getAria2HistoryStore } from '../../../../aria2/storage/Aria2HistoryStore';
import { buildActivityDayBoundaries } from '../../../../aria2/activity/activityStats';
import type {
  Aria2ActivityCoverage,
  Aria2ActivityDay,
  Aria2ActivityEvent,
  Aria2SpeedSample,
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
  /** 数据代次 */
  generation: string;
  /** 单调递增修订号 */
  revision: number;
  /** 覆盖率信息 */
  coverage: Aria2ActivityCoverage;
  /** 每日任务统计 */
  days: Aria2ActivityDay[];
  /** 精度说明 */
  accuracy: 'exact';
  /** 统计区间 */
  range: { fromMs: number; toMs: number };
  /** 速度采样点 */
  samples: Aria2SpeedSample[];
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
  const safeDayCount = Math.min(371, Math.max(1, Number(dayCount) || 371));
  const now = Date.now();
  const sampleSince = since ?? now - 7 * 24 * 60 * 60 * 1000;
  const boundaries = buildActivityDayBoundaries(now, safeDayCount);
  const snapshot = store.queryActivitySnapshot(now, safeDayCount);

  return {
    generation: snapshot.generation,
    revision: snapshot.revision,
    coverage: snapshot.coverage,
    days: snapshot.days,
    accuracy: snapshot.accuracy,
    range: {
      fromMs: boundaries[0]?.fromMs ?? now,
      toMs: boundaries[boundaries.length - 1]?.toMs ?? now,
    },
    samples: store.querySamples(sampleSince, safeSampleLimit),
    events: store.queryActivityEvents(200),
  };
}
