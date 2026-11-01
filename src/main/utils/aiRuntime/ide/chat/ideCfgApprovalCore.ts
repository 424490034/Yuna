// info cfg 写审批：门禁 + 串行队列 + 会话 grant + 遮蔽判定 + 应用
import { formatSettingValue, type SettingHandle } from '../settings/settingsRegistryCore';
import type { LayeredSettings, SettingLayer } from '../settings/layeredSettingsCore';
import { cfgDeepEqual, cfgProvenanceLabel } from './ideCfgRenderCore';

// info 审批结果
export type CfgApproval = 'once' | 'session' | 'deny' | 'timeout';

// info 写结果分类（timeout 以抛错表达「未响应即错误」，不落入结果档位）
export type CfgWriteOutcome = 'unchanged' | 'applied' | 'declined';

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
  // info 更高优先级层提示（save 被遮蔽时填充，审批卡展示）
  shadowedBy?: string;
}

// info 审批宿主
export interface CfgApprovalHost {
  // info 请求用户审批（per-write signal 到达时随本次写中止）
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
  // info 执行策略「总是允许」：跳过审批宿主直接应用（仍受值未变判定与写后遮蔽复检）
  autoApprove?: boolean;
  // info 子代理深度
  taskDepth: number;
  // info 本次写请求的中止信号（审批等待随轮次中止结算为 deny，不悬挂审批卡）
  signal?: AbortSignal;
  // info 持久化写入回调（save 时）
  applyPersist?: (handle: SettingHandle, value: unknown) => void;
}

// info 写结果（previous/value 为展示格式；effective 为被更高层遮蔽时的实际生效值）
export interface CfgWriteResult {
  // info 结果分类
  outcome: CfgWriteOutcome;
  // info 面向模型的说明文本
  message: string;
  // info 写前值（展示格式，转录 details 用）
  previous: string;
  // info 写入值（展示格式，转录 details 用）
  value: string;
  // info 被遮蔽时的实际生效值（展示格式；未遮蔽缺省）
  effective?: string;
}

// info 审批宿主（进程级单例）
let host: CfgApprovalHost | null = null;

// info 会话级授权（save 的 grant 覆盖 session-only）
let sessionGrant: { sessionId: string; save: boolean } | undefined;

// info 全局串行审批链
let approvalQueue: Promise<unknown> = Promise.resolve();

// info 设置审批宿主（替换与 null 均清空 grant：防止旧会话授权泄漏到新宿主）
export function setCfgApprovalHost(next: CfgApprovalHost | null): void {
  host = next;
  sessionGrant = undefined;
}

// info 清空审批状态（测试用）
export function resetCfgApprovalForTests(): void {
  host = null;
  sessionGrant = undefined;
  approvalQueue = Promise.resolve();
}

// info 会话 override 之上的层（当前仅 env 层；该层由 readEnv 缝供给，写后复检按它报告实际生效值）
const ABOVE_SESSION: readonly SettingLayer[] = ['env'];

// info /save 落 global 层时可能遮蔽它的层。
// 本仓库 /save 经调用会话同一分层实例落 global 并随后清除自身 runtime override，
// 故不含 runtime（清后 runtime 不可能遮蔽保存值）；
// env 整层参与判定（该层由分层读取器的 readEnv 缝供给，未装配该缝时不命中）
const ABOVE_GLOBAL: readonly SettingLayer[] = ['env', 'overlay', 'project'];

// info 计算写入值将被哪层遮蔽：owner 属于 above 且当前有效值与写入值结构不同才遮蔽
// （有效值一致视为误报放行）。本仓库各持久层按整值替换存储（不合并 record 子键），
// 因此 save 与 session 两种判定共用本函数
function shadowingLayer(
  handle: SettingHandle,
  settings: LayeredSettings,
  value: unknown,
  above: readonly SettingLayer[],
): SettingLayer | undefined {
  const owner = settings.provenance(handle);
  if (!above.includes(owner)) {
    return undefined;
  }
  return cfgDeepEqual(settings.get(handle), value) ? undefined : owner;
}

// info 单次审批决策（grant 命中直接放行；per-write signal 优先于宿主装配期信号）
async function decide(
  sessionId: string | undefined,
  request: CfgChangeRequest,
  signal?: AbortSignal,
): Promise<CfgApproval> {
  const grant = sessionId !== undefined && sessionGrant?.sessionId === sessionId ? sessionGrant : undefined;
  if (grant && (grant.save || !request.save)) {
    return 'once';
  }
  if (!host) {
    return 'deny';
  }
  const answer = await host.approve(request, { signal });
  if (answer === 'session' && sessionId !== undefined) {
    sessionGrant = { sessionId, save: request.save || (grant?.save ?? false) };
  }
  return answer;
}

// info 入队审批（全局串行，携带 per-write 中止信号）
function enqueueApproval(
  sessionId: string | undefined,
  request: CfgChangeRequest,
  signal?: AbortSignal,
): Promise<CfgApproval> {
  const run = approvalQueue.then(() => decide(sessionId, request, signal));
  approvalQueue = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

// info 写结果文案拼装（declined 含 NEVER-retry；save 成功后告知遮蔽；session 写成功后询问是否持久化）
function buildWriteMessage(params: {
  // info 设置 id
  id: string;
  // info 结果档位
  outcome: CfgWriteOutcome;
  // info 是否 /save
  save: boolean;
  // info 写入值（展示格式）
  value: string;
  // info 写前值（展示格式）
  previous: string;
  // info 被遮蔽时的实际生效值（展示格式）
  effective?: string;
  // info 遮蔽层人类可读标签
  provenance?: string;
}): string {
  const { id, outcome, save, value, previous, effective, provenance } = params;
  // info 值未变
  if (outcome === 'unchanged') {
    return `\`${id}\` is already ${value}; nothing changed.`;
  }
  // info 用户拒绝：NEVER-retry 语义
  if (outcome === 'declined') {
    return `User declined changing \`${id}\`; it stays ${previous}. NEVER retry unless the user asks.`;
  }
  // info 持久化成功：被更高层遮蔽时告知实际生效值
  if (save) {
    const head = `Saved \`${id}\` = ${value} to the global config (was ${previous}).`;
    const tail =
      effective !== undefined && provenance
        ? ` Effective value is still ${effective}: the ${provenance} takes precedence over the global config, so the saved value does not take effect. Tell the user.`
        : '';
    return `${head}${tail}`;
  }
  // info 会话生效：未遮蔽时写后询问是否持久化；遮蔽时告知不生效且 NEVER-retry
  const head = `Set \`${id}\` = ${value} for this session only (was ${previous}); NOT saved.`;
  if (effective !== undefined && provenance) {
    return `${head} Effective value is still ${effective}: the ${provenance} takes precedence over session overrides and the global config, so this change does not take effect. Tell the user; NEVER retry.`;
  }
  return `${head} Ask the user whether they are happy with it; if they want it persisted, \`save\` the same value to the global config.`;
}

// info 执行 cfg 写（门禁 → 审批 → 应用）
export async function resolveCfgWrite(input: CfgWriteInput): Promise<CfgWriteResult> {
  const { handle, value, save, settings, settingsApproval, taskDepth } = input;
  // info 执行策略「总是允许」：与其它审批一致跳过审批（仍保留子代理/未变判定）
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
  const previous = formatSettingValue(handle, current);
  const valueText = formatSettingValue(handle, value);
  // info 值未变：不弹审批（/save 除外——持久化意图即使同值也执行）
  if (!save && cfgDeepEqual(current, value)) {
    return {
      outcome: 'unchanged',
      message: buildWriteMessage({ id: handle.id, outcome: 'unchanged', save, value: valueText, previous }),
      previous,
      value: valueText,
    };
  }
  const request: CfgChangeRequest = {
    path: handle.id,
    previous,
    value: valueText,
    save,
  };
  // info /save 前计算遮蔽层：审批卡提示「该层将使保存在此不生效」
  if (save) {
    const layer = shadowingLayer(handle, settings, value, ABOVE_GLOBAL);
    if (layer) {
      request.shadowedBy = cfgProvenanceLabel(layer);
    }
  }
  // info 审批（always 放行模式跳过）
  if (!autoApprove) {
    // info 无审批宿主
    if (!host) {
      throw new Error('Changing settings requires user approval, but no interactive UI is attached.');
    }
    const decision = await enqueueApproval(input.threadId, request, input.signal);
    if (decision === 'deny') {
      return {
        outcome: 'declined',
        message: buildWriteMessage({ id: handle.id, outcome: 'declined', save, value: valueText, previous }),
        previous,
        value: valueText,
      };
    }
    if (decision === 'timeout') {
      // info 未响应按错误抛出：模型继续推进且不再重试
      throw new Error(
        `The user did not answer the approval prompt for changing \`${handle.id}\` in time, so nothing changed; it stays ${previous}. Continue without this change and mention it in your reply; NEVER retry unless the user asks.`,
      );
    }
  }
  // info 应用：/save 落 global 层并清除自身会话 override（防止旧 override 遮蔽刚保存的值）
  if (save) {
    input.applyPersist?.(handle, value);
    settings.clearOverride(handle);
    host?.applied({ path: handle.id, value: settings.get(handle), save: true });
    // info 保存后仍可能被 env/overlay/project 遮蔽：报告实际生效值
    const layer = shadowingLayer(handle, settings, value, ABOVE_GLOBAL);
    const effective = layer ? formatSettingValue(handle, settings.get(handle)) : undefined;
    return {
      outcome: 'applied',
      message: buildWriteMessage({
        id: handle.id,
        outcome: 'applied',
        save,
        value: valueText,
        previous,
        ...(effective !== undefined ? { effective, provenance: cfgProvenanceLabel(layer as SettingLayer) } : {}),
      }),
      previous,
      value: valueText,
      ...(effective !== undefined ? { effective } : {}),
    };
  }
  // info 会话 override 应用
  settings.override(handle, value);
  host?.applied({ path: handle.id, value: settings.get(handle), save: false });
  // info 应用后复检会话层之上的遮蔽（readEnv 装配时 env 层压制在此报告；未装配时恒无遮蔽）
  const layer = shadowingLayer(handle, settings, value, ABOVE_SESSION);
  const effective = layer ? formatSettingValue(handle, settings.get(handle)) : undefined;
  return {
    outcome: 'applied',
    message: buildWriteMessage({
      id: handle.id,
      outcome: 'applied',
      save,
      value: valueText,
      previous,
      ...(effective !== undefined ? { effective, provenance: cfgProvenanceLabel(layer as SettingLayer) } : {}),
    }),
    previous,
    value: valueText,
    ...(effective !== undefined ? { effective } : {}),
  };
}
