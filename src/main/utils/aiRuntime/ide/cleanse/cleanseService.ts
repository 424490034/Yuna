/**
 * cleanseService — 清理修复循环触发入口与进度事件挂接（AG7b + AG6）
 *
 * 口径：
 * - 入口：入参 {workspaceRoot, threadId, checkers?, maxRounds?}；校验工作区与线程后启动异步运行，
 *   立即返回 runId；同线程同时只允许一个运行（防修复风暴）。
 * - 发现：缺省跑 discoverCleanseCheckers 双通道探测；入参 checkers 指定时只保留命中子集。
 * - 初始诊断：初始为零时对发现的首个检查器执行一次发现命令收集诊断（无检查器直接收敛）。
 * - 进度：循环 onProgress 逐条经 pushEvent 推送（事件含轮次/批次/已修/残留）；完成后推
 *   cleanse_report（reportCore.summarizeReport 产物）。全程快照可查（running/done/failed）。
 */

import { randomUUID } from 'node:crypto';
import { isOperatorWorkspaceDiagnosticsEnabled } from '../settings/operatorWorkspaceDiagnosticsGate';
import { buildCleanseReportText } from './cleanseSessionTextCore';
import { registerCleanseControl, releaseCleanseControl } from './cleanseRunControl';
import { resolveCleanseDiscovery } from './discoveryResolve';
import { runRepairLoop } from './loopCore';
import { buildCleanseManifest, formatCleanseManifestText, type CleanseCheckResult, type CleanseManifest } from './manifestCore';
import { summarizeReport } from './reportCore';
import { createCleanseRepairExecutor, createCommandVerifyRunner, runCheckerCommand } from './executorAdapter';
import { createFileDiffGuard } from './repairDiffGuard';
import { resolveCheckerStreamCollector, type CleanseCheckerStreamOverride } from './checkerStreamResolve';
import type { CleanseDiscoveryResult, CleanseSkippedChecker, DiscoveredChecker } from './cleanseTypes';
import type {
  CleanseDiagnostic,
  CleanseLoopSummary,
  CleanseProgressEvent,
  CleanseRepairExecutor,
  CleanseVerifyRunner,
} from './types';

/** 运行状态 */
export type CleanseRunStatus = 'running' | 'done' | 'failed';

/** 运行快照（状态查询出参） */
export interface CleanseRunSnapshot {
  runId: string;
  threadId: string;
  workspaceRoot: string;
  status: CleanseRunStatus;
  /** 终态汇总（done 时） */
  summary?: CleanseLoopSummary;
  /** 缺失检查器清单（发现完成后可查） */
  skipped?: CleanseSkippedChecker[];
  /** 结构化检查清单（完成时；状态查询的结构化通道） */
  manifest?: CleanseManifest;
  /** 失败原因（failed 时） */
  error?: string;
  startedAt: number;
  finishedAt?: number;
}

/** 服务依赖（注入式：发现/执行器构造/事件推送；单测替换 fake） */
export interface CleanseServiceDeps {
  /** 线程是否存在 */
  threadExists: (threadId: string) => boolean;
  /** 结构化事件推送（cleanse_started/cleanse_progress/cleanse_report/cleanse_failed） */
  pushEvent: (payload: Record<string, unknown>) => void;
  /** 终态报告追加到会话流（事件不持久化，重载后仍可回看结论） */
  appendResult?: (threadId: string, text: string) => void;
  /** 检查器完整发现结果（检出 + 缺失；优先于 discoverCheckers） */
  discoverSuite?: (projectCwd: string) => Promise<CleanseDiscoveryResult>;
  /** 检查器发现（缺省用 checkersCore 真实探测） */
  discoverCheckers?: (projectCwd: string) => Promise<DiscoveredChecker[]>;
  /** 检查器流式收集（缺省真实子进程流式解析；单测注入 fake） */
  collectCheckerStream?: CleanseCheckerStreamOverride;
  /** 修复执行器构造（缺省用 executorAdapter 子代理接线） */
  buildExecutor?: (context: { workspaceRoot: string; threadId: string; discovered: DiscoveredChecker[] }) => CleanseRepairExecutor;
  /** 验证执行器构造（缺省用 executorAdapter 命令接线） */
  buildVerifyRunner?: (context: { projectCwd: string; discovered: DiscoveredChecker[] }) => CleanseVerifyRunner;
  /** 工作区诊断安全门（缺省读操作者全局设置；测试可注入） */
  isWorkspaceDiagnosticsEnabled?: () => boolean;
}

/** 启动入参 */
export interface CleanseStartParams {
  /** 项目根目录（绝对路径） */
  workspaceRoot: string;
  /** 承载线程 id */
  threadId: string;
  /** 指定检查器 id 子集（缺省全部发现） */
  checkers?: string[];
  /** 轮次上限（缺省 loopCore 缺省 2） */
  maxRounds?: number;
  /** 初始诊断（缺省对首个发现检查器跑一次发现命令收集） */
  initialDiagnostics?: CleanseDiagnostic[];
}

/** 运行表（进程内存态；runId → 快照） */
const runs = new Map<string, CleanseRunSnapshot>();

/** 线程级运行互斥表（threadId → runId） */
const runningByThread = new Map<string, string>();

/**
 * 查询运行快照
 *
 * @param runId 运行 id
 * @returns 快照；未知 id 返回 null
 */
export function getCleanseRunSnapshot(runId: string): CleanseRunSnapshot | null {
  const snapshot = runs.get(runId);
  return snapshot ? { ...snapshot } : null;
}

/**
 * 查询线程当前在跑的清理运行 id
 *
 * @param threadId 线程 id
 * @returns 运行 id；无线程运行返回 null
 */
export function getActiveCleanseRunId(threadId: string): string | null {
  return runningByThread.get(threadId) ?? null;
}

/** 构建会话流报告文案（转发文本通道构造，含缺失检查器提示） */
export { buildCleanseReportText };

/** 落盘快照（写入后浅拷贝返回） */
function putRun(snapshot: CleanseRunSnapshot): CleanseRunSnapshot {
  runs.set(snapshot.runId, snapshot);
  return { ...snapshot };
}

/**
 * 启动一次清理修复运行（异步执行；立即返回 runId）
 *
 * @param deps 服务依赖
 * @param params 启动入参
 * @returns 运行 id 或失败原因（索引签名兼容 RPC 响应体）
 */
export async function startCleanseRun(
  deps: CleanseServiceDeps,
  params: CleanseStartParams,
): Promise<{ ok: boolean; runId?: string; error?: string; [key: string]: unknown }> {
  const workspaceRoot = params.workspaceRoot.trim();
  if (!workspaceRoot) {
    return { ok: false, error: 'invalid-cleanse-payload' };
  }
  if (!deps.threadExists(params.threadId)) {
    return { ok: false, error: 'thread-not-found' };
  }
  // info 工作区诊断安全门：项目检查器执行需操作者层开启（项目配置不可覆写）
  const workspaceDiagnosticsEnabled =
    (deps.isWorkspaceDiagnosticsEnabled ?? isOperatorWorkspaceDiagnosticsEnabled)();
  if (!workspaceDiagnosticsEnabled) {
    return { ok: false, error: 'workspace-diagnostics-disabled' };
  }
  if (runningByThread.has(params.threadId)) {
    return { ok: false, error: 'cleanse-run-in-flight' };
  }
  const runId = `cleanse-${randomUUID().slice(0, 8)}`;
  runningByThread.set(params.threadId, runId);
  putRun({
    runId,
    threadId: params.threadId,
    workspaceRoot,
    status: 'running',
    startedAt: Date.now(),
  });
  deps.pushEvent({ type: 'cleanse_started', threadId: params.threadId, runId, workspaceRoot });
  // 异步执行；失败统一收敛为 failed 快照与事件，不外泄
  void (async () => {
    let skipped: CleanseSkippedChecker[] = [];
    let checks: CleanseCheckResult[] = [];
    try {
      const discovery = await resolveCleanseDiscovery(workspaceRoot, {
        ...(deps.discoverSuite ? { discoverSuite: deps.discoverSuite } : {}),
        ...(deps.discoverCheckers ? { discoverCheckers: deps.discoverCheckers } : {}),
      });
      skipped = discovery.skipped;
      const discoveredAll = discovery.checkers;
      // 指定 checkers 子集过滤（按条目 id 前缀匹配）
      const discovered = params.checkers?.length
        ? discoveredAll.filter((item) => params.checkers?.some((name) => item.id.startsWith(name)))
        : discoveredAll;
      putRun({ runId, threadId: params.threadId, workspaceRoot, status: 'running', skipped, startedAt: runs.get(runId)?.startedAt ?? Date.now() });
      const initial = params.initialDiagnostics;
      const executor = deps.buildExecutor
        ? deps.buildExecutor({ workspaceRoot, threadId: params.threadId, discovered })
        : createCleanseRepairExecutor({
            workspaceRoot,
            threadId: params.threadId,
            dispatchSubagent: dispatchSubagentViaTaskTool,
            sendFollowUp: sendCleanseFollowUpViaBridge,
            diffGuard: createFileDiffGuard({ projectCwd: workspaceRoot }),
          });
      // info 同文件迟到诊断粘原代理：仅在执行器暴露真实子代理消息通道时启用
      const followUp = executor.followUp
        ? (worker: number, diagnostics: readonly CleanseDiagnostic[]) => executor.followUp!(worker, diagnostics)
        : undefined;
      const verify = deps.buildVerifyRunner
        ? deps.buildVerifyRunner({ projectCwd: workspaceRoot, discovered })
        : createCommandVerifyRunner({ projectCwd: workspaceRoot, discovered, runCommand: runCheckerCommand });
      const summary = await runRepairLoop({
        initialDiagnostics: initial ?? [],
        executor,
        verify,
        maxRounds: params.maxRounds,
        ...(followUp ? { followUp } : {}),
        // info 未注入初始诊断时走流式收集：检查器边跑边派发，不等待全部结束
        ...(initial
          ? {}
          : {
              collectDiagnostics: async (onBatch: (batch: readonly CleanseDiagnostic[]) => void, signal?: AbortSignal) => {
                const collected = await resolveCheckerStreamCollector(deps.collectCheckerStream, {
                  projectCwd: workspaceRoot,
                  discovered,
                  onDiagnostics: onBatch,
                  ...(signal ? { signal } : {}),
                });
                checks = collected.checks;
                return collected.diagnostics;
              },
            }),
        onProgress: (event: CleanseProgressEvent) => {
          deps.pushEvent({ type: 'cleanse_progress', threadId: params.threadId, runId, event });
        },
        // info 运行控制器与所有权冲突透传到 RPC 层（暂停/恢复/取消可用）
        onDispatchControl: (control) => registerCleanseControl(runId, control),
        onOwnershipConflict: (conflict) => {
          deps.pushEvent({ type: 'cleanse_conflict', threadId: params.threadId, runId, conflict });
        },
      });
      const report = summarizeReport({
        initialDiagnostics: initial ?? summary.initialDiagnostics,
        rounds: summary.rounds,
        unlocatableDiagnostics: summary.unlocatableDiagnostics,
        aborted: summary.status === 'aborted',
      });
      const manifest = buildCleanseManifest({ checks, skipped, diagnostics: report.remainingDiagnostics });
      putRun({ runId, threadId: params.threadId, workspaceRoot, status: 'done', summary, skipped, manifest, startedAt: runs.get(runId)?.startedAt ?? Date.now(), finishedAt: Date.now() });
      // info 双通道：结构化清单走事件/状态查询，文本清单落会话流
      deps.pushEvent({ type: 'cleanse_report', threadId: params.threadId, runId, report, skipped, manifest });
      deps.appendResult?.(
        params.threadId,
        `${buildCleanseReportText(runId, report, skipped)}\n\n${formatCleanseManifestText(manifest)}`,
      );
    } catch (error) {
      putRun({
        runId,
        threadId: params.threadId,
        workspaceRoot,
        status: 'failed',
        skipped,
        error: error instanceof Error ? error.message : String(error),
        startedAt: runs.get(runId)?.startedAt ?? Date.now(),
        finishedAt: Date.now(),
      });
      const failureText = error instanceof Error ? error.message : String(error);
      deps.pushEvent({
        type: 'cleanse_failed',
        threadId: params.threadId,
        runId,
        error: failureText,
      });
      // info 失败同样落会话流，避免只有瞬时事件而无历史记录
      deps.appendResult?.(params.threadId, `清理修复失败（运行 ${runId}）：${failureText}`);
    } finally {
      releaseCleanseControl(runId);
      runningByThread.delete(params.threadId);
    }
  })();
  return { ok: true, runId };
}

/**
 * 真实子代理派发（对接 ideChatService TaskCreate 派发路径的动态桥；
 * 动态 import 防止测试环境加载重依赖链）
 *
 * @param request 派发请求
 * @returns 派发结论
 */
async function dispatchSubagentViaTaskTool(
  request: {
    prompt: string;
    workspaceRoot: string;
    threadId: string;
    batchIndex: number;
  },
  hooks?: { onTaskCreated?: (taskId: string) => void },
): Promise<{ ok: boolean; output?: string; taskId?: string; error?: string }> {
  const { dispatchCleanseSubagent } = await import('./cleanseSubagentBridge');
  return dispatchCleanseSubagent(request, hooks);
}

/**
 * 真实子代理消息通道：向原代理投递迟到诊断（动态 import 防测试环境加载重依赖链）
 *
 * @param taskId 原代理任务 id
 * @param diagnostics 迟到诊断
 * @returns 是否成功入队
 */
async function sendCleanseFollowUpViaBridge(
  taskId: string,
  diagnostics: readonly CleanseDiagnostic[],
): Promise<boolean> {
  const { sendCleanseFollowUp } = await import('./cleanseSubagentBridge');
  return sendCleanseFollowUp(taskId, diagnostics);
}
