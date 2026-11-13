import type { LogicFuncProps } from '../../../router';
import { cancelTorrentJob } from '../../../../torrent/jobManager';
import { isRecord, TorrentError } from '../../../../torrent/types';

/** 取消种子作业请求 */
export interface CancelTorrentJobRequest {
  /** 作业标识 */
  id: string;
}

/** 取消种子作业响应 */
export interface CancelTorrentJobResponse {
  /** 是否已取消 */
  cancelled: boolean;
}

type CancelTorrentJobProps = LogicFuncProps<
  CancelTorrentJobRequest,
  CancelTorrentJobResponse
>;

/**
 * 取消种子作业
 * @param props 请求上下文
 * @returns 取消结果
 */
export default async function cancelTorrentJobHandler({
  requestBody,
}: CancelTorrentJobProps): Promise<CancelTorrentJobResponse> {
  const body = requestBody.body;
  if (!isRecord(body) || typeof body.id !== 'string' || !body.id) {
    throw new TorrentError('invalid-options', '作业标识无效');
  }
  return cancelTorrentJob(body.id);
}
