import { NodeIPCServerUrl } from '../../consts/request';
import { useRequest } from '../../hooks/useRequest';
import type { Aria2SettingsDomains } from '../../../../main/utils/aria2/settings/types';
import type { SaveSettingsDomainsRequest } from '../../../../main/utils/nodeServer/server/aria2/settings/saveSettings';
import type { GeoIpStatus } from '../../../../main/utils/aria2/settings/types';

export type { Aria2SettingsDomains, SaveSettingsDomainsRequest, GeoIpStatus };

/** 读取 NAT/GeoIP 设置域 */
export const useGetSettingsDomains = (manual = false) =>
  useRequest<Aria2SettingsDomains, null>(
    {
      url: NodeIPCServerUrl.Aria2GetSettingsDomains,
      method: 'post',
    },
    { manual },
  );

/** 保存 NAT/GeoIP 设置域 */
export const useSaveSettingsDomains = () =>
  useRequest<Aria2SettingsDomains, SaveSettingsDomainsRequest>(
    {
      url: NodeIPCServerUrl.Aria2SaveSettingsDomains,
      method: 'post',
      data: { patch: {} },
    },
    { manual: true },
  );

/** 读取本地 GeoIP 状态 */
export const useGetGeoIpStatus = (manual = false) =>
  useRequest<GeoIpStatus, null>(
    {
      url: NodeIPCServerUrl.Aria2GetGeoIpStatus,
      method: 'post',
    },
    { manual },
  );

/** 手动更新本地 GeoIP 数据库 */
export const useUpdateGeoIpDatabase = () =>
  useRequest<GeoIpStatus, null>(
    {
      url: NodeIPCServerUrl.Aria2UpdateGeoIpDatabase,
      method: 'post',
      data: null,
    },
    { manual: true },
  );
