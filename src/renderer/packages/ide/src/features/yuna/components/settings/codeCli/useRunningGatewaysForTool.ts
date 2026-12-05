// info 运行中且协议兼容的本地模型网关列表（网关配置弹窗按需拉取）

import { useEffect, useMemo, useRef, useState } from 'react';
import type { LocalModelGatewayView } from '../../../../../../../../../shared/ide/localModelGateway';
import { useLocalModelGatewayList } from '../models/localGateway/localGatewayApi';
import { unwrapEnvelope } from '../models/localGateway/localGatewayRequest';
import { filterRunningGatewaysForTool } from './gatewayOptions';

// info 弹窗打开期间的状态同步轮询间隔
const POLL_INTERVAL_MS = 3000;

// info 列表加载结果
export interface RunningGatewaysForToolResult {
  // info 过滤后的运行中网关
  gateways: LocalModelGatewayView[];
  // info 加载中
  loading: boolean;
}

// info 按工具拉取运行中且协议兼容的网关
export function useRunningGatewaysForTool(
  toolId: string,
  enabled: boolean,
): RunningGatewaysForToolResult {
  const [, fetchList] = useLocalModelGatewayList();
  const [all, setAll] = useState<LocalModelGatewayView[]>([]);
  const [loading, setLoading] = useState(false);
  // info fetch 引用保持稳定（useRequest 每次响应后重建）
  const fetchRef = useRef(fetchList);
  fetchRef.current = fetchList;

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    // info 拉取一次列表并写入快照
    const load = async (): Promise<void> => {
      try {
        const response = await fetchRef.current({
          data: { includeReadonly: false },
        });
        if (!cancelled) setAll(unwrapEnvelope(response.data).gateways);
      } catch {
        if (!cancelled) setAll([]);
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    setLoading(true);
    void load();
    // info 弹窗打开期间轮询，避免网关启停后候选列表陈旧
    const timer = window.setInterval(() => {
      void load();
    }, POLL_INTERVAL_MS);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [enabled]);

  const gateways = useMemo(
    () => filterRunningGatewaysForTool(toolId, all),
    [toolId, all],
  );

  return { gateways, loading };
}
