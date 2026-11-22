import { NodeIPCServerUrl } from '../../consts/request';
import { useRequest } from '../../hooks/useRequest';

// 从后端导入类型定义
import type { Aria2TrackerSyncState } from '../../../../main/utils/aria2/types/monitor';
import type {
  GetEffectiveTrackersResponse,
  SaveTrackerBlacklistRequest,
} from '../../../../main/utils/nodeServer/server/aria2/tracker/saveBlacklist';
import type {
  ProbeTrackersRequest,
  ProbeTrackersResponse,
} from '../../../../main/utils/nodeServer/server/aria2/tracker/probe';
import type { SaveTrackerSettingsRequest } from '../../../../main/utils/nodeServer/server/aria2/tracker/saveSettings';
import type {
  TrackerListResponse,
  TrackerSettings,
  TrackerSource,
} from '../../../../main/utils/aria2/tracker/types';
import type {
  Aria2ExternalAddressResult,
  Aria2NatStatus,
} from '../../../../main/utils/aria2/types/monitor';

export type { Aria2TrackerSyncState, Aria2NatStatus, Aria2ExternalAddressResult };
export type { GetEffectiveTrackersResponse, SaveTrackerBlacklistRequest };
export type { ProbeTrackersRequest, ProbeTrackersResponse };
export type {
  TrackerListResponse,
  TrackerSettings,
  TrackerSource,
  SaveTrackerSettingsRequest,
};

/**
 * 获取Tracker同步状态
 */
export const useGetTrackerState = (manual = true) =>
  useRequest<Aria2TrackerSyncState, null>(
    {
      url: NodeIPCServerUrl.Aria2GetTrackerState,
      method: 'post',
    },
    { manual },
  );

/**
 * 立即同步Tracker
 */
export const useSyncTrackers = () =>
  useRequest<Aria2TrackerSyncState, null>(
    {
      url: NodeIPCServerUrl.Aria2SyncTrackers,
      method: 'post',
      data: null,
    },
    { manual: true },
  );

/**
 * 获取NAT状态
 */
export const useGetNatStatus = (manual = false) =>
  useRequest<Aria2NatStatus, null>(
    {
      url: NodeIPCServerUrl.Aria2GetNatStatus,
      method: 'post',
    },
    { manual },
  );

/**
 * 刷新 NAT 端口映射
 */
export const useRefreshNatMapping = () =>
  useRequest<Aria2NatStatus, null>(
    {
      url: NodeIPCServerUrl.Aria2RefreshNatMapping,
      method: 'post',
      data: null,
    },
    { manual: true },
  );

/**
 * 探测 Tracker 健康状态
 */
export const useProbeTrackers = () =>
  useRequest<ProbeTrackersResponse, ProbeTrackersRequest>(
    {
      url: NodeIPCServerUrl.Aria2ProbeTrackers,
      method: 'post',
      data: { trackers: [] },
    },
    { manual: true },
  );

/**
 * 检测 NAT 外网地址
 */
export const useGetNatExternalAddress = () =>
  useRequest<Aria2ExternalAddressResult, null>(
    {
      url: NodeIPCServerUrl.Aria2GetNatExternalAddress,
      method: 'post',
      data: null,
    },
    { manual: true },
  );

/** 保存 Tracker 黑名单 */
export const useSaveTrackerBlacklist = () =>
  useRequest<GetEffectiveTrackersResponse, SaveTrackerBlacklistRequest>(
    {
      url: NodeIPCServerUrl.Aria2SaveTrackerBlacklist,
      method: 'post',
      data: { trackers: [] },
    },
    { manual: true },
  );

/** 获取 Tracker 全量列表 */
export const useGetTrackerList = (manual = false) =>
  useRequest<TrackerListResponse, null>(
    {
      url: NodeIPCServerUrl.Aria2GetTrackerList,
      method: 'post',
      data: null,
    },
    { manual },
  );

/** 重试失败的 Tracker 来源 */
export const useRetryTrackerSources = () =>
  useRequest<TrackerListResponse, null>(
    {
      url: NodeIPCServerUrl.Aria2RetryTrackerSources,
      method: 'post',
      data: null,
    },
    { manual: true },
  );

/** 刷新 Tracker 健康状态 */
export const useRefreshTrackers = () =>
  useRequest<TrackerListResponse, null>(
    {
      url: NodeIPCServerUrl.Aria2RefreshTrackers,
      method: 'post',
      data: null,
    },
    { manual: true },
  );

/** 保存 Tracker 配置 */
export const useSaveTrackerSettings = () =>
  useRequest<TrackerListResponse, SaveTrackerSettingsRequest>(
    {
      url: NodeIPCServerUrl.Aria2SaveTrackerSettings,
      method: 'post',
      data: { settings: {} },
    },
    { manual: true },
  );
