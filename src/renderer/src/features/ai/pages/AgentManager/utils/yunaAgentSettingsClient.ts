// info AgentManager 的 yuna 设置客户端：settings:get / settings:set 读写 agent.subagents
import { installPlatformYunaShell } from '../../../../../../packages/ide/src/features/yuna/panelEntry';
import { readYunaSubagentList } from './yunaAgentConfigAdapter';
import type { RuntimeSubagentDefinition } from '../../../../../../../main/utils/aiRuntime/ide/subagents/subagentProfileCore';

// info yuna 壳最小能力
export interface YunaAgentShellLike {
  invoke: (channel: string, ...args: unknown[]) => Promise<unknown>;
}

// info 写入结果
export interface YunaAgentWriteResult {
  ok: boolean;
  error?: string;
}

// info 解析 yuna 壳（缺失时安装平台桥）
export function resolveYunaAgentShell(): YunaAgentShellLike | undefined {
  if (typeof window === 'undefined') {
    return undefined;
  }
  if (!window.yunaShell) {
    installPlatformYunaShell();
  }
  return (window.yunaShell as YunaAgentShellLike | undefined) ?? undefined;
}

// info 判断普通对象
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

// info 读取 settings.agent.subagents（失败返回 null，由调用方给出错误态）
export async function fetchYunaSubagents(
  shell: YunaAgentShellLike,
): Promise<RuntimeSubagentDefinition[] | null> {
  try {
    const settings = await shell.invoke('settings:get');
    // info 服务不可达显式失败（{ok:false}），避免把故障误判为空配置
    if (isRecord(settings) && settings.ok === false) {
      return null;
    }
    return readYunaSubagentList(settings);
  } catch {
    return null;
  }
}

// info 整体写入 subagents 数组（不与旧 SubagentRegistry 双写）
export async function saveYunaSubagents(
  shell: YunaAgentShellLike,
  subagents: RuntimeSubagentDefinition[],
): Promise<YunaAgentWriteResult> {
  try {
    const response = await shell.invoke('settings:set', {
      agent: { subagents },
    });
    if (isRecord(response) && response.ok === false) {
      return {
        ok: false,
        error: typeof response.error === 'string' ? response.error : '保存失败',
      };
    }
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}
