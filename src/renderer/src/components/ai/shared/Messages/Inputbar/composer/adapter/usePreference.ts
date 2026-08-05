// info usePreference 适配 — 返回 [value, setter] 元组，通过后端 API 持久化
// info 调用 /ai/control/query 读取，/ai/control/edit 写入
// info nodeServer 路由默认仅 POST，查询接口必须使用 post 方法

import { useState, useCallback, useEffect, useRef } from 'react';
import { NodeIPCServerUrl } from '../../../../../../../consts/request';
import { useRequest } from '../../../../../../../hooks/useRequest';

export function usePreference<T = unknown>(key: string): [T | undefined, (value: T) => void] {
  const [value, setValueState] = useState<T | undefined>(undefined);
  const [, queryRun] = useRequest<Record<string, unknown>>({
    url: NodeIPCServerUrl.AIControlQuery,
    method: 'post',
  });
  const [, editRun] = useRequest<string, Record<string, unknown>>({
    url: NodeIPCServerUrl.AIControlEdit,
    method: 'post',
  }, { manual: true });
  const keyRef = useRef(key);
  keyRef.current = key;

  // 从后端加载
  useEffect(() => {
    let cancelled = false;
    queryRun().then((axiosRes) => {
      if (!cancelled && axiosRes?.data) {
        const prefs = axiosRes.data as Record<string, unknown>;
        if (keyRef.current in prefs) {
          setValueState(prefs[keyRef.current] as T);
        }
      }
    }).catch(() => {});
    return () => { cancelled = true; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const setValue = useCallback((newValue: T) => {
    setValueState(newValue);
    editRun({ data: { [keyRef.current]: newValue } }).catch(() => {});
  }, [editRun]);

  return [value, setValue];
}