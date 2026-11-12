import { NodeIPCServerUrl } from '../../consts/request';
import { useRequest } from '../../hooks/useRequest';

// 从后端导入类型定义
import type { GetTrackerSourcesResponse } from '../../../../main/utils/nodeServer/server/aria2/tracker/getSources';
import type { SaveTrackerSourcesRequest } from '../../../../main/utils/nodeServer/server/aria2/tracker/saveSources';
import type { Aria2TrackerSyncState } from '../../../../main/utils/aria2/types/monitor';
import type { GetEffectiveTrackersResponse } from '../../../../main/utils/nodeServer/server/aria2/tracker/getEffective';
import type { SaveTrackerBlacklistRequest } from '../../../../main/utils/nodeServer/server/aria2/tracker/saveBlacklist';
import type { Aria2NatStatus } from '../../../../main/utils/aria2/types/monitor';

export type { GetTrackerSourcesResponse, SaveTrackerSourcesRequest };
export type { Aria2TrackerSyncState, Aria2NatStatus };
export type { GetEffectiveTrackersResponse, SaveTrackerBlacklistRequest };

/**
 * 获取Tracker源与同步状态
 */
export const useGetTrackerSources = (manual = false) =>
  useRequest<GetTrackerSourcesResponse, null>(
    {
      url: NodeIPCServerUrl.Aria2GetTrackerSources,
      method: 'post',
    },
    { manual },
  );

/**
 * 保存Tracker源
 */
export const useSaveTrackerSources = () =>
  useRequest<Aria2TrackerSyncState, SaveTrackerSourcesRequest>(
    {
      url: NodeIPCServerUrl.Aria2SaveTrackerSources,
      method: 'post',
      data: { sources: [] },
    },
    { manual: true },
  );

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
 * 刷新NAT端口映射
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

/** 获取有效 Tracker 与黑名单 */
export const useGetEffectiveTrackers = () =>
  useRequest<GetEffectiveTrackersResponse, null>({
    url: NodeIPCServerUrl.Aria2GetEffectiveTrackers,
    method: 'post',
  });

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
