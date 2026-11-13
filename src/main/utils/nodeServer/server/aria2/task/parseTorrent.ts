import type { LogicFuncProps } from '../../../router';
import {
  parseTorrentMetadata,
  type TorrentMetadata,
} from '../../../../aria2/utils/torrent';

/**
 * 解析种子文件请求
 */
export interface ParseTorrentRequest {
  /** 种子文件 base64 */
  torrent: string;
}

/** 解析种子文件响应 */
export type ParseTorrentResponse = TorrentMetadata;

type ParseTorrentProps = LogicFuncProps<
  ParseTorrentRequest,
  ParseTorrentResponse
>;

/**
 * 解析种子文件
 * 返回名称、info hash 与文件列表，供新建任务选择文件
 */
export default async function parseTorrent({
  requestBody,
}: ParseTorrentProps): Promise<ParseTorrentResponse> {
  const { torrent } = requestBody.body;
  if (!torrent) {
    throw new Error('种子数据不能为空');
  }
  return parseTorrentMetadata(torrent);
}
