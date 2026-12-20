/**
 * pluginBuildRunner — 执行插件声明的构建脚本（有 IO）。
 *
 * 只有用户显式放行后才会走到这里；脚本按 npm 生命周期顺序串行执行，
 * 任一脚本失败即停止并返回失败脚本名，输出摘要保留尾部便于排查。
 *
 * 安全约束：
 *   - 命令原文来自插件 package.json，必须已在放行卡上向用户展示
 *   - 工作目录限制在插件目录内，超时上限固定，输出长度截断
 */
import { exec } from 'node:child_process';

import { buildWorkflowRuntimeEnv, resolveWorkflowRuntimeNode } from './workflow/workflowRuntime';
import { tryRunDshHostProcess } from './cordis/services/dshHostProcess';
import type { PluginBuildScript } from './pluginBuildApprovalCore';

/** 单条脚本执行超时上限（毫秒） */
export const PLUGIN_BUILD_SCRIPT_TIMEOUT_MS = 10 * 60 * 1000;

/** 输出保留上限（字符，保留尾部） */
const MAX_OUTPUT_CHARS = 4000;

/** 执行结果 */
export interface PluginBuildRunResult {
  /** 是否全部脚本执行成功 */
  ok: boolean;
  /** 失败脚本名（成功时 null） */
  failedScript: string | null;
  /** 合并输出摘要（尾部截断） */
  output: string;
}

/** 执行入参 */
export interface PluginBuildRunParams {
  /** 插件目录（脚本工作目录） */
  pluginDir: string;
  /** 待执行脚本（已按生命周期排序） */
  scripts: readonly PluginBuildScript[];
  /** 单条超时（毫秒，缺省 10 分钟） */
  timeoutMs?: number;
}

/**
 * 输出摘要截断（保留尾部：错误通常出现在最后几行）
 *
 * @param text 原始输出
 * @returns 截断后的摘要
 */
function truncateOutput(text: string): string {
  const trimmed = text.trim();
  if (trimmed.length <= MAX_OUTPUT_CHARS) {
    return trimmed;
  }
  return `…${trimmed.slice(trimmed.length - MAX_OUTPUT_CHARS)}`;
}

/**
 * 执行单条脚本
 *
 * @param command 脚本命令
 * @param cwd 工作目录
 * @param timeoutMs 超时
 * @returns 是否成功与输出
 */
async function runSingleScript(
  command: string,
  cwd: string,
  timeoutMs: number,
): Promise<{ ok: boolean; output: string }> {
  const env = buildWorkflowRuntimeEnv(resolveWorkflowRuntimeNode());
  const shell = process.platform === 'win32' ? process.env.ComSpec ?? 'cmd.exe' : '/bin/sh';
  const shellArgs = process.platform === 'win32'
    ? ['/d', '/s', '/c', command]
    : ['-c', command];
  const dshResult = await tryRunDshHostProcess({
    kind: 'plugin-build',
    label: command.slice(0, 120),
    command: shell,
    args: shellArgs,
    cwd,
    env,
    timeoutMs,
    maxOutputBytes: 1024 * 1024,
  });
  if (dshResult) {
    return {
      ok: !dshResult.timedOut && !dshResult.aborted && dshResult.exitCode === 0,
      output: `${dshResult.stdout}${dshResult.stderr}`,
    };
  }
  return new Promise((resolve) => {
    exec(
      command,
      { cwd, timeout: timeoutMs, windowsHide: true, env, maxBuffer: 1024 * 1024 },
      (error, stdout, stderr) => {
        const output = `${stdout ?? ''}${stderr ?? ''}`;
        resolve({ ok: !error, output: error && !output ? error.message : output });
      },
    );
  });
}

/**
 * 按顺序执行插件构建脚本
 *
 * @param params 执行入参
 * @returns 执行结果（失败即停止）
 */
export async function runPluginBuildScripts(params: PluginBuildRunParams): Promise<PluginBuildRunResult> {
  const timeoutMs = params.timeoutMs ?? PLUGIN_BUILD_SCRIPT_TIMEOUT_MS;
  const outputs: string[] = [];
  for (const script of params.scripts) {
    const result = await runSingleScript(script.command, params.pluginDir, timeoutMs);
    if (result.output) {
      outputs.push(`[${script.name}] ${truncateOutput(result.output)}`);
    }
    if (!result.ok) {
      return {
        ok: false,
        failedScript: script.name,
        output: truncateOutput(outputs.join('\n')),
      };
    }
  }
  return { ok: true, failedScript: null, output: truncateOutput(outputs.join('\n')) };
}
