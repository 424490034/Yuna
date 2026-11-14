/**
 * autolearnService — 停轮自动学习服务（IO 编排）
 *
 * 口径：
 * - 关闭时零副作用；失败只记录告警，绝不阻断主流程；
 * - 记忆写入沿用既有 memdir 存储；受管技能沿用工作区技能库；
 * - 告警进入进程内环形缓冲，供诊断面板与日志核对。
 */

import { aiLogger } from '../../../logger';
import { appendMemoryNotes } from '../memory/memdir';
import {
  buildAutolearnMemoryNote,
  buildManagedSkillDraft,
  resolveAutolearnSettings,
  shouldRunAutolearn,
  type AutolearnSettings,
  type AutolearnTurnSnapshot,
} from './autolearnCore';
import { writeManagedSkill } from './managedSkills';

/** 告警环形缓冲上限 */
const MAX_WARNINGS = 20;

/** 进程内告警缓冲 */
const warnings: string[] = [];

/** 记录一条自动学习告警（同时落日志） */
function recordWarning(message: string): void {
  const line = `${new Date().toISOString()} ${message}`;
  warnings.push(line);
  if (warnings.length > MAX_WARNINGS) {
    warnings.splice(0, warnings.length - MAX_WARNINGS);
  }
  aiLogger.warn(`[autolearn] ${message}`);
}

/** 读取最近自动学习告警（诊断用，最新在后） */
export function getAutolearnWarnings(): string[] {
  return [...warnings];
}

/** 清空自动学习告警（测试与手动复位用） */
export function clearAutolearnWarnings(): void {
  warnings.length = 0;
}

/** 自动学习执行结论 */
export interface AutolearnRunResult {
  /** 是否完整执行（跳过关不算失败） */
  ok: boolean;
  /** 跳过原因（disabled / below-threshold / empty-turn） */
  skipped?: 'disabled' | 'below-threshold' | 'empty-turn';
  /** 是否写入记忆 */
  memoryWritten: boolean;
  /** 受管技能标识 */
  skillSlug?: string;
  /** 失败告警 */
  warning?: string;
}

/** 读取并解析设置（宿主可直接传入原始设置对象） */
export function resolveAutolearnFromRaw(raw: unknown): AutolearnSettings {
  return resolveAutolearnSettings(raw);
}

/** 停轮后执行自动学习（记忆 + 受管技能，失败隔离） */
export async function runAutolearnAfterStop(params: {
  snapshot: AutolearnTurnSnapshot;
  settings: AutolearnSettings;
}): Promise<AutolearnRunResult> {
  const { snapshot, settings } = params;
  if (!shouldRunAutolearn({ settings, toolCallCount: snapshot.toolCallCount })) {
    return {
      ok: true,
      skipped: settings.enabled ? 'below-threshold' : 'disabled',
      memoryWritten: false,
    };
  }
  if (!snapshot.assistantText.trim()) {
    return { ok: true, skipped: 'empty-turn', memoryWritten: false };
  }
  let memoryWritten = false;
  let skillSlug: string | undefined;
  const failures: string[] = [];
  try {
    const note = buildAutolearnMemoryNote(snapshot);
    const written = await appendMemoryNotes(snapshot.workspaceRoot, [note]);
    memoryWritten = written.length > 0;
  } catch (error) {
    failures.push(`记忆写入失败：${error instanceof Error ? error.message : String(error)}`);
  }
  try {
    const draft = buildManagedSkillDraft(snapshot);
    const result = await writeManagedSkill({
      workspaceRoot: snapshot.workspaceRoot,
      draft,
    });
    skillSlug = result.slug;
  } catch (error) {
    failures.push(`受管技能写入失败：${error instanceof Error ? error.message : String(error)}`);
  }
  if (failures.length > 0) {
    const warning = failures.join('；');
    recordWarning(warning);
    return { ok: false, memoryWritten, skillSlug, warning };
  }
  aiLogger.info(
    `[autolearn] 停轮学习完成: thread=${snapshot.threadId}, memory=${memoryWritten}, skill=${skillSlug ?? '-'}`,
  );
  return { ok: true, memoryWritten, skillSlug };
}
