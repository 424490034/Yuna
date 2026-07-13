// info Feature 配置 Hook
// info 通过 nodeServe API 读写 Feature 开关
import { useCallback, useMemo } from 'react';
import {
  useFeatureList,
  useFeatureUpdate,
  useFeatureSetDisableAll,
  useFeatureReset,
  type FeatureConfigItem,
} from '../../../../../apis/aiRuntime/featureSettings';

// info Feature 配置 Hook
export function useFeatureSettings() {
  const [listResult, listFetch] = useFeatureList();
  const [, updateFetch] = useFeatureUpdate();
  const [, setDisableAllFetch] = useFeatureSetDisableAll();
  const [, resetFetch] = useFeatureReset();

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
