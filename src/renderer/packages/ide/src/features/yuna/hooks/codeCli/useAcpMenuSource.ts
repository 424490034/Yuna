// info ACP 选择器菜单数据源（T20）：configs 快照（挂载首查 + 菜单展开刷新）+ 供应商启用态推导
// info 与 useAcpCliMenu 分工：本 hook 供数据，useAcpCliMenu 合成菜单项；不轮询，避免主工作区常驻请求

import { useEffect, useMemo } from 'react';
import { CODE_CLI_TOOL_PRESET_MAP } from '../../../../../../../../shared/data/presets/codeCliTools';
import {
  CLI_OWN_LOGIN_PROVIDER_ID,
  isApiGatewayProviderId,
} from '../../../../../../../../shared/types/codeCli';
import type { CodeCliConfigs } from '../../../../../../../../shared/types/codeCli';
import { useGetCodeCliConfigs } from '../../apis/codeCli';
import { useOpenClawProviderAccounts } from './useOpenClawProviderAccounts';
import { readToolState } from './panel/useCliPanelPure';

/** ACP 菜单数据源（plusMenuOpen 展开时刷新 configs 快照） */
export function useAcpMenuSource(plusMenuOpen: boolean): {
  // info 全量 per-tool 配置（安装态/供应商选择/ACP 开关）
  configs: CodeCliConfigs;
  // info 各 acp 工具当前供应商是否可用（key=toolId；虚拟条目 own-login/网关视为可用）
  providerActiveMap: Record<string, boolean>;
} {
  // info 配置快照（manual:false 挂载首查一次；axios-hooks 缓存不轮询）
  const [configsRes, fetchConfigs] = useGetCodeCliConfigs();
  // info 供应商账户快照（挂载拉一次；本地 nodeServer GET，开销小）
  const { accounts } = useOpenClawProviderAccounts();
  // info 配置快照
  const configs = useMemo(() => configsRes.data?.data ?? ({} as CodeCliConfigs), [configsRes.data]);

  // info 菜单展开时刷新配置（安装/ACP 开关/供应商选择刚在设置页变更后的新鲜度保证）
  useEffect(() => {
    if (!plusMenuOpen) return;
    void fetchConfigs();
  }, [plusMenuOpen, fetchConfigs]);

  // info 供应商启用态推导：有当前供应商即启用；own-login/本地网关虚拟条目视为可用；真实供应商须在账户快照中存在
  const providerActiveMap = useMemo(() => {
    const map: Record<string, boolean> = {};
    for (const preset of Object.values(CODE_CLI_TOOL_PRESET_MAP)) {
      if (!preset?.acp) continue;
      const state = readToolState(preset.id, configs);
      const current = state.current;
      if (!current) {
        map[preset.id] = false;
        continue;
      }
      map[preset.id] =
        current === CLI_OWN_LOGIN_PROVIDER_ID ||
        isApiGatewayProviderId(current) ||
        accounts.some((account) => account.id === current);
    }
    return map;
  }, [configs, accounts]);

  return { configs, providerActiveMap };
}
