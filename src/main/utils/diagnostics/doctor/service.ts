// info 诊断服务：运行编排 + 状态机 + 修复三重防护（runId 绑定 / 报告 TTL / 修复前后复探）
// info 全局作用域单例：同一时刻至多一次运行，修复与运行互斥

import { randomUUID } from 'node:crypto';

import { app } from 'electron';

import {
  DOCTOR_CHECK_CATALOG,
  DOCTOR_REPORT_TTL_MS,
  type DoctorCancelResult,
  type DoctorCheckId,
  type DoctorCheckResult,
  type DoctorFixRequest,
  type DoctorFixResult,
  type DoctorReport,
  type DoctorRunResult,
  type DoctorState,
  type DoctorTier,
} from '../../../../shared/types/doctor';

import { findDoctorFixAllowance } from './fixWhitelist';
import { DoctorExecution } from './execution';
import { doctorCheckRegistry } from './registry';
import type { DoctorContextBase, DoctorEngineDefinition, DoctorFixOutcome } from './types';

/** 诊断服务（全局作用域单例，无生命周期资源，直接导出实例） */
export class DoctorService {
  private state: DoctorState = { status: 'idle' };
  private activeRun: { runId: string; controller: AbortController } | null = null;
  // info 最近一次运行的档案：修复请求凭 runId 绑定，凭 expiresAt 判过期
  private record: {
    runId: string;
    tier: DoctorTier;
    expiresAt: number;
    execution: DoctorExecution;
  } | null = null;

  // info 检查选择：显式展开前置依赖（未收录/未声明的依赖上抛，目录声明错误开发期暴露）
  private selectChecks(ids: readonly DoctorCheckId[]): DoctorCheckId[] {
    const selected = new Set<DoctorCheckId>();
    const visit = (id: DoctorCheckId, requiredBy?: DoctorCheckId): void => {
      if (selected.has(id)) return;
      const meta = DOCTOR_CHECK_CATALOG[id];
      if (!meta) throw new Error(`检查 ${id} 未收录`);
      if (requiredBy && !DOCTOR_CHECK_CATALOG[requiredBy].requires.includes(id)) {
        throw new Error(`检查 ${requiredBy} 未声明依赖 ${id}`);
      }
      selected.add(id);
      for (const dep of meta.requires) visit(dep, id);
    };
    for (const id of ids) visit(id);
    return [...selected];
  }

  // info 默认检查集：quick 仅快扫层级，live 追加深扫层级
  private defaultCheckIds(tier: DoctorTier): DoctorCheckId[] {
    return (Object.keys(DOCTOR_CHECK_CATALOG) as DoctorCheckId[]).filter(
      (id) => tier === 'live' || DOCTOR_CHECK_CATALOG[id].tier === 'quick',
    );
  }

  // info 报告基础信息
  private collectBasics() {
    return { version: app.getVersion(), platform: process.platform, arch: process.arch };
  }

  // info 结论汇总计数
  private summarize(results: readonly DoctorCheckResult[]) {
    const summary = { pass: 0, warn: 0, fail: 0, skip: 0, error: 0 };
    for (const result of results) summary[result.status] += 1;
    return summary;
  }

  // info 结论是否仍提供指定修复（修复前置校验的依据；targeted 修复须与结论携带的 target 一致）
  private offersFix(result: DoctorCheckResult | undefined, fixId: string, target?: string): boolean {
    if (!result || (result.status !== 'warn' && result.status !== 'fail')) return false;
    return result.actions.some(
      (action) => action.kind === 'fix' && action.fixId === fixId && action.target === target,
    );
  }

  /**
   * 复探单个检查（含前置依赖）。
   * 每次复探都新建执行体：原执行体已有结论会被引擎缓存命中跳过，无法反映磁盘最新状态。
   */
  private async probeCheck(checkId: DoctorCheckId, signal: AbortSignal): Promise<DoctorCheckResult | undefined> {
    if (!this.record) return undefined;
    const execution = new DoctorExecution(this.selectChecks([checkId]));
    const snapshot = await execution.execute(signal);
    return snapshot.results.find((result) => result.id === checkId);
  }

  /** 启动一次诊断：运行中重复调用返回 busy（携带可取消的 runId） */
  async run(tier: DoctorTier = 'quick'): Promise<DoctorRunResult> {
    if (this.activeRun) return { status: 'busy', runId: this.activeRun.runId };
    const runId = randomUUID();
    const ids = this.selectChecks(this.defaultCheckIds(tier));
    const controller = new AbortController();
    this.activeRun = { runId, controller };
    const startedAt = new Date();
    try {
      const execution = new DoctorExecution(ids);
      this.record = { runId, tier, expiresAt: Date.now() + DOCTOR_REPORT_TTL_MS, execution };
      this.state = {
        status: 'running',
        runId,
        tier,
        selectedCheckIds: ids,
        startedAt: startedAt.toISOString(),
        results: [],
        activeCheckIds: [],
      };
      const { results } = await execution.execute(controller.signal, (progress, activeCheckIds) => {
        if (this.state.status === 'running') {
          this.state = { ...this.state, results: progress, activeCheckIds };
        }
      });
      if (controller.signal.aborted) {
        this.state = { status: 'canceled', runId, selectedCheckIds: ids };
        return { status: 'canceled', runId };
      }
      const finishedAt = new Date();
      const report: DoctorReport = {
        schemaVersion: 1,
        runId,
        tier,
        selectedCheckIds: ids,
        startedAt: startedAt.toISOString(),
        finishedAt: finishedAt.toISOString(),
        expiresAt: new Date(finishedAt.getTime() + DOCTOR_REPORT_TTL_MS).toISOString(),
        basics: this.collectBasics(),
        results,
        summary: this.summarize(results),
      };
      this.record.expiresAt = Date.parse(report.expiresAt);
      this.state = { status: 'completed', report };
      return { status: 'completed', report };
    } catch (error) {
      // info running 态已发布：失败必须落终态，否则轮询端永久等待
      this.state = { status: 'failed', runId, selectedCheckIds: ids };
      throw error;
    } finally {
      this.activeRun = null;
    }
  }

  // info 当前状态快照（渲染层轮询读取）
  getState(): DoctorState {
    return this.state;
  }

  // info 取已完成报告（指定 runId 时必须匹配；导出/复制只允许终态报告）
  getCompletedReport(runId?: string): DoctorReport | null {
    if (this.state.status !== 'completed') return null;
    if (runId && this.state.report.runId !== runId) return null;
    return this.state.report;
  }

  /** 取消进行中的诊断 */
  cancel(runId: string): DoctorCancelResult {
    if (!this.activeRun || this.activeRun.runId !== runId) return { status: 'not_running' };
    this.activeRun.controller.abort();
    return { status: 'canceled' };
  }

  /**
   * 执行修复：三重防护后落地。
   * 1) runId 绑定与报告 TTL 校验；2) 修复前复探确认结论仍提供该修复；3) 修复后复探回写报告。
   */
  async fix(request: DoctorFixRequest): Promise<DoctorFixResult> {
    // info 防护一：档案缺失 / runId 不符 / 已过期 / 正在运行 → 拒绝
    if (!this.record || this.record.runId !== request.runId) {
      return { status: 'stale', reason: 'run_superseded' };
    }
    if (Date.now() > this.record.expiresAt) return { status: 'stale', reason: 'report_expired' };
    if (this.activeRun) return { status: 'stale', reason: 'run_superseded' };
    // info 白名单前置：未登记安全类型的修复组合绝不执行
    if (!findDoctorFixAllowance(request.checkId, request.fixId)) {
      return { status: 'stale', reason: 'fix_not_allowed' };
    }
    const definition = doctorCheckRegistry[request.checkId] as unknown as DoctorEngineDefinition;
    const handler = definition.fixes[request.fixId];
    if (!handler) return { status: 'stale', reason: 'finding_changed' };
    const target = request.target;
    const controller = new AbortController();
    this.activeRun = { runId: request.runId, controller };
    try {
      // info 防护二：修复前复探，结论不再提供该修复 → 拒绝（绝不基于过期结论动手）
      const before = await this.probeCheck(request.checkId, controller.signal);
      if (!this.offersFix(before, request.fixId, target)) {
        return { status: 'stale', reason: 'finding_changed', ...(before ? { result: before } : {}) };
      }
      let outcome: DoctorFixOutcome;
      try {
        // info 修复上下文的共享探测池为空（修复路径不做跨检查探测复用）；targeted 修复透传 target
        outcome = await handler({
          signal: controller.signal,
          share: (_key, factory) => factory(controller.signal),
          ...(target !== undefined ? { target } : {}),
        });
      } catch (error) {
        outcome = { status: 'failed', message: error instanceof Error ? error.message : String(error) };
      }
      // info 防护三：修复后复探并回写报告（UI 立即反映修复后状态）
      const after = await this.probeCheck(request.checkId, controller.signal);
      this.patchReport(after ? [after] : undefined);
      if (outcome.status === 'failed') {
        // info 复探结论缺省时回退修复前结论（防护二已保证 before 存在且带修复动作）
        return { ...outcome, result: (after ?? before)! };
      }
      return { status: outcome.status, result: after ?? before! };
    } finally {
      this.activeRun = null;
    }
  }

  // info 报告结论回写：completed 态下按 id 合并复探结果
  private patchReport(results: readonly DoctorCheckResult[] | undefined): void {
    if (this.state.status !== 'completed' || !results) return;
    const merged = [...new Map([...this.state.report.results, ...results].map((item) => [item.id, item])).values()];
    this.state = {
      status: 'completed',
      report: { ...this.state.report, results: merged, summary: this.summarize(merged) },
    };
  }
}

// info 修复上下文基类（service 内部构造 fix ctx 用，避免暴露 DoctorContext 全量）
export type { DoctorContextBase };

// info 全局单例（无长生命周期资源，服务化容器不接管）
export const doctorService = new DoctorService();
