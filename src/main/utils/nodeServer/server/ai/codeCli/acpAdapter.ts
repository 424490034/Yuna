// info ACP adapter 托管助手：判断是否存在独立 adapter 包，并负责安装/状态落库
// info Claude 为 adapter 型（claude-agent-acp），OpenCode 为 native 型无需 adapter

import { BinaryManager } from '../../../../binary/BinaryManager';
import { BinaryPreferenceStore } from '../../../store/ai/binaryPreference';
import { CODE_CLI_TOOL_PRESET_MAP } from '../../../../../../shared/data/presets/codeCliTools';
import type { CodeCli, CodeCliAcpAdapterState } from '../../../../../../shared/types/codeCli';

// info 判断 CLI 是否需要独立 ACP adapter
export function hasAcpAdapter(cliId: string): boolean {
  return CODE_CLI_TOOL_PRESET_MAP[cliId as CodeCli]?.acp?.kind === 'adapter';
}

// info 读取 adapter 状态：以 mise 实际安装为准，失败态沿用落库原因
export async function getAcpAdapterState(cliId: string): Promise<CodeCliAcpAdapterState> {
  if (!hasAcpAdapter(cliId)) {
    return { status: 'installed' };
  }
  const states = await BinaryPreferenceStore.getToolStates();
  const stored = states[cliId]?.acpAdapter;
  const version = await BinaryManager.getAcpAdapterVersion(cliId);
  if (version) {
    return { status: 'installed', version };
  }
  if (stored?.status === 'error') {
    return stored;
  }
  return { status: 'not-installed' };
}

// info 安装并落库 adapter 状态（native 型直接成功）
export async function ensureAcpAdapter(cliId: string): Promise<{
  ok: boolean;
  state: CodeCliAcpAdapterState;
  message?: string;
}> {
  if (!hasAcpAdapter(cliId)) {
    return { ok: true, state: { status: 'installed' } };
  }
  // info 安装中状态先落库，面板轮询可见
  await BinaryPreferenceStore.setAcpAdapterState(cliId, { status: 'installing' });
  const result = await BinaryManager.installAcpAdapter(cliId);
  if (!result.ok) {
    const state: CodeCliAcpAdapterState = {
      status: 'error',
      error: result.message ?? 'ACP adapter 安装失败',
    };
    await BinaryPreferenceStore.setAcpAdapterState(cliId, state);
    return { ok: false, state, message: state.error };
  }
  const state: CodeCliAcpAdapterState = {
    status: 'installed',
    ...(result.version ? { version: result.version } : {}),
  };
  await BinaryPreferenceStore.setAcpAdapterState(cliId, state);
  return { ok: true, state };
}
