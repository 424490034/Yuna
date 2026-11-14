import type { LogicFuncProps } from '../../../router';
import { aria2Logger } from '../../../../logger';
import { Aria2Application } from '../../../../aria2/Aria2Application';
import {
  probeTrackers,
  type TrackerProbeResult,
} from '../../../../aria2/utils/trackerProbe';

/** Tracker 批量探测请求 */
export interface ProbeTrackersRequest {
  /** Tracker 地址列表 */
  trackers: string[];
}

/** Tracker 批量探测响应 */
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
 * 优先走 Tracker 服务以持久化健康历史
 * @param props 请求参数
 * @returns 探测结果
 */
export default async function probeTrackersHandler({
  requestBody,
}: ProbeTrackersProps): Promise<ProbeTrackersResponse> {
  const trackers = (requestBody.body.trackers ?? [])
    .map((item: string) => item.trim())
    .filter(Boolean)
    .slice(0, 100);

  if (trackers.length === 0) {
    throw new Error('没有可探测的 Tracker');
  }

  aria2Logger.info('[Aria2-Server] 探测 Tracker:', trackers.length);
  const service = Aria2Application.trackerService;
  if (service) {
    return { results: await service.probe(trackers) };
  }
  return { results: await probeTrackers(trackers) };
}
