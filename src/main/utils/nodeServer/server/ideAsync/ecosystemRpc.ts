/**
 * 生态 RPC：发现清单与工作区钩子的只读/审批操作入口。
 *
 * 通道：`/ide/ecosystem/rpc`
 * action：getState / refresh / clearHooksApproval
 */

import type { LogicFuncProps } from '../../router';
import { readIdeRootForWindow } from './workspaceWindowRoots';
import { readAgentSettingsSnapshot } from '../../../aiRuntime/ide/chat/ideChatService';
import {
  discoverEcosystem,
  invalidateEcosystemDiscoveryCache,
} from '../../../aiRuntime/ide/ecosystem/ecosystemDiscoveryService';
import {
  clearWorkspaceHooksApproval,
  readWorkspaceHooksStatus,
} from '../../../aiRuntime/ide/hooks/hooksService';
import { collectCapabilitySources } from '../../../aiRuntime/ide/ecosystem/capabilitySourcesService';

/** 请求体 */
export type IdeEcosystemRpcReq = {
  /** 动作 */
  action?: string;
  /** 调用窗口 id */
  yunaWinId?: string;
  /** 附加参数 */
  payload?: Record<string, unknown>;
};

/** 响应体 */
export type IdeEcosystemRpcResp = {
  /** 是否成功 */
  ok: boolean;
  /** 错误说明 */
  error?: string;
  /** 扩展字段 */
  [key: string]: unknown;
};

type Props = LogicFuncProps<IdeEcosystemRpcReq, IdeEcosystemRpcResp>;

/**
 * 解析调用窗口的工作区根
 *
 * @param yunaWinId 窗口 id
 * @returns 工作区根或 null
 */
function resolveWorkspaceRoot(yunaWinId?: string): string | null {
  return readIdeRootForWindow(yunaWinId);
}

/**
 * 读取钩子开关设置（缺省关闭）
 *
 * @returns 是否启用工作区钩子
 */
function readHooksEnabled(): boolean {
  return readAgentSettingsSnapshot().hooksEnabled === true;
}

/**
 * 组装当前生态状态（发现清单 + 钩子状态）
 *
 * @param yunaWinId 窗口 id
 * @param force 是否强制刷新发现缓存
 * @returns 状态响应
 */
async function buildState(
  yunaWinId?: string,
  force?: boolean,
  capabilitySourceOverrides?: unknown,
): Promise<IdeEcosystemRpcResp> {
  const workspaceRoot = resolveWorkspaceRoot(yunaWinId);
  const enabled = readHooksEnabled();
  const agentSettings = readAgentSettingsSnapshot();
  // info 渲染层显式传入覆盖表时以其为准：设置落盘有 debounce，避免切回启用后仍读到旧快照
  const overrides = capabilitySourceOverrides ?? agentSettings.capabilitySourceOverrides;
  const [discovery, hooks, capabilitySources] = await Promise.all([
    discoverEcosystem(workspaceRoot, force ? { force: true } : undefined),
    readWorkspaceHooksStatus({ workspaceRoot, enabled }),
    collectCapabilitySources(workspaceRoot, overrides),
  ]);
  return { ok: true, discovery, hooks, capabilitySources };
}

export default async function handler(props: Props): Promise<IdeEcosystemRpcResp> {
  const body = (props?.requestBody?.body ?? {}) as IdeEcosystemRpcReq;
  const action = typeof body.action === 'string' ? body.action : 'getState';
  const yunaWinId = typeof body.yunaWinId === 'string' ? body.yunaWinId : '';
  const payload =
    body.payload && typeof body.payload === 'object' ? body.payload : undefined;
  const capabilitySourceOverrides = payload?.capabilitySourceOverrides;
  try {
    switch (action) {
      case 'getState':
        return await buildState(yunaWinId, false, capabilitySourceOverrides);
      case 'refresh':
        invalidateEcosystemDiscoveryCache();
        return await buildState(yunaWinId, true, capabilitySourceOverrides);
      case 'clearHooksApproval': {
        await clearWorkspaceHooksApproval({ workspaceRoot: resolveWorkspaceRoot(yunaWinId) });
        return await buildState(yunaWinId, true, capabilitySourceOverrides);
      }
      default:
        return { ok: false, error: `unknown-action:${action}` };
    }
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  }
}
