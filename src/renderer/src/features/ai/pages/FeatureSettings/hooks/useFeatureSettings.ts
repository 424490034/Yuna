// info Feature 配置 Hook
// info 通过 nodeServe API 读写 Feature 开关
import { useCallback, useMemo } from 'react';
import { useRequest } from '../../../../../hooks/useRequest';
import { NodeIPCServerUrl } from '../../../../../consts/request';

// info Feature 配置项
export interface FeatureConfigItem {
  name: string;
  displayName: string;
  description: string;
  enabled: boolean;
  defaultEnabled: boolean;
}

// info 列表响应
interface ListSettingsResponse {
  data: {
    disableAll: boolean;
    features: FeatureConfigItem[];
  };
}

// info 通用操作响应
interface ActionResponse {
  data: { ok: boolean };
}

// info Feature 配置 Hook
export function useFeatureSettings() {
  const [listResult, listFetch] = useRequest<ListSettingsResponse>(
    { url: NodeIPCServerUrl.FeatureListSettings, method: 'post' },
    { manual: false },
  );
  const [, updateFetch] = useRequest<ActionResponse, { name: string; enabled: boolean }>(
    { url: NodeIPCServerUrl.FeatureUpdateSetting, method: 'post' },
    { manual: true },
  );
  const [, setDisableAllFetch] = useRequest<ActionResponse, { disableAll: boolean }>(
    { url: NodeIPCServerUrl.FeatureSetDisableAll, method: 'post' },
    { manual: true },
  );
  const [, resetFetch] = useRequest<ActionResponse>(
    { url: NodeIPCServerUrl.FeatureResetSettings, method: 'post' },
    { manual: true },
  );

  const data = listResult?.data?.data;
  const features = useMemo(() => data?.features ?? [], [data]);

  const toggleFeature = useCallback(
    async (name: string, enabled: boolean) => {
      await updateFetch({ data: { name, enabled } });
      listFetch();
    },
    [updateFetch, listFetch],
  );

  const setDisableAll = useCallback(
    async (disabled: boolean) => {
      await setDisableAllFetch({ data: { disableAll: disabled } });
      listFetch();
    },
    [setDisableAllFetch, listFetch],
  );

  const resetToDefault = useCallback(async () => {
    await resetFetch();
    listFetch();
  }, [resetFetch, listFetch]);

  return {
    disableAll: data?.disableAll ?? false,
    features,
    loading: listResult?.loading ?? false,
    toggleFeature,
    setDisableAll,
    resetToDefault,
  };
}
