// info 连接对账 hook（磁盘配置 vs 面板所选连接，不一致时驱动警示条）
import { useCallback, useEffect, useRef, useState } from 'react';
import { useGetCliConnection } from '../../../../../../../apis/aiRuntime/codeCli';
import type {
  CliConnectionAuditResult,
  CodeCliId,
} from '../../../../../../../../../shared/types/codeCli';

// info 对账不一致警示数据（展示磁盘与面板两侧摘要）
export interface ConnectionMismatch {
  // info 面板当前所选模型（网关模式为地址格式）
  currentModel: string;
  // info 磁盘实际模型（null 表示磁盘无模型字段）
  onDiskModel: string | null;
}

/** 连接对账 hook：工具或当前供应商变化时重拉 */
export function useCliConnectionAudit(
  toolId: CodeCliId,
  currentProviderId: string | null,
): { mismatch: ConnectionMismatch | null; refresh: () => void } {
  // info 对账请求触发函数（manual 模式，仅需 run）
  const [, run] = useGetCliConnection();
  // info 用 ref 稳定持有 run：useRequest 每次请求完成后会因响应状态变化重建 fetch 引用，
  // info 若直接在依赖数组中引用 run，会导致本 effect 每次请求后重跑，形成 get-connection 死循环轮询
  const runRef = useRef(run);
  runRef.current = run;
  // info 不一致警示数据（matches 为 true/null 时清空）
  const [mismatch, setMismatch] = useState<ConnectionMismatch | null>(null);

  // info 工具/当前供应商变化时重新对账（经 ref 调用，不依赖不稳定的 run 引用）
  useEffect(() => {
    let cancelled = false;
    const audit = async (): Promise<void> => {
      try {
        const axiosRes = await runRef.current({ data: { toolId } });
        const result: CliConnectionAuditResult | undefined = axiosRes?.data?.data;
        if (cancelled) return;
        setMismatch(
          result && result.matches === false && result.current && result.onDisk
            ? {
                currentModel: result.current.model,
                onDiskModel: result.onDisk.model,
              }
            : null,
        );
      } catch {
        // info 对账失败静默：警示条缺省不展示，不阻塞面板
        if (!cancelled) setMismatch(null);
      }
    };
    void audit();
    // info 卸载/参数变化时丢弃过期结果
    return () => {
      cancelled = true;
    };
  }, [toolId, currentProviderId]);

  // info 保存配置后手动刷新入口（重放一次同参数对账）
  const refresh = useCallback(() => {
    void runRef.current({ data: { toolId } }).then((axiosRes) => {
      const result: CliConnectionAuditResult | undefined = axiosRes?.data?.data;
      setMismatch(
        result && result.matches === false && result.current && result.onDisk
          ? { currentModel: result.current.model, onDiskModel: result.onDisk.model }
          : null,
      );
    }).catch(() => {
      // info 刷新失败静默
      setMismatch(null);
    });
  }, [toolId]);

  return { mismatch, refresh };
}
