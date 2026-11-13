import type { LogicFuncProps } from '../../../router';
import {
  isRecord,
  TorrentError,
  normalizeTorrentOptions,
  type TorrentOptions,
  type TorrentSourceKind,
} from '../../../../torrent/types';
import { startTorrentJob } from '../../../../torrent/jobManager';
import { getTorrentSourceSelection } from './session';

/** 创建种子请求 */
export interface CreateTorrentJobRequest {
  /** 来源信息 */
  source: {
    /** 规范化路径 */
    path: string;
    /** 来源类型 */
    kind: TorrentSourceKind;
  };
  /** 创建选项 */
  options?: Partial<TorrentOptions>;
}

/** 创建种子响应 */
export interface CreateTorrentJobResponse {
  /** 作业标识 */
  id: string;
}

type CreateTorrentJobProps = LogicFuncProps<
  CreateTorrentJobRequest,
  CreateTorrentJobResponse
>;

/**
 * 创建种子作业
 * @param props 请求上下文
 * @returns 作业标识
 */
export default async function createTorrentJob({
  requestBody,
  mainWindow,
}: CreateTorrentJobProps): Promise<CreateTorrentJobResponse> {
  const body = requestBody.body;
  if (
    !isRecord(body) ||
    !isRecord(body.source) ||
    typeof body.source.path !== 'string' ||
    (body.source.kind !== 'file' && body.source.kind !== 'directory')
  ) {
    throw new TorrentError('invalid-source', '来源参数无效');
  }
  const selection = getTorrentSourceSelection(mainWindow);
  if (
    !selection ||
    selection.path !== body.source.path ||
    selection.kind !== body.source.kind
  ) {
    throw new TorrentError('invalid-source', '请重新选择种子来源');
  }
  const options = normalizeTorrentOptions(body.options);
  return startTorrentJob({
    source: { path: selection.path, kind: selection.kind },
    options,
    picked: selection.picked,
  });
}
