/**
 * 可观测性面板 Hook：基于包内请求实现，避免引入宿主 axios 单例。
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { NodeIPCServerUrl } from '../vendor/renderer/packages/ide/src/consts/request';
import { useRequest } from '../vendor/renderer/packages/ide/src/hooks/useRequest';
import {
  createObservabilityBody,
  mapObservabilityResponse,
  toObservabilityFailure,
} from '../utils/observabilityService';
import type {
  ObservabilityFailureResult,
  ObservabilityResult,
} from '../utils/observabilityService';
import type { ObservabilityRpcAction } from '../utils/observabilityService';
import type {
  ObservabilityRpcRequest,
  ObservabilityRpcResponse,
} from '../utils/observabilityService';

/** Hook 入参 */
export interface UseObservabilityRpcOptions {
  /** 动作标识 */
  action: ObservabilityRpcAction;
  /** 是否挂载后自动执行一次 */
  auto?: boolean;
}

/** Hook 返回值 */
export interface UseObservabilityRpcState<T = unknown> {
  /** 最近一次可辨识结果 */
  result: ObservabilityResult<T> | null;
  /** 成功数据（失败或未请求时为空） */
  data: T | null;
  /** 归一化失败结果（成功或未请求时为空） */
  error: ObservabilityFailureResult | null;
  /** 是否正在请求 */
  loading: boolean;
  /** 重放最近一次负载 */
  refresh: () => Promise<ObservabilityResult<T>>;
  /** 执行指定负载 */
  run: (payload?: Record<string, unknown>) => Promise<ObservabilityResult<T>>;
}

/** 使用包内 useRequest 执行可观测性 RPC */
export function useObservabilityRpc<T = unknown>(
  options: UseObservabilityRpcOptions,
): UseObservabilityRpcState<T> {
  const { action, auto = false } = options;
  /** 手动请求器：自动执行交由下方 effect 控制，避免空请求体触发 */
  const [response, execute] = useRequest<ObservabilityRpcResponse, ObservabilityRpcRequest>(
    { url: NodeIPCServerUrl.IdeObservabilityRpc, method: 'post' },
    { manual: true },
  );
  /** 最近一次可辨识结果 */
  const [result, setResult] = useState<ObservabilityResult<T> | null>(null);
  /** 本地请求中标记，保证 loading 覆盖 execute 结算窗口 */
  const [pending, setPending] = useState(false);
  /** 最近一次负载，供 refresh 重放 */
  const latestPayload = useRef<Record<string, unknown> | undefined>(undefined);

  /** 执行请求并归一化结果 */
  const run = useCallback(
    async (payload?: Record<string, unknown>): Promise<ObservabilityResult<T>> => {
      latestPayload.current = payload;
      setPending(true);
      try {
        /** 统一请求体 */
        const resolved = await execute({
          data: createObservabilityBody({ action, payload }),
        });
        /** 归一化服务端响应 */
        const mapped = mapObservabilityResponse<T>(resolved.data);
        setResult(mapped);
        return mapped;
      } catch (error) {
        /** 传输异常归一化 */
        const mapped = toObservabilityFailure(error);
        setResult(mapped);
        return mapped;
      } finally {
        setPending(false);
      }
    },
    [action, execute],
  );

  /** 稳定引用，避免 effect 依赖函数 */
  const runRef = useRef(run);
  runRef.current = run;

  useEffect(() => {
    if (!auto) {
      return;
    }
    void runRef.current();
  }, [auto, action]);

  /** 重放最近一次负载 */
  const refresh = useCallback(() => runRef.current(latestPayload.current), []);

  return useMemo(() => {
    /** 请求器自身错误（自动查询或外部触发失败） */
    const responseError = response.error ? toObservabilityFailure(response.error) : null;
    /** 失败结果优先取业务结果 */
    const error = result && !result.ok ? result : responseError;

    return {
      result,
      data: result?.ok ? result.data : null,
      error,
      loading: pending || Boolean(response.loading),
      refresh,
      run,
    };
  }, [pending, refresh, response.error, response.loading, result, run]);
}
