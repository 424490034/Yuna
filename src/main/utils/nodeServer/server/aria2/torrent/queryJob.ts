import type { LogicFuncProps } from '../../../router';
import { queryTorrentJob } from '../../../../torrent/jobManager';
import { isRecord, TorrentError } from '../../../../torrent/types';

/** 查询种子作业请求 */
export interface QueryTorrentJobRequest {
  /** 作业标识 */
  id: string;
}

type QueryTorrentJobProps = LogicFuncProps<
  QueryTorrentJobRequest,
  ReturnType<typeof queryTorrentJob>
>;

/**
 * 查询种子作业
 * @param props 请求上下文
 * @returns 作业快照
 */
export default async function queryTorrentJobHandler({
  requestBody,
}: QueryTorrentJobProps): Promise<ReturnType<typeof queryTorrentJob>> {
  const body = requestBody.body;
  if (!isRecord(body) || typeof body.id !== 'string' || !body.id) {
    throw new TorrentError('invalid-options', '作业标识无效');
  }
  const snapshot = queryTorrentJob(body.id);
  if (!snapshot) {
    throw new TorrentError('invalid-options', '作业不存在或已过期');
  }
  return snapshot;
}
