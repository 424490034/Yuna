// check-gate 执行流编排层：读记录 → 算指纹 → 判定 →（必要时）跑检查 → 校验无漂移后落盘。
//
// 关键不变式：记录必须描述“被检查过的内容”，因此在跑检查【前】取工作区快照，
// 检查通过后复核快照未漂移才落盘；期间若工作区被改动（并行任务/编辑器保存），放弃写记录，
// 下次提交保守重检，杜绝 TOCTOU 导致未检内容被认证。
import {
  GATE_RECORD_VERSION,
  computeFingerprint,
  decideGate,
  diffFingerprints,
  parseGateRecord,
  serializeRecord,
  type GateEffects,
} from './check-gate-core';

/** 执行流参数 */
export interface RunParams {
  /** 强制执行检查（跳过指纹判定） */
  force: boolean;
  /** 仅打印计划，不执行检查不写记录 */
  dryRun: boolean;
  /** 外部能力注入 */
  effects: GateEffects;
}

/** 取检查前快照；基线或指纹不可得时返回 null（宁可无记录不可错记录） */
function takeSnapshot(effects: GateEffects): { head: string; files: Record<string, string> } | null {
  try {
    const head = effects.getHead();
    return { head, files: computeFingerprint(effects, head) };
  } catch {
    return null;
  }
}

/**
 * 执行流主入口。
 * 记录以“检查启动时的 HEAD”为基线：后续 commit 只移动 HEAD 不改工作区，
 * 相对同一基线的变更内容不变，指纹天然稳定，实现“首次通过、后续无改动直接跳过”。
 */
export function runCheckGate(params: RunParams): number {
  const { force, dryRun, effects } = params;
  const record = parseGateRecord(effects.readRecord());

  // 决策阶段：以记录基线计算当前指纹；基线不可用时 current 为 null，走保守分支
  let current: Record<string, string> | null = null;
  if (record) {
    try {
      current = computeFingerprint(effects, record.head);
    } catch {
      current = null;
    }
  }
  const decision = decideGate({ record, current, force });
  effects.log(`[check-gate] ${decision.reason}`);

  if (decision.action === 'skip') {
    return 0;
  }
  if (dryRun) {
    effects.log('[check-gate] dry-run：未执行检查，未写入记录');
    return 0;
  }

  // 检查前快照：记录将被检查的确切内容（快照失败仍可跑检查，但不落盘）
  const snapshot = takeSnapshot(effects);

  const code = effects.runChecks();
  if (code !== 0) {
    effects.log('[check-gate] 快速门禁未通过，不更新指纹记录');
    return code;
  }
  if (!snapshot) {
    effects.log('[check-gate] 检查通过，但检查前指纹快照不可得，不写入记录');
    return 0;
  }

  // 检查后复核：快照期间工作区漂移则放弃落盘（漂移内容未被本次检查完整覆盖）
  let stable = false;
  try {
    stable = diffFingerprints(snapshot.files, computeFingerprint(effects, snapshot.head)).length === 0;
  } catch {
    stable = false;
  }
  if (!stable) {
    effects.log('[check-gate] 检查通过，但检查期间工作区发生漂移，不写入指纹记录');
    return 0;
  }

  try {
    effects.writeRecord(
      serializeRecord({
        version: GATE_RECORD_VERSION,
        head: snapshot.head,
        files: snapshot.files,
        recordedAt: effects.now(),
      }),
    );
    effects.log(
      `[check-gate] 检查通过，已记录指纹（基线 ${snapshot.head}，${Object.keys(snapshot.files).length} 个变更文件）`,
    );
  } catch (error) {
    effects.log(`[check-gate] 检查通过，但指纹记录写入失败：${(error as Error).message}`);
  }
  return 0;
}
