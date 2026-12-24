/**
 * useAgentCapabilityToolsSetting — Agent 能力工具总开关读写
 *
 * 链路：settings:get → tools.agentCapabilityToolsEnabled；
 * settings:set 浅合并写回 tools 域，请求期间暴露 saving 状态。
 */

import { useCallback, useEffect, useMemo, useState } from 'react';

/** 设置快照中与本开关相关的形状 */
interface AgentCapabilityToolsSnapshot {
  tools?: {
    agentCapabilityToolsEnabled?: unknown;
  };
}

/** 读取与写入 Agent 能力工具总开关 */
export function useAgentCapabilityToolsSetting(
  shell: NonNullable<Window['yunaShell']> | null | undefined,
) {
  const api =
    shell ?? (typeof window === 'undefined' ? undefined : window.yunaShell);
  const [enabled, setEnabled] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let disposed = false;
    if (!api) {
      setLoading(false);
      return () => undefined;
    }
    void api
      .invoke('settings:get')
      .then((snapshot) => {
        if (disposed) {
          return;
        }
        const tools = (snapshot as AgentCapabilityToolsSnapshot | null)?.tools;
        setEnabled(tools?.agentCapabilityToolsEnabled === true);
        setLoading(false);
      })
      .catch(() => {
        if (!disposed) {
          setLoading(false);
        }
      });
    return () => {
      disposed = true;
    };
  }, [api]);

  const update = useCallback(
    async (next: boolean) => {
      if (!api) {
        return;
      }
      const previous = enabled;
      setSaving(true);
      setEnabled(next);
      try {
        await api.invoke('settings:set', {
          tools: { agentCapabilityToolsEnabled: next },
        });
      } catch (error) {
        setEnabled(previous);
        throw error instanceof Error ? error : new Error(String(error));
      } finally {
        setSaving(false);
      }
    },
    [api, enabled],
  );

  return useMemo(
    () => ({ enabled, loading, saving, update }),
    [enabled, loading, saving, update],
  );
}
