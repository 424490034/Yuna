// info ACP 选择器菜单数据源（T20）：configs 快照（挂载首查 + 菜单展开刷新）+ 供应商启用态推导
// info 与 useAcpCliMenu 分工：本 hook 供数据，useAcpCliMenu 合成菜单项；不轮询，避免主工作区常驻请求

import { useEffect, useMemo, useRef } from 'react';
import { CODE_CLI_TOOL_PRESET_MAP } from '../../../../../../../../shared/data/presets/codeCliTools';
import {
  CLI_OWN_LOGIN_PROVIDER_ID,
  isApiGatewayProviderId,
} from '../../../../../../../../shared/types/codeCli';
import type { CodeCliConfigs } from '../../../../../../../../shared/types/codeCli';
import { useGetCodeCliConfigsFull, useGetCodeCliConfigsLite } from '../../../../../../agent-chat/src/apis/codeCli';
import { useOpenClawProviderAccounts } from '../../../../../../agent-chat/src/hooks/codeCli/useOpenClawProviderAccounts';
import { readToolState } from '../../../../../../agent-chat/src/hooks/codeCli/panel/useCliPanelPure';

// info 菜单首次展开后延迟全量回填窗口（补系统安装态，不阻塞菜单首帧）
const ACP_MENU_FULL_BACKFILL_DELAY_MS = 600;

/** ACP 菜单数据源（plusMenuOpen 展开时刷新 configs 快照） */
export function useAcpMenuSource(plusMenuOpen: boolean): {
  // info 全量 per-tool 配置（安装态/供应商选择/ACP 开关）
  configs: CodeCliConfigs;
  // info 各 acp 工具当前供应商是否可用（key=toolId；虚拟条目 own-login/网关视为可用）
  providerActiveMap: Record<string, boolean>;
} {
  // info 轻量配置快照（无系统探测；挂载首查 + 菜单展开刷新）
  const [configsRes, fetchConfigsLite] = useGetCodeCliConfigsLite();
  // info 全量配置（含系统探测/回填；菜单首次展开时后台补一次，保证系统安装 CLI 可进菜单）
  const [, fetchConfigsFull] = useGetCodeCliConfigsFull();
  // info 供应商账户快照（挂载拉一次；本地 nodeServer GET，开销小）
  const { accounts } = useOpenClawProviderAccounts();
  // info 配置快照
  const configs = useMemo(() => configsRes.data?.data ?? ({} as CodeCliConfigs), [configsRes.data]);

  // info fetch 引用经 ref 持有：useRequest 每次响应后重建 fetch，避免 effect 依赖不稳定引用反复重放
  const fetchLiteRef = useRef(fetchConfigsLite);
  fetchLiteRef.current = fetchConfigsLite;
  const fetchFullRef = useRef(fetchConfigsFull);
  fetchFullRef.current = fetchConfigsFull;
  // info 是否已做过一次后台全量回填（仅首次展开菜单触发）
  const didFullBackfillRef = useRef(false);

  // info 挂载轻量首查一次（无系统探测，不阻塞工作区加载）
  useEffect(() => {
    void fetchLiteRef.current().catch(() => undefined);
  }, []);

  // info 菜单展开：立即刷新轻量快照；首次展开再后台延迟全量回填（补 installed-system），不阻塞菜单
  useEffect(() => {
    if (!plusMenuOpen) return undefined;
    void fetchLiteRef.current().catch(() => undefined);
    if (didFullBackfillRef.current) return undefined;
    didFullBackfillRef.current = true;
    const timer = window.setTimeout(() => {
      // info 全量回填写入 store 后，再用轻量快照读回最新状态
      void fetchFullRef
        .current()
        .then(() => fetchLiteRef.current())
        .catch(() => undefined);
    }, ACP_MENU_FULL_BACKFILL_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [plusMenuOpen]);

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
