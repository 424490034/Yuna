// info 编码 CLI 面板弹窗 open 态与启动模型选项派生（从视图模型拆分，保证单文件行数达标）
// info 本任务不渲染弹窗：open 态收进本 hook，Task 9/10 弹窗组件由 Task 11 接线渲染
import { useEffect, useMemo, useState } from 'react';
import type { ProviderAccount } from '../../../types/codeCli';
import { buildLaunchModelOptions } from './useCliPanelPure';

// info 弹窗状态依赖
interface UseLaunchDialogStateDeps {
  // info 供应商账户快照（解析当前 provider 账户）
  accounts: ProviderAccount[];
  // info 当前启用的 provider id
  currentProviderId: string | null;
  // info 当前启用的模型 id（变化时重置启动模型为配置默认）
  currentProviderModelId: string | null | undefined;
}

// info 弹窗状态与启动模型派生 hook
export function useLaunchDialogState({
  accounts,
  currentProviderId,
  currentProviderModelId,
}: UseLaunchDialogStateDeps) {
  // info 配置编辑面板编辑中的供应商
  const [editingProvider, setEditingProvider] = useState<ProviderAccount | null>(null);
  // info 启动对话框可见
  const [launchOpen, setLaunchOpen] = useState(false);
  // info 启动对话框所选模型 id
  const [launchModelId, setLaunchModelId] = useState<string | null>(null);
  // info 网关配置面板可见
  const [gatewayConfigOpen, setGatewayConfigOpen] = useState(false);

  // info 当前供应商配置变化时重置启动模型为配置默认模型
  useEffect(() => {
    setLaunchModelId(currentProviderModelId ?? null);
  }, [currentProviderModelId]);

  // info 当前启用的 provider 账户
  const currentLaunchProvider = useMemo(
    () => accounts.find((account) => account.id === currentProviderId) ?? null,
    [accounts, currentProviderId],
  );
  // info 启动对话框可选模型
  const launchModelOptions = useMemo(
    () => buildLaunchModelOptions(currentLaunchProvider),
    [currentLaunchProvider],
  );

  return {
    editingProvider,
    setEditingProvider,
    launchOpen,
    setLaunchOpen,
    launchModelId,
    // info 启动对话框模型选择（Task 11 弹窗接线消费）
    setLaunchModelId,
    gatewayConfigOpen,
    setGatewayConfigOpen,
    currentLaunchProvider,
    launchModelOptions,
  };
}
