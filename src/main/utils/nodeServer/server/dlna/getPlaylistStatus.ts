/**
 * DLNA 播放列表状态查询处理器
 * - 读取指定设备的播放队列快照，返回给前端用于同步展示
 * 路由：`PublicNodeIPCServerUrl.DLNAGetPlaylistStatus`（POST）
 * 请求：`DLNAGetPlaylistStatusRequest`
 * 响应：`PlaylistStatusSnapshot`
 */
import { LogicFuncProps } from '../../router';
import { getPlaylistSnapshot, PlaylistStatusSnapshot } from '../../../dlna/playlist';

export type DLNAGetPlaylistStatusRequest = { deviceLocation: string };
export type DLNAGetPlaylistStatusResponse = PlaylistStatusSnapshot;

type DLNAGetPlaylistStatusProps = LogicFuncProps<
  DLNAGetPlaylistStatusRequest,
  DLNAGetPlaylistStatusResponse
>;

/** 获取指定设备的播放列表状态快照 */
export default async function ({
  requestBody: { body },
}: DLNAGetPlaylistStatusProps): Promise<DLNAGetPlaylistStatusResponse> {
  const { deviceLocation } = body;
  if (!deviceLocation) throw new Error('deviceLocation 不能为空');
  return getPlaylistSnapshot(deviceLocation);
}
