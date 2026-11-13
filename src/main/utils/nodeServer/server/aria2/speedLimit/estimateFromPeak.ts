import type { LogicFuncProps } from '../../../router';
import { Aria2Application } from '../../../../aria2/Aria2Application';
import type {
  SpeedLimitHistoryPeak,
  SpeedLimitState,
} from '../../../../aria2/speedLimit';

/** 峰值估算请求 */
export interface EstimateSpeedLimitFromPeakRequest {
  /** 下载峰值（字节/秒） */
  download?: number;
  /** 上传峰值（字节/秒） */
  upload?: number;
  /** 可用带宽百分比 */
  headroomPercent?: number;
}

/** 峰值估算响应 */
export interface EstimateSpeedLimitFromPeakResponse {
  /** 是否成功 */
  ok: boolean;
  /** 失败原因 */
  reason: string;
  /** 峰值 */
  peak: SpeedLimitHistoryPeak;
  /** 最新状态 */
  state: SpeedLimitState;
}

type EstimateSpeedLimitFromPeakProps = LogicFuncProps<
  EstimateSpeedLimitFromPeakRequest,
  EstimateSpeedLimitFromPeakResponse
>;

/**
 * 从历史峰值估算链路容量
 * @param props 请求
 * @returns 估算结果
 */
export default async function estimateSpeedLimitFromPeak({
  requestBody,
}: EstimateSpeedLimitFromPeakProps): Promise<EstimateSpeedLimitFromPeakResponse> {
  return Aria2Application.estimateSpeedLimitFromPeak(requestBody.body ?? {});
}
