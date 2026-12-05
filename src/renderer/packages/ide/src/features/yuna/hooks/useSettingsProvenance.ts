// info 设置来源 Hook：按指定键从 /ide/settings/rpc 只读拉取来源层与已改计数
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { NodeIPCServerUrl } from '../../../consts/request';
import { useRequest } from '../../../hooks/useRequest';
import {
  countModifiedSettings,
  normalizeSettingsProvenance,
  type SettingsProvenanceValue,
} from '../utils/settingsProvenance';

// info provenance 动作响应
export interface SettingsProvenanceRpcResponse {
  // info 请求是否成功
  ok: boolean;
  // info 点分键 → 来源值（附带注册表声明的环境变量名与默认值）
  provenance?: Record<
    string,
    { value?: unknown; provenance?: unknown; envName?: unknown; defaultValue?: unknown }
  >;
  // info 来源非 default 的设置项数量
  modifiedCount?: number;
  // info 失败原因
  error?: string;
}

// info provenance 动作请求
export interface SettingsProvenanceRpcRequest {
  // info 只读来源动作
  action: 'provenance';
  // info 待解析的点分设置键
  keys: string[];
  // info 解析工作目录（可选）
  cwd?: string;
  // info 调用窗口身份
  yunaWinId: string;
}

// info Hook 选项
export interface UseSettingsProvenanceOptions {
  // info 待解析的点分设置键
  keys: readonly string[];
  // info 设置值变更信号：变化后延迟刷新来源快照
  revision?: unknown;
}

// info Hook 返回
export interface UseSettingsProvenanceResult {
  // info 点分键 → 来源值
  entries: Record<string, SettingsProvenanceValue>;
  // info 已改项数量
  modifiedCount: number;
  // info 是否正在请求
  loading: boolean;
  // info 失败原因（空表示成功）
  error: string | null;
  // info 手动刷新
  reload: () => void;
}

// info 来源刷新防抖延迟（覆盖设置域 500ms 落盘窗口并留出写入余量）
const PROVENANCE_REFRESH_DELAY_MS = 900;

// info 读取当前窗口身份（主进程建窗时写入 URL query）
function readYunaWinId(): string {
  try {
    return new URLSearchParams(window.location.search).get('yunaWinId') ?? '';
  } catch {
    return '';
  }
}

/** 设置来源 Hook：挂载即拉取，设置值变化后防抖刷新 */
export function useSettingsProvenance(
  options: UseSettingsProvenanceOptions,
): UseSettingsProvenanceResult {
  // info 来源映射
  const [entries, setEntries] = useState<Record<string, SettingsProvenanceValue>>({});
  // info 已改项数量
  const [modifiedCount, setModifiedCount] = useState(0);
  // info 请求进行中（有键时首帧即视为加载中，避免先闪默认徽标）
  const [loading, setLoading] = useState(options.keys.length > 0);
  // info 失败原因
  const [error, setError] = useState<string | null>(null);
  // info 手动 RPC 执行器（manual 模式不在挂载时自动请求）
  const [, execute] = useRequest<SettingsProvenanceRpcResponse, SettingsProvenanceRpcRequest>(
    { url: NodeIPCServerUrl.IdeSettingsRpc, method: 'post' },
    { manual: true },
  );
  // info 执行器引用：避免 effect 依赖变化导致重复请求
  const executeRef = useRef(execute);
  executeRef.current = execute;
  // info 最新键列表引用
  const keysRef = useRef<readonly string[]>(options.keys);
  keysRef.current = options.keys;
  // info 请求序号：仅最新请求可写回状态
  const requestIdRef = useRef(0);
  // info 键列表签名（数组内容变化才重新拉取）
  const keysKey = useMemo(() => options.keys.join('\u0000'), [options.keys]);
  // info 上次刷新所用设置值引用（跳过挂载首帧，避免与键列表请求重复）
  const lastRevisionRef = useRef<unknown>(options.revision);

  // info 拉取来源快照
  const load = useCallback(async (): Promise<void> => {
    const keys = [...keysRef.current];
    if (keys.length === 0) {
      setEntries({});
      setModifiedCount(0);
      setError(null);
      return;
    }
    const requestId = requestIdRef.current + 1;
    requestIdRef.current = requestId;
    setLoading(true);
    setError(null);
    try {
      const response = await executeRef.current({
        data: {
          action: 'provenance',
          keys,
          yunaWinId: readYunaWinId(),
        },
      });
      if (requestId !== requestIdRef.current) {
        return;
      }
      const payload = response.data;
      if (!payload || payload.ok !== true) {
        setError(payload?.error ?? 'request-failed');
        return;
      }
      const normalized = normalizeSettingsProvenance(payload.provenance);
      setEntries(normalized);
      setModifiedCount(
        typeof payload.modifiedCount === 'number'
          ? payload.modifiedCount
          : countModifiedSettings(normalized),
      );
    } catch {
      if (requestId === requestIdRef.current) {
        setError('request-failed');
      }
    } finally {
      if (requestId === requestIdRef.current) {
        setLoading(false);
      }
    }
  }, []);

  // info 键列表变化时重新拉取
  useEffect(() => {
    void load();
  }, [keysKey, load]);

  // info 设置值变化后防抖刷新（覆盖落盘窗口）
  useEffect(() => {
    if (options.revision === undefined) {
      return;
    }
    if (Object.is(lastRevisionRef.current, options.revision)) {
      return;
    }
    lastRevisionRef.current = options.revision;
    const timer = window.setTimeout(() => {
      void load();
    }, PROVENANCE_REFRESH_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [options.revision, load]);

  // info 卸载时作废在途请求
  useEffect(() => {
    return () => {
      requestIdRef.current += 1;
    };
  }, []);

  // info 手动刷新入口
  const reload = useCallback(() => {
    void load();
  }, [load]);

  return { entries, modifiedCount, loading, error, reload };
}
