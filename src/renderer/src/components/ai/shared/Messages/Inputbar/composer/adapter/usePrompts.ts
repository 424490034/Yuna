// info 快捷短语 Hook
// info 调用 /ai/quick-phrases/list 获取快捷短语列表

import { useEffect, useState } from 'react';
import { NodeIPCServerUrl } from '../../../../../../../consts/request';
import { useRequest } from '../../../../../../../hooks/useRequest';

export interface QuickPhraseItem {
  id: string;
  title: string;
  content: string;
}

interface QuickPhrasesResponse {
  list?: QuickPhraseItem[];
  total?: number;
}

export function usePrompts(): { phrases: QuickPhraseItem[]; isLoading: boolean } {
  const [res, run] = useRequest<QuickPhrasesResponse>({
    url: NodeIPCServerUrl.AIQuickPhraseList,
    method: 'post',
  });
  const [phrases, setPhrases] = useState<QuickPhraseItem[]>([]);

  useEffect(() => {
    let cancelled = false;
    run().then((axiosRes) => {
      if (!cancelled && axiosRes?.data) {
        setPhrases(axiosRes.data.list ?? []);
      }
    }).catch(() => {});
    return () => { cancelled = true; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return { phrases, isLoading: res?.loading ?? false };
}