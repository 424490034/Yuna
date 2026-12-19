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
import {
  collectCapabilitySources,
  readSkillProviderOverridesFromSettings,
} from '../../../aiRuntime/ide/ecosystem/capabilitySourcesService';
import {
  normalizeSkillProviderOverrides,
  type SkillProviderOverrides,
} from '../../../../../shared/ide/skillProviders';
import { normalizeCapabilitySourceOverrides } from '../../../../../shared/ide/capabilitySources';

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

/** 组装状态入参 */
interface BuildStateOptions {
  /** 调用窗口 id */
  yunaWinId?: string;
  /** 是否强制刷新发现缓存 */
  force?: boolean;
  /** 渲染层显式覆盖（能力源） */
  capabilitySourceOverrides?: unknown;
  /** 渲染层显式覆盖（技能 provider） */
  skillProviderOverrides?: unknown;
}

/**
 * 组装当前生态状态（发现清单 + 钩子状态）
 *
 * @param options 状态入参
 * @returns 状态响应
 */
async function buildState(options: BuildStateOptions): Promise<IdeEcosystemRpcResp> {
  const workspaceRoot = resolveWorkspaceRoot(options.yunaWinId);
  const enabled = readHooksEnabled();
  const agentSettings = readAgentSettingsSnapshot();
  // info 渲染层显式传入覆盖表时以其为准：设置落盘有 debounce，避免切回启用后仍读到旧快照
  const overrides = normalizeCapabilitySourceOverrides(
    options.capabilitySourceOverrides ?? agentSettings.capabilitySourceOverrides,
  );
  const providerOverrides: SkillProviderOverrides = normalizeSkillProviderOverrides(
    options.skillProviderOverrides ??
      agentSettings.skillProviderOverrides ??
      readSkillProviderOverridesFromSettings(),
  );
  const [discovery, hooks, capabilitySources] = await Promise.all([
    discoverEcosystem(workspaceRoot, {
      ...(options.force ? { force: true } : {}),
      providerOverrides,
      // info 能力源禁用与 provider 禁用同口径：发现清单同步遮蔽，避免禁用来源回流
      capabilityOverrides: overrides,
    }),
    readWorkspaceHooksStatus({ workspaceRoot, enabled }),
    collectCapabilitySources(workspaceRoot, overrides, providerOverrides),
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
  const skillProviderOverrides = payload?.skillProviderOverrides;
  try {
    switch (action) {
      case 'getState':
        return await buildState({
          yunaWinId,
          capabilitySourceOverrides,
          skillProviderOverrides,
        });
      case 'refresh':
        invalidateEcosystemDiscoveryCache();
        return await buildState({
          yunaWinId,
          force: true,
          capabilitySourceOverrides,
          skillProviderOverrides,
        });
      case 'clearHooksApproval': {
        await clearWorkspaceHooksApproval({ workspaceRoot: resolveWorkspaceRoot(yunaWinId) });
        return await buildState({
          yunaWinId,
          force: true,
          capabilitySourceOverrides,
          skillProviderOverrides,
        });
      }
      default:
        return { ok: false, error: `unknown-action:${action}` };
    }
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  }
}
