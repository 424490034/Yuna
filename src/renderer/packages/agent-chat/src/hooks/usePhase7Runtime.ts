/**
 * 七期运行时面板 Hook：基于包内请求实现，避免引入宿主 axios 单例。
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { NodeIPCServerUrl } from '../vendor/renderer/packages/ide/src/consts/request';
import { useRequest } from '../vendor/renderer/packages/ide/src/hooks/useRequest';
import {
  createPhase7RuntimeBody,
  mapPhase7RuntimeResponse,
  toPhase7RuntimeFailure,
} from '../utils/phase7RuntimeService';
import type {
  Phase7RuntimeDomain,
  Phase7RuntimeFailureResult,
  Phase7RuntimeRequestInput,
  Phase7RuntimeResponse,
  Phase7RuntimeResult,
} from '../utils/phase7RuntimeService';
import type { Phase7RuntimeRequest } from '../vendor/main/utils/nodeServer/server/ideAsync/phase7Runtime/types';

/** Hook 入参 */
export interface UsePhase7RuntimeOptions {
  /** 域标识 */
  domain: Phase7RuntimeDomain;
  /** 默认动作（缺省 status） */
  action?: string;
  /** 默认负载 */
  payload?: Record<string, unknown>;
  /** 是否挂载后自动执行一次 */
  auto?: boolean;
}

/** Hook 返回值 */
export interface UsePhase7RuntimeState<T = unknown> {
  /** 最近一次可辨识结果 */
  result: Phase7RuntimeResult<T> | null;
  /** 成功数据（失败或未请求时为空） */
  data: T | null;
  /** 归一化失败结果（成功或未请求时为空） */
  error: Phase7RuntimeFailureResult | null;
  /** 是否正在请求 */
  loading: boolean;
  /** 重放最近一次动作与负载 */
  refresh: () => Promise<Phase7RuntimeResult<T>>;
  /** 执行指定动作（缺省沿用最近动作） */
  run: (
    action?: string,
    payload?: Record<string, unknown>,
  ) => Promise<Phase7RuntimeResult<T>>;
}

/** 使用包内 useRequest 执行七期运行时 RPC */
export function usePhase7Runtime<T = unknown>(
  options: UsePhase7RuntimeOptions,
): UsePhase7RuntimeState<T> {
  const { domain, action, payload, auto = false } = options;
  /** 手动请求器：自动执行交由下方 effect 控制，避免空请求体触发 */
  const [response, execute] = useRequest<Phase7RuntimeResponse, Phase7RuntimeRequest>(
    { url: NodeIPCServerUrl.IdePhase7RuntimeRpc, method: 'post' },
    { manual: true },
  );
  /** 最近一次可辨识结果 */
  const [result, setResult] = useState<Phase7RuntimeResult<T> | null>(null);
  /** 本地请求中标记，保证 loading 覆盖 execute 结算窗口 */
  const [pending, setPending] = useState(false);
  /** 最近一次请求入参，供 refresh 重放 */
  const latestInput = useRef<Phase7RuntimeRequestInput>({
    domain,
    action: action ?? 'status',
    payload,
  });
  latestInput.current = { domain, action: action ?? 'status', payload };

  /** 执行请求并归一化结果 */
  const run = useCallback(
    async (
      nextAction?: string,
      nextPayload?: Record<string, unknown>,
    ): Promise<Phase7RuntimeResult<T>> => {
      /** 合并本次请求入参 */
      const input: Phase7RuntimeRequestInput = {
        domain,
        action: nextAction ?? latestInput.current.action,
        payload: nextPayload ?? latestInput.current.payload,
      };
      latestInput.current = input;
      setPending(true);
      try {
        /** 统一请求体 */
        const resolved = await execute({ data: createPhase7RuntimeBody(input) });
        /** 归一化服务端响应 */
        const mapped = mapPhase7RuntimeResponse<T>(resolved.data);
        setResult(mapped);
        return mapped;
      } catch (error) {
        /** 传输异常归一化 */
        const mapped = toPhase7RuntimeFailure(error);
        setResult(mapped);
        return mapped;
      } finally {
        setPending(false);
      }
    },
    [domain, execute],
  );

  /** 稳定引用，避免 effect 依赖函数 */
  const runRef = useRef(run);
  runRef.current = run;

  useEffect(() => {
    if (!auto) {
      return;
    }
    void runRef.current();
  }, [auto, domain, action]);

  /** 重放最近一次请求 */
  const refresh = useCallback(() => runRef.current(), []);

  return useMemo(() => {
    /** 请求器自身错误（自动查询或外部触发失败） */
    const responseError = response.error
      ? toPhase7RuntimeFailure(response.error)
      : null;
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

/** 状态查询 Hook（挂载后自动执行 status） */
export const usePhase7RuntimeStatus = <T = unknown>(domain: Phase7RuntimeDomain) =>
  usePhase7Runtime<T>({ domain, action: 'status', auto: true });

/** 查询类 Hook（手动执行 query） */
export const usePhase7RuntimeQuery = <T = unknown>(
  domain: Phase7RuntimeDomain,
  payload?: Record<string, unknown>,
) => usePhase7Runtime<T>({ domain, action: 'query', payload });

/** 动作类 Hook（手动执行指定动作） */
export const usePhase7RuntimeAction = <T = unknown>(domain: Phase7RuntimeDomain) =>
  usePhase7Runtime<T>({ domain, auto: false });
