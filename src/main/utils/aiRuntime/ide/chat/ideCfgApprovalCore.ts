// info cfg 写审批：门禁 + 串行队列 + 会话 grant + 应用
import { formatSettingValue, type SettingHandle } from '../settings/settingsRegistryCore';
import type { LayeredSettings } from '../settings/layeredSettingsCore';

// info 审批结果
export type CfgApproval = 'once' | 'session' | 'deny' | 'timeout';

// info 写结果分类
export type CfgWriteOutcome = 'unchanged' | 'applied' | 'saved' | 'declined' | 'timeout';

// info 变更请求（展示给用户）
export interface CfgChangeRequest {
  // info 设置项路径
  path: string;
  // info 原值（已格式化）
  previous: string;
  // info 新值（已格式化）
  value: string;
  // info 是否持久化
  save: boolean;
  // info 更高优先级层提示（可选）
  shadowedBy?: string;
}

// info 审批宿主
export interface CfgApprovalHost {
  // info 请求用户审批
  approve(request: CfgChangeRequest, options?: { signal?: AbortSignal }): Promise<CfgApproval>;
  // info 应用后回调（宿主做副作用/广播）
  applied(change: { path: string; value: unknown; save: boolean }): void;
}

// info 写输入
export interface CfgWriteInput {
  // info 会话 id（session grant 绑定用）
  threadId?: string;
  // info 目标设置句柄
  handle: SettingHandle;
  // info 新值
  value: unknown;
  // info 是否持久化（/save）
  save: boolean;
  // info 分层设置
  settings: LayeredSettings;
  // info 是否有交互审批能力
  settingsApproval: boolean;
  // info 执行策略「总是允许」：跳过审批宿主直接应用（仍受 env 压制/值未变判定）
  autoApprove?: boolean;
  // info 子代理深度
  taskDepth: number;
  // info env 读取（env 压制判定）
  readEnv?: (handle: SettingHandle) => string | undefined;
  // info 持久化写入回调（save 时）
  applyPersist?: (handle: SettingHandle, value: unknown) => void;
}

// info 写结果
export interface CfgWriteResult {
  // info 结果分类
  outcome: CfgWriteOutcome;
  // info 面向模型的说明文本
  message: string;
}

// info 审批宿主（进程级单例）
let host: CfgApprovalHost | null = null;

// info 会话级授权（save 的 grant 覆盖 session-only）
let sessionGrant: { sessionId: string; save: boolean } | undefined;

// info 全局串行审批链
let approvalQueue: Promise<unknown> = Promise.resolve();

// info 设置审批宿主（null 时清空 grant）
export function setCfgApprovalHost(next: CfgApprovalHost | null): void {
  host = next;
  if (!next) {
    sessionGrant = undefined;
  }
}

// info 清空审批状态（测试用）
export function resetCfgApprovalForTests(): void {
  host = null;
  sessionGrant = undefined;
  approvalQueue = Promise.resolve();
}

// info 深比较（简单值 + JSON 结构）
function deepEqual(a: unknown, b: unknown): boolean {
  if (a === b) {
    return true;
  }
  if (typeof a !== typeof b) {
    return false;
  }
  if (a === null || b === null || typeof a !== 'object') {
    return false;
  }
  return JSON.stringify(a) === JSON.stringify(b);
}

// info 单次审批决策（grant 命中直接放行）
async function decide(sessionId: string | undefined, request: CfgChangeRequest): Promise<CfgApproval> {
  const grant = sessionId !== undefined && sessionGrant?.sessionId === sessionId ? sessionGrant : undefined;
  if (grant && (grant.save || !request.save)) {
    return 'once';
  }
  if (!host) {
    return 'deny';
  }
  const answer = await host.approve(request);
  if (answer === 'session' && sessionId !== undefined) {
    sessionGrant = { sessionId, save: request.save || (grant?.save ?? false) };
  }
  return answer;
}

// info 入队审批（全局串行）
function enqueueApproval(sessionId: string | undefined, request: CfgChangeRequest): Promise<CfgApproval> {
  const run = approvalQueue.then(() => decide(sessionId, request));
  approvalQueue = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

// info 执行 cfg 写（门禁 → 审批 → 应用）
export async function resolveCfgWrite(input: CfgWriteInput): Promise<CfgWriteResult> {
  const { handle, value, save, settings, settingsApproval, taskDepth } = input;
  // info 执行策略「总是允许」：与其它审批一致跳过审批（仍保留子代理/env/未变判定）
  const autoApprove = input.autoApprove === true;
  // info 门禁一：子代理不得改设置
  if (taskDepth > 0) {
    throw new Error('Subagents cannot change settings. Report the setting you need changed to the parent agent.');
  }
  // info 门禁二：无交互 UI 不得改设置（always 放行模式除外）
  if (!autoApprove && !settingsApproval) {
    throw new Error('Changing settings requires user approval, but this session has no interactive UI. Ask the user.');
  }
  const current = settings.get(handle);
  // info 值未变：不弹审批
  if (deepEqual(current, value)) {
    return { outcome: 'unchanged', message: `\`${handle.id}\` is already ${formatSettingValue(handle, value)}; nothing changed.` };
  }
  // info 非 save 且被 env 压制：弹审批前拒绝
  if (!save && input.readEnv?.(handle) !== undefined) {
    return {
      outcome: 'declined',
      message: `\`${handle.id}\` is set from an environment variable, which takes precedence over session overrides, so a session change cannot take effect; the user was not asked.`,
    };
  }
  const request: CfgChangeRequest = {
    path: handle.id,
    previous: formatSettingValue(handle, current),
    value: formatSettingValue(handle, value),
    save,
  };
  // info 审批（always 放行模式跳过）
  if (!autoApprove) {
    // info 无审批宿主
    if (!host) {
      throw new Error('Changing settings requires user approval, but no interactive UI is attached.');
    }
    const decision = await enqueueApproval(input.threadId, request);
    if (decision === 'deny') {
      return { outcome: 'declined', message: `User declined changing \`${handle.id}\`; it stays ${request.previous}. NEVER retry unless the user asks.` };
    }
    if (decision === 'timeout') {
      return { outcome: 'timeout', message: `The user did not answer the approval prompt for changing \`${handle.id}\` in time, so nothing changed; it stays ${request.previous}.` };
    }
  }
  // info 应用
  if (save) {
    input.applyPersist?.(handle, value);
    host?.applied({ path: handle.id, value, save: true });
    return { outcome: 'saved', message: `Saved \`${handle.id}\` = ${request.value} to the global config (was ${request.previous}).` };
  }
  settings.override(handle, value);
  host?.applied({ path: handle.id, value, save: false });
  return { outcome: 'applied', message: `Set \`${handle.id}\` = ${request.value} for this session only (was ${request.previous}); NOT saved.` };
}
