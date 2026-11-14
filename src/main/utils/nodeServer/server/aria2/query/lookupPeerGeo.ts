import type { LogicFuncProps } from '../../../router';
import { aria2Logger } from '../../../../logger';
import {
  lookupPeerGeoBatch,
  type PeerGeoInfo,
} from '../../../../aria2/utils/peerGeo';

/** 节点地理查询请求 */
export interface LookupPeerGeoRequest {
  /** 节点 IP 列表 */
  ips: string[];
}

/** 节点地理查询响应 */
export interface LookupPeerGeoResponse {
  /** 查询结果 */
  results: PeerGeoInfo[];
}

type LookupPeerGeoProps = LogicFuncProps<
  LookupPeerGeoRequest,
  LookupPeerGeoResponse
>;

/**
 * 查询节点地理位置
 * @param props 请求参数
 * @returns 地理信息
 */
export default async function lookupPeerGeo({
  requestBody,
}: LookupPeerGeoProps): Promise<LookupPeerGeoResponse> {
  const ips = (requestBody.body.ips ?? []).slice(0, 50);
  aria2Logger.info('[Aria2-Server] 查询节点地理位置:', ips.length);
  return { results: await lookupPeerGeoBatch(ips) };
}
