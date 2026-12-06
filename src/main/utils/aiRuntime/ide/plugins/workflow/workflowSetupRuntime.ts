/**
 * workflowSetupRuntime — setup 步骤的命令执行与状态落盘（有 IO）。
 *
 * 与纯核心的分工：核心负责编排与判定，本模块负责真实执行子进程、
 * 写入 `.setup-state.json`（机器事实）与工作区启用清单（用户意图）。
 */
import { exec } from 'node:child_process';

import { aiLogger } from '../../../../logger';
import type { WorkflowSetupResult, WorkflowSetupExecutors } from './workflowSetupCore';
import { runWorkflowSetup } from './workflowSetupCore';
import type { WorkflowSetupSpec } from './workflowContributionCore';
import { buildWorkflowRuntimeEnv, resolveWorkflowRuntimeNode } from './workflowRuntime';

/** 输出捕获上限（防止长日志撑爆内存） */
const MAX_CAPTURE_BYTES = 64 * 1024;

/**
 * 执行单条命令（注入解析后的 Node 目录到 PATH）
 *
 * @param params 命令与超时
 * @returns 是否成功与输出摘要
 */
const runCommandWithRuntime: WorkflowSetupExecutors['runCommand'] = async ({ command, timeoutMs }) => {
  const resolution = resolveWorkflowRuntimeNode();
  const env = buildWorkflowRuntimeEnv(resolution);
  return new Promise((resolve) => {
    exec(
      command,
      {
        timeout: timeoutMs,
        windowsHide: true,
        env,
        maxBuffer: MAX_CAPTURE_BYTES,
      },
      (error, stdout, stderr) => {
        const output = `${stdout ?? ''}${stderr ?? ''}`;
        if (error) {
          resolve({
            ok: false,
            output,
            error: error.message || 'command-failed',
          });
          return;
        }
        resolve({ ok: true, output });
      },
    );
  });
};

/** 缺省执行器集合 */
export const defaultWorkflowSetupExecutors: WorkflowSetupExecutors = {
  runCommand: runCommandWithRuntime,
};

/**
 * 执行工作流 setup（使用缺省执行器或注入执行器）
 *
 * @param params 声明与可选执行器
 * @returns 执行结论
 */
export async function executeWorkflowSetup(params: {
  /** setup 声明 */
  setup: WorkflowSetupSpec | null;
  /** 已完成步骤 id（跳过已装） */
  completedStepIds?: readonly string[];
  /** 自定义执行器（测试注入） */
  executors?: WorkflowSetupExecutors;
  /** 工作流 id（日志用） */
  workflowId?: string;
}): Promise<WorkflowSetupResult> {
  const result = await runWorkflowSetup({
    setup: params.setup,
    executors: params.executors ?? defaultWorkflowSetupExecutors,
    ...(params.completedStepIds ? { completedStepIds: params.completedStepIds } : {}),
  });
  if (!result.ok) {
    aiLogger.warn(
      `[workflow] setup 失败 ${params.workflowId ?? '(unknown)'} 步骤 ${result.failedStepId ?? '?'}: ${
        result.error ?? 'unknown'
      }`,
    );
  } else {
    aiLogger.info(
      `[workflow] setup 完成 ${params.workflowId ?? '(unknown)'}${
        result.probeHit ? '（probe 命中，跳过安装）' : ''
      }`,
    );
  }
  return result;
}
