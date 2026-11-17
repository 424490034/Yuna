/**
 * 检查器流式收集（CL2）
 * 逐检查器启动进程，边收输出边增量解析并回调已完成诊断；
 * 进程退出后再整段解析补齐尾部，每个诊断在一次收集中只回调一次。
 */
import { spawn } from 'node:child_process';
import path from 'node:path';
import { requiresShellExecution } from './executorAdapter';
import { checkerFailureDiagnostic, type CleanseCheckResult } from './manifestCore';
import { parseCleanseDiagnostics, parseCleansePrimary } from './parsersCore';
import { dedupeDiagnostics } from './parsersShared';
import { createCleanseStreamParser } from './streamParserCore';
import type { CleanseDiagnostic } from './types';
import type { DiscoveredChecker } from './cleanseTypes';

export type { CleanseCheckResult };

/** 检查器命令缺省超时（毫秒；长任务保守上限） */
const CHECKER_TIMEOUT_MS = 600_000;

/** 检查器流式收集汇总 */
export interface CleanseCheckerStreamSummary {
  /** 每个检查器的结构化结果 */
  checks: CleanseCheckResult[];
  /** 合并去重后的全部诊断 */
  diagnostics: CleanseDiagnostic[];
}

/** 单检查器进程运行上下文（注入式，便于单测替换） */
export interface CleanseCheckerRunContext {
  /** 检查器发现结果 */
  checker: DiscoveredChecker;
  /** 实际工作目录（绝对路径） */
  cwd: string;
  /** 标准输出增量回调 */
  onStdout: (chunk: string) => void;
  /** 标准错误增量回调 */
  onStderr: (chunk: string) => void;
  /** 中止信号 */
  signal?: AbortSignal;
}

/** 检查器进程运行器（返回退出码；启动失败抛错） */
export type CleanseStreamCommandRunner = (context: CleanseCheckerRunContext) => Promise<number | null>;

/** 收集入口参数 */
export interface CollectCheckerDiagnosticsInput {
  /** 项目根目录 */
  projectCwd: string;
  /** 已发现检查器 */
  discovered: readonly DiscoveredChecker[];
  /** 增量诊断回调（每诊断一次） */
  onDiagnostics: (diagnostics: readonly CleanseDiagnostic[]) => void;
  /** 中止信号 */
  signal?: AbortSignal;
  /** 进程运行器（缺省真实 spawn） */
  runChecker?: CleanseStreamCommandRunner;
}

/** 单检查器流式会话 */
export interface CleanseCheckerStreamSession {
  /** 喂入进程输出增量 */
  push(stdoutDelta: string, stderrDelta: string): void;
  /** 进程结束后整段补齐，返回结构化结果 */
  finish(exitCode: number | null, error?: string): CleanseCheckResult;
}

/**
 * 创建单检查器流式会话
 *
 * @param input 检查器、项目根与增量回调
 * @returns 流式会话
 */
export function createCheckerStreamSession(input: {
  checker: DiscoveredChecker;
  projectCwd: string;
  onDiagnostics: (diagnostics: readonly CleanseDiagnostic[]) => void;
}): CleanseCheckerStreamSession {
  const { checker, projectCwd, onDiagnostics } = input;
  const checkerCwd = path.resolve(projectCwd, checker.root);
  const context = { checker: checker.label, projectCwd, checkerCwd };
  const parser = createCleanseStreamParser(checker.parser, context);
  const emitted = new Set<string>();
  let stdout = '';
  let stderr = '';
  /** 过滤已回调过的诊断后回调 */
  const emit = (diagnostics: readonly CleanseDiagnostic[]): void => {
    const fresh = diagnostics.filter((diagnostic) => {
      const key = `${diagnostic.file ?? ''}\u0000${diagnostic.line ?? ''}\u0000${diagnostic.column ?? ''}\u0000${diagnostic.rule ?? ''}\u0000${diagnostic.message}`;
      if (emitted.has(key)) return false;
      emitted.add(key);
      return true;
    });
    if (fresh.length > 0) onDiagnostics(fresh);
  };
  return {
    push(stdoutDelta: string, stderrDelta: string): void {
      stdout += stdoutDelta;
      stderr += stderrDelta;
      emit(parser.push(stdoutDelta, stderrDelta));
    },
    finish(exitCode: number | null, error?: string): CleanseCheckResult {
      // info 退出后整段重解析：补上流式切分挂起的尾部内容，并去重
      const structured = parseCleansePrimary(checker.parser, { ...context, stdout, stderr });
      if ((exitCode !== null && exitCode !== 0) || error !== undefined) {
        // info 无可结构化输出时生成失败诊断，保证退出码/错误原因可定位
        if (structured.length === 0) {
          const failure = checkerFailureDiagnostic({
            checker: checker.label,
            exitCode,
            output: error ?? `${stderr}\n${stdout}`,
          });
          emit([failure]);
          return {
            id: checker.id,
            label: checker.label,
            language: checker.language,
            root: checker.root,
            command: checker.command,
            exitCode,
            diagnostics: [failure],
            ...(error ? { error } : {}),
          };
        }
      }
      const diagnostics = dedupeDiagnostics(
        structured.length > 0
          ? structured
          : parseCleanseDiagnostics(checker.parser, { ...context, stdout, stderr }),
      );
      emit(diagnostics);
      return {
        id: checker.id,
        label: checker.label,
        language: checker.language,
        root: checker.root,
        command: checker.command,
        exitCode,
        diagnostics,
        ...(error ? { error } : {}),
      };
    },
  };
}

/**
 * 并行收集全部已发现检查器的诊断（边收边回调）
 *
 * @param input 项目根、检查器清单与回调
 * @returns 每次检查的结构化结果与合并诊断
 */
export async function collectCheckerDiagnostics(
  input: CollectCheckerDiagnosticsInput,
): Promise<CleanseCheckerStreamSummary> {
  const runChecker = input.runChecker ?? spawnCheckerCommand;
  const checks = await Promise.all(
    input.discovered.map(async (checker) => {
      const session = createCheckerStreamSession({
        checker,
        projectCwd: input.projectCwd,
        onDiagnostics: input.onDiagnostics,
      });
      const cwd = path.resolve(input.projectCwd, checker.root);
      try {
        const exitCode = await runChecker({
          checker,
          cwd,
          signal: input.signal,
          onStdout: (chunk) => session.push(chunk, ''),
          onStderr: (chunk) => session.push('', chunk),
        });
        return session.finish(exitCode);
      } catch (error) {
        return session.finish(null, error instanceof Error ? error.message : String(error));
      }
    }),
  );
  return { checks, diagnostics: dedupeDiagnostics(checks.flatMap((check) => check.diagnostics)) };
}

/**
 * 缺省检查器进程运行器（spawn 流式读取；超时与中止统一 kill）
 *
 * @param context 检查器与增量回调
 * @returns 退出码
 */
export function spawnCheckerCommand(context: CleanseCheckerRunContext): Promise<number | null> {
  const { checker, cwd, onStdout, onStderr, signal } = context;
  return new Promise<number | null>((resolve, reject) => {
    const child = spawn(checker.binary, checker.args, {
      cwd,
      windowsHide: true,
      ...(requiresShellExecution(checker.binary) ? { shell: true } : {}),
    });
    const timer = setTimeout(() => child.kill(), CHECKER_TIMEOUT_MS);
    const abort = (): void => {
      child.kill();
    };
    signal?.addEventListener('abort', abort, { once: true });
    child.stdout?.setEncoding('utf8');
    child.stdout?.on('data', (chunk: string) => onStdout(chunk));
    child.stderr?.setEncoding('utf8');
    child.stderr?.on('data', (chunk: string) => onStderr(chunk));
    child.on('error', (error) => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', abort);
      reject(error);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', abort);
      resolve(code);
    });
  });
}
