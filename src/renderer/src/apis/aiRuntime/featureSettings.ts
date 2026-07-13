// info Feature 配置前端 API hooks
// info 使用 useRequest 与 nodeServer 通信

import { useRequest } from '../../hooks/useRequest';
import { NodeIPCServerUrl } from '../../consts/request';

/** Feature 配置项 */
export interface FeatureConfigItem {
  name: string;
  displayName: string;
  description: string;
  enabled: boolean;
  defaultEnabled: boolean;
}

/** 列表响应 */
interface ListSettingsResponse {
  data: {
    disableAll: boolean;
    features: FeatureConfigItem[];
  };
}

/** 获取 Feature 配置列表（自动加载） */
export const useFeatureList = () =>
  useRequest<ListSettingsResponse>(
    { url: NodeIPCServerUrl.FeatureListSettings, method: 'post' },
    { manual: false },
  );

/** 更新单个 Feature 开关（手动触发） */
export const useFeatureUpdate = () =>
  useRequest<{ data: { ok: boolean } }, { name: string; enabled: boolean }>(
    { url: NodeIPCServerUrl.FeatureUpdateSetting, method: 'post' },
    { manual: true },
  );

/** 设置全部禁用（手动触发） */
export const useFeatureSetDisableAll = () =>
  useRequest<{ data: { ok: boolean } }, { disableAll: boolean }>(
    { url: NodeIPCServerUrl.FeatureSetDisableAll, method: 'post' },
    { manual: true },
  );

/** 重置 Feature 配置（手动触发） */
export const useFeatureReset = () =>
  useRequest<{ data: { ok: boolean } }>(
    { url: NodeIPCServerUrl.FeatureResetSettings, method: 'post' },
    { manual: true },
  );
