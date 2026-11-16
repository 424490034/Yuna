/**
 * 子代理冷恢复执行核心：按初始记录重新派发一轮并回写记录。
 *
 * 依赖注入（工具集构建、任务列表、记录回写），便于脱离运行时单测。
 */

import type { SubagentInitRecord } from './subagentInitCore';
import { resolveSeanceReviveContract } from '../subagents/seancePolicyCore';
import {
  buildTranscriptResumeContext,
  hasResumableTranscript,
  hasSeenAssistantTranscript,
} from './transcriptResumeCore';

/** TaskCreate 工具最小形状 */
interface TaskCreateLike {
  /** 执行函数 */
  execute?: (input: Record<string, unknown>, options: { toolCallId: string }) => Promise<string>;
}

/** 冷恢复依赖 */
export interface SubagentReviveDeps {
  /** 按记录重建的工具集 */
  tools: Record<string, unknown>;
  /** 线程当前任务 id 列表 */
  listTaskIds: () => string[];
  /** 读取上次执行转录（可选；存在时按进度续跑） */
  readTranscript?: (record: SubagentInitRecord) => Promise<string | null>;
  /** 回写恢复结果（新任务 id） */
  markResumed: (record: SubagentInitRecord, resumedTaskId?: string) => Promise<void>;
}

/** 冷恢复结论 */
export interface SubagentReviveResult {
  /** 是否成功 */
  ok: boolean;
  /** 新任务 id */
  taskId?: string;
  /** 失败原因 */
  error?: string;
  /** 只读聚焦会话标记（复活契约命中时携带） */
  readOnly?: boolean;
}

/** 复活在途表：线程 + 子代理标识 → 进行中的复活（并发唤醒共享同一次复活） */
const revivalsInFlight = new Map<string, Promise<SubagentReviveResult>>();

/** 复活去重键（同记录多路唤醒只派发一次） */
function reviveInFlightKey(record: SubagentInitRecord): string {
  return `${record.threadId}\u0000${record.agentId}`;
}

/**
 * 冷恢复单个子代理（并发唤醒去重：同记录仅执行一次，后续调用共享在途结果）
 *
 * @param params 记录与依赖
 * @returns 恢复结论
 */
export function reviveSubagentWithDeps(params: {
  record: SubagentInitRecord;
  deps: SubagentReviveDeps;
}): Promise<SubagentReviveResult> {
  const key = reviveInFlightKey(params.record);
  const inFlight = revivalsInFlight.get(key);
  if (inFlight) {
    return inFlight;
  }
  const revival = runReviveSubagent(params).finally(() => {
    if (revivalsInFlight.get(key) === revival) {
      revivalsInFlight.delete(key);
    }
  });
  revivalsInFlight.set(key, revival);
  return revival;
}

/**
 * 执行一次冷恢复（去重包装内部实现）
 * @param params 记录与依赖
 * @returns 恢复结论
 */
async function runReviveSubagent(params: {
  record: SubagentInitRecord;
  deps: SubagentReviveDeps;
}): Promise<SubagentReviveResult> {
  const { record, deps } = params;
  // info 只读聚焦会话复活契约：声明只读的记录恢复后策略必须仍生效（委派类型由契约声明）
  const seanceContract = resolveSeanceReviveContract(record);
  const taskCreate = deps.tools.TaskCreate as TaskCreateLike | undefined;
  if (typeof taskCreate?.execute !== 'function') {
    return { ok: false, error: 'TaskCreate 不可用' };
  }
  const before = new Set(deps.listTaskIds());
  try {
    // info 冷恢复：有转录时携带上次进度，避免从初始任务重派重复副作用
    const transcript = deps.readTranscript ? await deps.readTranscript(record) : null;
    // info 可续跑轮次校验：转录须含正文或未闭合调用，且须见过 assistant 消息产出
    // info （纯工具簿记转录代表模型从未产出消息，续跑无进度可衔接，防重复执行副作用）
    if (
      transcript?.trim() &&
      !(hasResumableTranscript(transcript) && hasSeenAssistantTranscript(transcript))
    ) {
      return { ok: false, error: '转录无可续跑内容' };
    }
    const resumeContext = buildTranscriptResumeContext(transcript);
    const text = await taskCreate.execute(
      {
        prompt: resumeContext ? `${record.task}\n\n${resumeContext}` : record.task,
        // info 委派类型优先取复活契约声明（只读聚焦会话恢复后策略不丢失），回退原记录
        ...(record.subagentType || seanceContract
          ? { subagentType: seanceContract?.agentName ?? record.subagentType }
          : {}),
        ...(record.keepAlive === true ? { keepAlive: true } : {}),
        // info 按调用模型：冷恢复沿用原任务的指定模型；缺省保持代理常规路由
        ...(record.model ? { model: record.model } : {}),
        // info provider 钉住：冷恢复沿用原记录，禁止重启后静默切换 provider
        ...(record.providerPin ? { providerPin: record.providerPin } : {}),
      },
      // info 父任务关联恢复：沿用原 TaskCreate 调用 id，重启后的子任务仍锚定原父消息；
      // info 旧记录缺失该字段时降级为恢复专用 id（不阻断续跑）
      { toolCallId: record.parentToolCallId?.trim() || `restore-${record.agentId}` },
    );
    if (text.trim().startsWith('error:')) {
      return { ok: false, error: text.trim() };
    }
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  }
  const created = deps.listTaskIds().find((id) => !before.has(id));
  await deps.markResumed(record, created).catch(() => undefined);
  return {
    ok: true,
    ...(created ? { taskId: created } : {}),
    ...(seanceContract ? { readOnly: seanceContract.readOnly } : {}),
  };
}
