// info 编码 CLI 单工具状态写入动作集（从 useToolPanelViewModel 拆分，保证单文件行数达标）
// info 全部动作经 core.writeConfig 函数式 patch 入队串行保存
import { useCallback } from 'react';
import type {
  CliProviderConfig,
  CodeCliToolState,
} from '../../../../../../../../../shared/types/codeCli';

// info 单工具状态写入动作集依赖
interface UseCliWriteStateDeps {
  // info 目标工具 id（视图模型绑定）
  toolId: string;
  // info 核心层写单工具配置（函数式 patch 入队串行保存）
  writeConfig: (
    toolId: string,
    patch: (prev: CodeCliToolState) => CodeCliToolState,
  ) => Promise<void>;
}

// info 单工具状态写入动作集 hook
export function useCliWriteState({ toolId, writeConfig }: UseCliWriteStateDeps) {
  // info 写单工具状态（core.writeConfig 绑定 toolId）
  const writeToolState = useCallback(
    (patch: (prev: CodeCliToolState) => CodeCliToolState) => writeConfig(toolId, patch),
    [writeConfig, toolId],
  );

  // info 新增/更新 provider 配置（返回 providerId；三能力字段按 in partial 判定写入或保留 existing）
  const upsertProviderConfig = useCallback(
    async (
      providerId: string,
      partial: Pick<CliProviderConfig, 'modelId'> & Partial<CliProviderConfig>,
    ): Promise<string> => {
      await writeToolState((prev) => {
        const existing = prev.providers[providerId];
        const nextConfig = 'config' in partial ? partial.config : existing?.config;
        const next: CliProviderConfig = {
          modelId: partial.modelId,
          ...(nextConfig !== undefined ? { config: nextConfig } : {}),
          ...(partial.sortIndex !== undefined || existing?.sortIndex !== undefined
            ? { sortIndex: partial.sortIndex ?? existing?.sortIndex }
            : {}),
          // info 多模态：partial 显式携带则写入，否则保留已有值
          ...('supportsImage' in partial
            ? { supportsImage: partial.supportsImage }
            : existing?.supportsImage !== undefined
              ? { supportsImage: existing.supportsImage }
              : {}),
          // info 1M 上下文：partial 显式携带则写入，否则保留已有值
          ...('maxContext' in partial
            ? { maxContext: partial.maxContext }
            : existing?.maxContext !== undefined
              ? { maxContext: existing.maxContext }
              : {}),
          // info 启动参数：partial 显式携带则写入（空串为显式清空），否则保留已有值
          ...('parameters' in partial
            ? { parameters: partial.parameters }
            : existing?.parameters !== undefined
              ? { parameters: existing.parameters }
              : {}),
        };
        return { ...prev, providers: { ...prev.providers, [providerId]: next } };
      });
      return providerId;
    },
    [writeToolState],
  );

  // info 设置当前 provider
  const setCurrentProvider = useCallback(
    async (providerId: string | null) => {
      await writeToolState((prev) => ({ ...prev, current: providerId }));
    },
    [writeToolState],
  );

  // info 设置终端
  const setTerminal = useCallback(
    async (terminal: string) => {
      await writeToolState((prev) => ({ ...prev, terminal }));
    },
    [writeToolState],
  );

  // info 拖拽排序 provider（跳过未配置的 provider）
  const reorderProviders = useCallback(
    async (orderedIds: string[]) => {
      await writeToolState((prev) => {
        const nextProviders = { ...prev.providers };
        for (let i = 0; i < orderedIds.length; i++) {
          const id = orderedIds[i];
          const existing = nextProviders[id];
          if (!existing) continue;
          nextProviders[id] = { ...existing, sortIndex: i };
        }
        return { ...prev, providers: nextProviders };
      });
    },
    [writeToolState],
  );

  return { writeToolState, upsertProviderConfig, setCurrentProvider, setTerminal, reorderProviders };
}
