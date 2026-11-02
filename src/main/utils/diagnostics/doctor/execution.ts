// info 单次诊断执行编排：把注册表检查装配为引擎输入，收敛进度快照与运行内共享探测

import {
  DOCTOR_CHECK_CATALOG,
  type DoctorCheckId,
  type DoctorCheckResult,
  type DoctorExecutionSnapshot,
  type DoctorTier,
} from '../../../../shared/types/doctor';

import { runDoctorChecks } from './engine';
import { doctorCheckRegistry } from './registry';
import type { DoctorContext, DoctorEngineDefinition, DoctorProbeOutcome } from './types';

// info 各层级默认超时（检查定义可覆盖）
const TIMEOUTS: Record<DoctorTier, number> = { quick: 1000, live: 15000 };

/** 一次诊断运行的执行体：已完成结论、活跃检查、运行内共享探测由本类收敛 */
export class DoctorExecution {
  // info 运行内共享探测池：同 key 的探测只发起一次（首个调用方的取消信号驱动）
  private readonly memo = new Map<string, Promise<unknown>>();
  private results: readonly DoctorCheckResult[] = [];

  constructor(private readonly ids: readonly DoctorCheckId[]) {}

  // info 当前进度快照（service 发布到状态机）
  snapshot(): DoctorExecutionSnapshot {
    return { results: this.results, activeCheckIds: [] };
  }

  // info 回写结论（fix 修复后复探回写用）
  updateResults(results: readonly DoctorCheckResult[]): void {
    this.results = results;
  }

  // info 运行内上下文：信号 + 共享探测
  private context(signal: AbortSignal): DoctorContext {
    return {
      signal,
      share: (key, factory) => {
        let value = this.memo.get(key);
        if (!value) {
          value = factory(signal);
          this.memo.set(key, value);
        }
        return value as ReturnType<typeof factory>;
      },
    };
  }

  // info 执行全部检查：进度经 onProgress 外抛（running 态轮询数据源）
  async execute(
    signal: AbortSignal,
    onProgress?: (results: readonly DoctorCheckResult[], activeCheckIds: readonly DoctorCheckId[]) => void,
  ): Promise<DoctorExecutionSnapshot> {
    const active = new Set<DoctorCheckId>();
    const settled = new Map(this.results.map((result) => [result.id, result]));
    this.results = (await runDoctorChecks<DoctorCheckId, DoctorProbeOutcome<DoctorCheckId>>({
      signal,
      initialResults: this.results,
      laneLimits: { live: 3 },
      checks: this.ids.map((id) => {
        const meta = DOCTOR_CHECK_CATALOG[id];
        const definition = doctorCheckRegistry[id] as unknown as DoctorEngineDefinition;
        return {
          id,
          requires: meta.requires,
          lane: meta.tier,
          timeoutMs: definition.timeoutMs ?? TIMEOUTS[meta.tier],
          run: (runSignal) => definition.run(this.context(runSignal)),
        };
      }),
      onStart: (id) => {
        active.add(id);
        onProgress?.([...settled.values()], [...active]);
      },
      onResult: (result) => {
        active.delete(result.id);
        settled.set(result.id, result as DoctorCheckResult);
        onProgress?.([...settled.values()], [...active]);
      },
    })) as DoctorCheckResult[];
    return this.snapshot();
  }
}
