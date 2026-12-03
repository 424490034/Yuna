// info ACP 选择器数据源 hook：合成三级条件链（安装 → 供应商启用 → ACP 开关）
// info 输出 Composer 二级选择器的菜单项（禁用原因引导文案直达对应设置）

import { useMemo } from 'react';
import { CODE_CLI_TOOL_PRESET_MAP, isAcpFirstBatchCli } from '../../../../../../../shared/data/presets/codeCliTools';
import type { CodeCli, CodeCliConfigs, CodeCliToolState } from '../../../../../../../shared/types/codeCli';
import { readToolState } from './codeCli/panel/useCliPanelPure';

// info 二级选择器菜单项
export interface CodeCliMenuItem {
  // info CLI 标识
  cliId: CodeCli;
  // info 展示名
  name: string;
  // info 是否可选（供应商启用 + ACP 开关全满足；未安装项已过滤不进列表）
  enabled: boolean;
  // info 禁用原因（enabled 时为空；title 悬浮展示）
  disabledReason?: 'provider_inactive' | 'acp_off';
}

// info 空 tool state 兜底（与面板层语义一致）
const EMPTY_STATE: CodeCliToolState = {
  providers: {},
  current: null,
  installStatus: 'not-installed',
};

// info 判断 CLI 是否已安装（托管安装或系统安装均可）
function isInstalled(state: CodeCliToolState): boolean {
  return (
    state.installStatus === 'installed' ||
    state.installStatus === 'installed-system'
  );
}

/**
 * ACP 选择器菜单数据源：从 preset（acp 字段存在即接入）+ configs（安装态/供应商）合成
 * deps 由调用方传入（configs + 当前供应商快照），保持 hook 无内部请求
 */
export function useAcpCliMenu(input: {
  // info 全量 per-tool 配置（useCodeCliCore.configs；Partial 形状，缺省键由 readToolState 兜底）
  configs: CodeCliConfigs;
  // info 各工具当前供应商是否可用（key=toolId；由调用方从 accounts+configs 推导，无当前供应商视为未启用）
  providerActiveMap: Record<string, boolean>;
}): CodeCliMenuItem[] {
  const { configs, providerActiveMap } = input;
  // info 合成菜单项：仅 acp 字段存在的 preset 进入列表，未安装项直接过滤（只展示已安装 CLI）
  const items = useMemo(() => {
    const list: CodeCliMenuItem[] = [];
    for (const preset of Object.values(CODE_CLI_TOOL_PRESET_MAP)) {
      if (!preset) continue;
      const acp = preset.acp;
      if (!acp) continue;
      // info 首批仅开放 Claude/OpenCode，其余 ACP preset 保留但不进菜单
      if (!isAcpFirstBatchCli(preset.id)) continue;
      const toolId = preset.id;
      const state = configs[toolId] ?? EMPTY_STATE;
      const installed = isInstalled(readToolState(toolId, configs));
      // info 未安装 CLI 不进菜单（避免长列表滚动；安装入口在编码 CLI 设置面板）
      if (!installed) continue;
      const acpEnabled = state.acpEnabled === true;
      const providerActive = providerActiveMap[toolId] === true;
      let disabledReason: CodeCliMenuItem['disabledReason'];
      if (!providerActive) {
        disabledReason = 'provider_inactive';
      } else if (!acpEnabled) {
        disabledReason = 'acp_off';
      }
      list.push({
        cliId: toolId,
        name: preset.name,
        enabled: !disabledReason,
        ...(disabledReason ? { disabledReason } : {}),
      });
    }
    return list;
  }, [configs, providerActiveMap]);
  return items;
}
