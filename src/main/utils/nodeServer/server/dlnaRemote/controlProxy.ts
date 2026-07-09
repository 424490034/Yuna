import { LogicFuncProps } from '../../router';
import { DLNADevice, controlDLNAPlayback, discoverDLNADevices, getDLNADevices, getDLNAPlaybackStatus, getDLNAVolume, setDLNAVolume } from '../../../dlna';
import type { ControlOptions, GetPositionInfoResponse, GetTransportInfoResponse } from '../../../dlna';
import { getPlaylistSnapshot } from '../../../dlna/playlist';
import type { PlaylistStatusSnapshot } from '../../../dlna/playlist';
import { nextTrack, prevTrack, getPlaylistState } from '../../../dlna/playlist';
import { requireDLNARemoteAccessToken } from './sessionManager';

export type DLNARemoteAccessTokenRequest = {
  accessToken: string;
};

export type DLNARemoteDiscoverDevicesResponse = DLNADevice[];

export type DLNARemoteGetDevicesResponse = DLNADevice[];

export type DLNARemoteGetPlaybackStatusRequest = DLNARemoteAccessTokenRequest & {
  deviceLocation: string;
};

export type DLNARemoteGetPlaybackStatusResponse = {
  transportInfo: GetTransportInfoResponse;
  positionInfo: GetPositionInfoResponse;
};

export type DLNARemoteGetPlaylistStatusRequest = DLNARemoteAccessTokenRequest & {
  deviceLocation: string;
};

export type DLNARemoteGetPlaylistStatusResponse = PlaylistStatusSnapshot;

export type DLNARemoteGetVolumeRequest = DLNARemoteAccessTokenRequest & {
  deviceLocation: string;
};

export type DLNARemoteGetVolumeResponse = number;

export type DLNARemoteSetVolumeRequest = DLNARemoteAccessTokenRequest & {
  deviceLocation: string;
  volume: number;
};

export type DLNARemoteSetVolumeResponse = {
  success: boolean;
  message: string;
};

export type DLNARemoteControlPlaybackRequest = DLNARemoteAccessTokenRequest & ControlOptions;

export type DLNARemoteControlPlaybackResponse = {
  success: boolean;
  message: string;
};

export type DLNARemotePlaylistNextRequest = DLNARemoteAccessTokenRequest & {
  deviceLocation: string;
};

export type DLNARemotePlaylistNextResponse = {
  success: boolean;
  message: string;
  currentIndex: number;
  total: number;
  item?: { mediaUrl: string; mediaTitle?: string };
};

export type DLNARemotePlaylistPrevRequest = DLNARemoteAccessTokenRequest & {
  deviceLocation: string;
};

export type DLNARemotePlaylistPrevResponse = DLNARemotePlaylistNextResponse;

/** 判断是否为 DLNA 设备连接中断错误 */
const isDLNAConnectionResetError = (error: unknown) => {
  const errorInfo = error as { code?: string; message?: string };
  return errorInfo.code === 'ECONNRESET' || errorInfo.message === 'socket hang up';
};

/** 生成 DLNA 未知播放状态 */
const buildUnknownPlaybackStatus = (): DLNARemoteGetPlaybackStatusResponse => ({
  transportInfo: {
    CurrentTransportState: 'UNKNOWN',
    CurrentTransportStatus: 'ERROR_OCCURRED',
    CurrentSpeed: '1',
  },
  positionInfo: {},
});

/** 校验手机遥控器访问令牌 */
const requireRemoteToken = (accessToken?: string) => {
  requireDLNARemoteAccessToken(accessToken);
};

/** 发现网络中的 DLNA 设备 */
export const dlnaRemoteDiscoverDevices = async ({
  requestBody: { body },
}: LogicFuncProps<DLNARemoteAccessTokenRequest, DLNARemoteDiscoverDevicesResponse>): Promise<DLNARemoteDiscoverDevicesResponse> => {
  requireRemoteToken(body.accessToken);
  return await discoverDLNADevices();
};

/** 查询已发现的 DLNA 设备 */
export const dlnaRemoteGetDevices = async ({
  requestBody: { body },
}: LogicFuncProps<DLNARemoteAccessTokenRequest, DLNARemoteGetDevicesResponse>): Promise<DLNARemoteGetDevicesResponse> => {
  requireRemoteToken(body.accessToken);
  return getDLNADevices();
};

/** 查询 DLNA 设备播放状态 */
export const dlnaRemoteGetPlaybackStatus = async ({
  requestBody: { body },
}: LogicFuncProps<DLNARemoteGetPlaybackStatusRequest, DLNARemoteGetPlaybackStatusResponse>): Promise<DLNARemoteGetPlaybackStatusResponse> => {
  requireRemoteToken(body.accessToken);

  try {
    return await getDLNAPlaybackStatus(body.deviceLocation);
  } catch (error) {
    if (isDLNAConnectionResetError(error)) {
      return buildUnknownPlaybackStatus();
    }

    throw error;
  }
};

/** 查询 DLNA 播放列表状态 */
export const dlnaRemoteGetPlaylistStatus = async ({
  requestBody: { body },
}: LogicFuncProps<DLNARemoteGetPlaylistStatusRequest, DLNARemoteGetPlaylistStatusResponse>): Promise<DLNARemoteGetPlaylistStatusResponse> => {
  requireRemoteToken(body.accessToken);
  return getPlaylistSnapshot(body.deviceLocation);
};

/** 查询 DLNA 设备音量 */
export const dlnaRemoteGetVolume = async ({
  requestBody: { body },
}: LogicFuncProps<DLNARemoteGetVolumeRequest, DLNARemoteGetVolumeResponse>): Promise<DLNARemoteGetVolumeResponse> => {
  requireRemoteToken(body.accessToken);
  return await getDLNAVolume(body.deviceLocation);
};

/** 设置 DLNA 设备音量 */
export const dlnaRemoteSetVolume = async ({
  requestBody: { body },
}: LogicFuncProps<DLNARemoteSetVolumeRequest, DLNARemoteSetVolumeResponse>): Promise<DLNARemoteSetVolumeResponse> => {
  requireRemoteToken(body.accessToken);
  return await setDLNAVolume(body.deviceLocation, body.volume);
};

/** 控制 DLNA 设备播放 */
export const dlnaRemoteControlPlayback = async ({
  requestBody: { body },
}: LogicFuncProps<DLNARemoteControlPlaybackRequest, DLNARemoteControlPlaybackResponse>): Promise<DLNARemoteControlPlaybackResponse> => {
  requireRemoteToken(body.accessToken);
  return await controlDLNAPlayback(body);
};

/** 切换 DLNA 播放列表下一曲 */
export const dlnaRemotePlaylistNext = async ({
  requestBody: { body },
}: LogicFuncProps<DLNARemotePlaylistNextRequest, DLNARemotePlaylistNextResponse>): Promise<DLNARemotePlaylistNextResponse> => {
  requireRemoteToken(body.accessToken);

  const state = getPlaylistState(body.deviceLocation);
  if (!state) {
    throw new Error('未找到该设备的播放列表');
  }

  const result = await nextTrack(body.deviceLocation);
  if (!result) {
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
    currentIndex: result.index,
    total: state.items.length,
    item: result.item,
  };
};

/** 切换 DLNA 播放列表上一曲 */
export const dlnaRemotePlaylistPrev = async ({
  requestBody: { body },
}: LogicFuncProps<DLNARemotePlaylistPrevRequest, DLNARemotePlaylistPrevResponse>): Promise<DLNARemotePlaylistPrevResponse> => {
  requireRemoteToken(body.accessToken);

  const state = getPlaylistState(body.deviceLocation);
  if (!state) {
    throw new Error('未找到该设备的播放列表');
  }

  const result = await prevTrack(body.deviceLocation);
  if (!result) {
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
    currentIndex: result.index,
    total: state.items.length,
    item: result.item,
  };
};
