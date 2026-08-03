import { useEffect, useState } from 'react';
import { useModelsCatalog } from '../../../../../../../features/openclaw/apis/model';
import { toModel, type AdapterModel } from './types';

export function useModels(options?: { enabled?: boolean }): { models: AdapterModel[]; isLoading: boolean } {
  const [res, run] = useModelsCatalog();
  const [models, setModels] = useState<AdapterModel[]>([]);

  useEffect(() => {
    if (options?.enabled === false) return;
    let cancelled = false;
    run().then((axiosRes) => {
      if (!cancelled && axiosRes?.data?.result) {
        setModels(axiosRes.data.result.map(toModel));
      }
    }).catch(() => {});
    return () => { cancelled = true; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [options?.enabled]);

  return { models, isLoading: res?.loading ?? false };
}