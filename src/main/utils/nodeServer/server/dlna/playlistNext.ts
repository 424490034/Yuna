/**
 * DLNA 播放列表下一曲处理器
 * - 基于设备位置获取状态并调用核心 `nextTrack`
 * - 在无法前进（normal 模式末尾）时返回 `success=false`
 * 路由：`NodeIPCServerUrl.DLNAPlaylistNext`（GET/POST）
 * 请求：`DLNAPlaylistNextRequest`
 * 响应：`DLNAPlaylistNextResponse`
 */
import { LogicFuncProps } from '../../router';
import {
  nextTrack as nextTrackCore,
  getPlaylistState,
} from '../../../dlna/playlist';

export type DLNAPlaylistNextRequest = { deviceLocation: string };
export type DLNAPlaylistNextResponse = {
  success: boolean;
  message: string;
  currentIndex: number;
  total: number;
  item?: { mediaUrl: string; mediaTitle?: string };
};

type DLNAPlaylistNextProps = LogicFuncProps<
  DLNAPlaylistNextRequest,
  DLNAPlaylistNextResponse
>;

export default async function ({
  requestBody: { body },
}: DLNAPlaylistNextProps): Promise<DLNAPlaylistNextResponse> {
  const { deviceLocation } = body;
  if (!deviceLocation) throw new Error('deviceLocation 不能为空');

  const state = getPlaylistState(deviceLocation);
  if (!state) throw new Error('未找到该设备的播放列表');

  const res = await nextTrackCore(deviceLocation);
  if (!res) {
    return {
      success: false,
      message: '无法切到下一曲（可能已到末尾且为 normal 模式）',
      currentIndex: state.currentIndex,
      total: state.items.length,
    };
  }

  return {
    success: true,
    message: '已切到下一曲',
    currentIndex: res.index,
    total: state.items.length,
    item: res.item,
  };
}
