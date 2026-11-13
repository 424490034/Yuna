import type { LogicFuncProps } from '../../../router';
import { Aria2Monitor } from '../../../../aria2/monitor/Aria2Monitor';
import type { Aria2TaskSpeedSample } from '../../../../aria2/types/monitor';

/** 单任务活动查询请求 */
export interface QueryTaskActivityRequest {
  /** 任务标识 */
  gid: string;
  /** 返回数量上限 */
  limit?: number;
}

/** 单任务活动查询响应 */
export interface QueryTaskActivityResponse {
  /** 速度采样 */
  samples: Aria2TaskSpeedSample[];
}

type QueryTaskActivityProps = LogicFuncProps<
  QueryTaskActivityRequest,
  QueryTaskActivityResponse
>;

/**
 * 查询单任务速度采样
 * @param props 请求参数
 * @returns 采样数据
 */
export default async function queryTaskActivity({
  requestBody,
}: QueryTaskActivityProps): Promise<QueryTaskActivityResponse> {
  const { gid, limit = 120 } = requestBody.body;
  if (!gid) {
    throw new Error('缺少任务标识');
  }
  return { samples: Aria2Monitor.getTaskSamples(gid, limit) };
}
