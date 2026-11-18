/**
 * executorAdapter — cleanse 修复/验证执行器真实接线（AG7a）
 *
 * 口径：
 * - 修复执行器：把批上下文（dispatchCore.buildBatchContext 任务书）交给子代理基建派发；
 *   单批结果回收为 CleanseBatchOutcome（失败不外泄异常，账目由 dispatchCore 收敛）。
 * - 验证执行器：按 checker 名在「已发现检查器清单」中命中条目，执行其 verifyArgs 命令，
 *   输出经 parsersCore 解析为统一诊断；未命中/执行失败回空集（验证通道不可用不阻断循环）。
 * - 子进程与子代理均注入式：真实实现对接本仓基建，单测注入 fake。
 */

import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import path from 'node:path';
import { buildBatchContext } from './dispatchCore';
import { parseCleanseDiagnostics } from './parsersCore';
import {
  DIFF_SCOPE_VIOLATION_PREFIX,
  describeDiffViolations,
  type CleanseRepairDiffGuard,
} from './repairDiffGuard';
import type { DiscoveredChecker } from './cleanseTypes';
import type {
  CleanseBatchOutcome,
  CleanseDiagnostic,
  CleanseRepairBatch,
  CleanseRepairExecutor,
  CleanseVerifyChecker,
  CleanseVerifyRunner,
} from './types';

const execFileAsync = promisify(execFile);

/**
 * Windows 下 .cmd/.bat 包装器不能被 execFile 直接启动（EINVAL），需要经 shell 执行；
 * 原生可执行文件与其他平台保持直接启动，避免参数被 shell 二次解析。
 */
export function requiresShellExecution(
  binary: string,
  platform: NodeJS.Platform = process.platform,
): boolean {
  return platform === 'win32' && /\.(?:cmd|bat)$/i.test(binary);
}

/** 验证命令缺省超时（毫秒；长任务验证的保守上限） */
const VERIFY_COMMAND_TIMEOUT_MS = 600_000;

/** 验证命令输出捕获上限（字节；与 git 封装同档防大输出爆内存） */
const VERIFY_COMMAND_MAX_BUFFER = 32 * 1024 * 1024;

/** 验证检查器名别名（语言族名 → 发现条目 id 段/可执行名） */
const VERIFY_CHECKER_ALIASES: Readonly<Record<string, readonly string[]>> = {
  'cargo-clippy': ['clippy', 'cargo'],
  'golangci-lint': ['golangci', 'vet', 'go'],
  gradle: ['gradle-check', 'maven-verify', 'javac'],
  dotnet: ['dotnet-build'],
};

/** 去掉可执行扩展名（Windows 包装器 .cmd/.bat/.exe） */
function binaryStem(binary: string): string {
  return path.basename(binary).replace(/\.(?:exe|cmd|bat)$/i, '');
}

/** 在已发现清单中按检查器名或别名命中条目 */
function findVerifyTarget(
  discovered: readonly DiscoveredChecker[],
  checkerName: string,
): DiscoveredChecker | undefined {
  const names = [checkerName, ...(VERIFY_CHECKER_ALIASES[checkerName] ?? [])];
  for (const name of names) {
    const entry = discovered.find(
      (item) =>
        item.id.split(':').includes(name) ||
        binaryStem(item.binary) === name ||
        item.label.toLowerCase() === name.toLowerCase(),
    );
    if (entry) return entry;
  }
  return undefined;
}

/** 子代理派发请求（修复执行器向子代理基建提交的最小契约） */
export interface CleanseSubagentRequest {
  /** 修复任务书（批上下文提示词，含诊断定位与语言约束） */
  prompt: string;
  /** 项目根目录（子代理工作区） */
  workspaceRoot: string;
  /** 承载线程 id（子代理归属线程，渲染层卡片锚定） */
  threadId: string;
  /** 批次序号（进度对账用） */
  batchIndex: number;
}

/** 子代理派发结论（真实基建返回任务 id 与产出；失败带原因） */
export interface CleanseSubagentResult {
  ok: boolean;
  /** 子代理产出文本（成功时） */
  output?: string;
  /** 子代理任务 id（成功时；快照查询用） */
  taskId?: string;
  /** 失败原因 */
  error?: string;
}

/** 子代理派发钩子：任务创建后立即回传 taskId，供迟到诊断 steer 原代理 */
export interface CleanseSubagentDispatchHooks {
  /** 子代理任务创建成功回调 */
  onTaskCreated?: (taskId: string) => void;
}

/** 子代理派发函数（真实实现对接 chat 侧 TaskCreate 派发路径；单测注入 fake） */
export type CleanseSubagentDispatcher = (
  request: CleanseSubagentRequest,
  hooks?: CleanseSubagentDispatchHooks,
) => Promise<CleanseSubagentResult>;

/** 修复执行器依赖（注入式） */
export interface CleanseRepairExecutorDeps {
  /** 项目根目录 */
  workspaceRoot: string;
  /** 承载线程 id */
  threadId: string;
  /** 子代理派发函数 */
  dispatchSubagent: CleanseSubagentDispatcher;
  /** 向原代理投递迟到诊断（缺省不提供：分发器回退到释放后重派） */
  sendFollowUp?: (taskId: string, diagnostics: readonly CleanseDiagnostic[]) => Promise<boolean>;
  /** 修复范围守卫（缺省不校验：仅供无文件系统的纯核场景） */
  diffGuard?: CleanseRepairDiffGuard;
}

/** 子进程命令执行函数（真实实现用 execFile；单测注入 fake） */
export type CleanseCommandRunner = (
  binary: string,
  args: readonly string[],
  cwd: string,
  timeoutMs: number,
) => Promise<{ stdout: string; stderr: string; exitCode: number }>;

/** 验证执行器依赖（注入式） */
export interface CleanseVerifyRunnerDeps {
  /** 项目根目录 */
  projectCwd: string;
  /** 已发现检查器清单（发现管线产物；缺省空集=全部验证回空） */
  discovered?: readonly DiscoveredChecker[];
  /** 子进程命令执行函数 */
  runCommand: CleanseCommandRunner;
}

/**
 * 创建修复执行器（真实接线：批任务书 → 子代理基建派发 → 结果回收）
 *
 * @param deps 工作区/线程与派发函数
 * @returns 修复执行器
 */
export function createCleanseRepairExecutor(deps: CleanseRepairExecutorDeps): CleanseRepairExecutor {
  /** 分发器代理序号 → 子代理 taskId（迟到诊断 steer 原代理的寻址表） */
  const workerTasks = new Map<number, string>();
  return {
    async run(batch: CleanseRepairBatch, worker?: number): Promise<CleanseBatchOutcome> {
      const context = buildBatchContext(batch);
      // info 修复前快照：只允许诊断行变化
      const before = await deps.diffGuard?.snapshot(
        batch.diagnostics.map((diagnostic) => diagnostic.file ?? ''),
      );
      try {
        const result = await deps.dispatchSubagent(
          {
            prompt: context.prompt,
            workspaceRoot: deps.workspaceRoot,
            threadId: deps.threadId,
            batchIndex: batch.index,
          },
          {
            ...(worker !== undefined
              ? {
                  onTaskCreated: (taskId: string) => {
                    workerTasks.set(worker, taskId);
                  },
                }
              : {}),
          },
        );
        if (!result.ok) {
          return {
            batchIndex: batch.index,
            success: false,
            output: '',
            error: result.error ?? '子代理派发失败',
          };
        }
        if (deps.diffGuard && before) {
          const violations = await deps.diffGuard.validate({ before, diagnostics: batch.diagnostics });
          if (violations.length > 0) {
            // info 修复越界即失败：由循环停止后续轮次，绝不自动提交
            return {
              batchIndex: batch.index,
              success: false,
              output: result.output ?? '',
              error: `${DIFF_SCOPE_VIOLATION_PREFIX} ${describeDiffViolations(violations)}`,
            };
          }
        }
        return {
          batchIndex: batch.index,
          success: true,
          output: result.output ?? '',
        };
      } catch (error) {
        // 执行器内异常收敛为失败结算，交由 dispatchCore 统一记账
        return {
          batchIndex: batch.index,
          success: false,
          output: '',
          error: error instanceof Error ? error.message : String(error),
        };
      } finally {
        if (worker !== undefined) {
          workerTasks.delete(worker);
        }
      }
    },
    // info 仅当真实子代理消息通道可用时暴露 followUp；否则分发器按无通道语义挂账后重派
    ...(deps.sendFollowUp
      ? {
          async followUp(worker: number, diagnostics: readonly CleanseDiagnostic[]): Promise<boolean> {
            const taskId = workerTasks.get(worker);
            if (!taskId) {
              return false;
            }
            return deps.sendFollowUp?.(taskId, diagnostics) ?? false;
          },
        }
      : {}),
  };
}

/**
 * 创建验证执行器（真实接线：checker 命中已发现清单 → 执行 verifyArgs 命令 → 解析诊断）
 *
 * @param deps 项目根、已发现清单与命令执行函数
 * @returns 验证执行器
 */
export function createCommandVerifyRunner(deps: CleanseVerifyRunnerDeps): CleanseVerifyRunner {
  const discovered = deps.discovered ?? [];
  return {
    async run(checker: CleanseVerifyChecker): Promise<CleanseDiagnostic[]> {
      // info 按检查器名/别名命中清单：验证只重跑已发现且可执行的检查器
      const entry = findVerifyTarget(discovered, checker.checker);
      if (!entry) {
        // info 验证不可用不能伪装成「无残留」：上抛由循环记录失败上下文并停止重试
        throw new Error(`验证检查器不可用：${checker.checker || '未知检查器'}`);
      }
      try {
        const result = await deps.runCommand(
          entry.binary,
          entry.verifyArgs,
          path.resolve(deps.projectCwd, entry.root),
          VERIFY_COMMAND_TIMEOUT_MS,
        );
        const parsed = parseCleanseDiagnostics(entry.parser, {
          checker: checker.checker,
          projectCwd: path.resolve(deps.projectCwd),
          checkerCwd: path.resolve(deps.projectCwd, entry.root),
          stdout: result.stdout,
          stderr: result.stderr,
        });
        // info 验证语言透传：loopCore 按语言分流验证检查器的回填依据
        return parsed.map((diagnostic) => ({ ...diagnostic, language: checker.language || diagnostic.language }));
      } catch (error) {
        // info 命令失败同样上抛：验证结果不可信时不得当作已修复
        throw error instanceof Error ? error : new Error(String(error));
      }
    },
  };
}

/**
 * 缺省子进程命令执行（execFile 封装：超时上限 / 大输出截断 / windows 隐藏窗口）
 *
 * @param binary 可执行文件
 * @param args 参数
 * @param cwd 工作目录
 * @param timeoutMs 超时毫秒
 * @returns 标准输出/标准错误/退出码
 */
export async function runCheckerCommand(
  binary: string,
  args: readonly string[],
  cwd: string,
  timeoutMs: number,
): Promise<{ stdout: string; stderr: string; exitCode: number }> {
  try {
    const { stdout, stderr } = await execFileAsync(binary, [...args], {
      cwd,
      timeout: timeoutMs,
      maxBuffer: VERIFY_COMMAND_MAX_BUFFER,
      windowsHide: true,
      // info npm 安装的检查器多为 .cmd 包装器，Windows 下经 shell 启动才能命中
      ...(requiresShellExecution(binary) ? { shell: true } : {}),
    });
    return { stdout, stderr, exitCode: 0 };
  } catch (error) {
    // info 检查器「有诊断」通常以非零退出表达：错误对象携带 stdout/stderr 时照常解析
    const err = error as { stdout?: string; stderr?: string; message?: string };
    if (typeof err.stdout === 'string' || typeof err.stderr === 'string') {
      return { stdout: err.stdout ?? '', stderr: err.stderr ?? '', exitCode: 1 };
    }
    throw error instanceof Error ? error : new Error(String(error));
  }
}
