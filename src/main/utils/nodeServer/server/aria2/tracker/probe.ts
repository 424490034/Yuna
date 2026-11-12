import type { LogicFuncProps } from '../../../router';
import { aria2Logger } from '../../../../logger';
import {
  probeTrackers,
  type TrackerProbeResult,
} from '../../../../aria2/utils/trackerProbe';

/** Tracker 健康探测请求 */
export interface ProbeTrackersRequest {
  /** Tracker 地址列表 */
  trackers: string[];
}

/** Tracker 健康探测响应 */
export interface ProbeTrackersResponse {
  /** 探测结果 */
  results: TrackerProbeResult[];
}

type ProbeTrackersProps = LogicFuncProps<
  ProbeTrackersRequest,
  ProbeTrackersResponse
>;

/**
 * 探测 Tracker 可达性与延迟
 * @param props 请求参数
 * @returns 探测结果
 */
export default async function probeTrackersHandler({
  requestBody,
}: ProbeTrackersProps): Promise<ProbeTrackersResponse> {
  const trackers = (requestBody.body.trackers ?? [])
    .map((item: string) => item.trim())
    .filter(Boolean)
    .slice(0, 60);

  if (trackers.length === 0) {
    throw new Error('没有可探测的 Tracker');
  }

  aria2Logger.info('[Aria2-Server] 探测 Tracker:', trackers.length);
  return { results: await probeTrackers(trackers) };
}
