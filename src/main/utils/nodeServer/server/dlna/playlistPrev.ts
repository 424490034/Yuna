/**
 * DLNA 播放列表上一曲处理器
 * - 基于设备位置获取状态并调用核心 `prevTrack`
 * - 在无法后退（normal 模式开头）时返回 `success=false`
 * 路由：`NodeIPCServerUrl.DLNAPlaylistPrev`（GET/POST）
 * 请求：`DLNAPlaylistPrevRequest`
 * 响应：`DLNAPlaylistPrevResponse`
 */
import { LogicFuncProps } from '../../router';
import {
  prevTrack as prevTrackCore,
  getPlaylistState,
} from '../../../dlna/playlist';

export type DLNAPlaylistPrevRequest = { deviceLocation: string };
export type DLNAPlaylistPrevResponse = {
  success: boolean;
  message: string;
  currentIndex: number;
  total: number;
  item?: { mediaUrl: string; mediaTitle?: string };
};

type DLNAPlaylistPrevProps = LogicFuncProps<
  DLNAPlaylistPrevRequest,
  DLNAPlaylistPrevResponse
>;

export default async function ({
  requestBody: { body },
}: DLNAPlaylistPrevProps): Promise<DLNAPlaylistPrevResponse> {
  const { deviceLocation } = body;
  if (!deviceLocation) throw new Error('deviceLocation 不能为空');

  const state = getPlaylistState(deviceLocation);
  if (!state) throw new Error('未找到该设备的播放列表');

  const res = await prevTrackCore(deviceLocation);
  if (!res) {
    return {
      success: false,
      message: '无法切到上一曲（可能已到开头且为 normal 模式）',
      currentIndex: state.currentIndex,
      total: state.items.length,
    };
  }

  return {
    success: true,
    message: '已切到上一曲',
    currentIndex: res.index,
    total: state.items.length,
    item: res.item,
  };
}
