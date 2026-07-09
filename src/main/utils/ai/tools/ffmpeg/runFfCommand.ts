import * as z from 'zod';
import { spawn } from 'child_process';
import * as fs from 'fs/promises';
import { requestConfirmation } from '../../utils/interaction';
import { getFfmpegPath } from '../../../node/ffmpeg';
import { MERGE_CONFIG_TOOL_FFPROBE_PATH } from '../../../../config/config';
import {
  endToolExec,
  logToolExec,
  progressToolExec,
  startToolExec,
} from './utils';
import type { AnyAgentTool } from '../_shared/toolTypes';

/** 分割状态类型 */
type SplitState = {
  tokens: string[];
  current: string;
  quote: '"' | "'" | null;
};

/**
 * 分割命令参数字符串
 * @param command 命令字符串
 * @returns 参数数组
 */
function splitArgs(command: string): string[] {
  const state: SplitState = { tokens: [], current: '', quote: null };
  const input = command.trim();

    for (let i = 0; i < input.length; i += 1) {
      const ch = input[i];

      if (state.quote) {
        if (ch === state.quote) {
          state.quote = null;
        } else {
          state.current += ch;
        }
        continue;
      }

      if (ch === '"' || ch === "'") {
        state.quote = ch;
        continue;
      }

      if (/\s/.test(ch)) {
        if (state.current) {
          state.tokens.push(state.current);
          state.current = '';
        }
        continue;
      }

      state.current += ch;
    }

    if (state.current) {
      state.tokens.push(state.current);
    }

    return state.tokens;
  }

/**
 * 检查文件是否存在
 * @param filePath 文件路径
 * @returns 是否存在
 */
async function fileExists(filePath: string): Promise<boolean> {
    try {
      await fs.access(filePath);
      return true;
    } catch {
      return false;
    }
  }

/**
 * 查找第一个输入路径
 * @param args 参数数组
 * @returns 输入路径或 undefined
 */
function findFirstInputPath(args: string[]): string | undefined {
    for (let i = 0; i < args.length - 1; i += 1) {
      if (args[i] === '-i') {
        return args[i + 1];
      }
    }
    return undefined;
  }

/**
 * 尝试获取媒体时长（毫秒）
 * @param inputPath 输入路径
 * @returns 时长（毫秒) 或 undefined
 */
async function tryGetDurationMs(
  inputPath: string,
): Promise<number | undefined> {
    const { ffmpegEnv } = getFfmpegPath();
    const ffprobePath = MERGE_CONFIG_TOOL_FFPROBE_PATH;

    const output = await new Promise<{ stdout: string; exitCode: number | null }>(
      (resolve, reject) => {
        const child = spawn(
          ffprobePath,
          [
            '-v',
            'error',
            '-show_entries',
            'format=duration',
            '-of',
            'default=nw=1:nk=1',
            inputPath,
          ],
          { env: ffmpegEnv },
        );

        let stdout = '';
        child.stdout.on('data', (buf: Buffer) => {
          stdout += buf.toString();
        });
        child.on('error', (err) => reject(err));
        child.on('close', (code) => resolve({ stdout, exitCode: code }));
      },
    );

    if (output.exitCode !== 0) return undefined;
    const seconds = Number(output.stdout.trim());
    if (!Number.isFinite(seconds) || seconds <= 0) return undefined;
    return Math.floor(seconds * 1000);
  }

/** runFfCommand 工具参数类型 */
type RunFfCommandParams = {
  /** 选择执行 ffmpeg 或 ffprobe */
  tool: 'ffmpeg' | 'ffprobe';
  /** 参数数组（推荐优先使用） */
  args?: string[];
  /** 参数字符串（会做简单按空格/引号切分，不支持复杂转义） */
  command?: string;
  /** 超时时间（毫秒），默认 30 分钟 */
  timeoutMs?: number;
};

/** runFfCommand 工具参数定义 */
const parameters = z.object({
  tool: z.enum(['ffmpeg', 'ffprobe']).describe('选择执行 ffmpeg 或 ffprobe'),
  args: z.array(z.string()).describe('参数数组（推荐优先使用）').optional(),
  command: z.string().describe('参数字符串（会做简单按空格/引号切分，不支持复杂转义）').optional(),
  timeoutMs: z.number().default(30 * 60 * 1000).describe('超时时间（毫秒），默认 30 分钟').optional(),
});

/**
 * 直接执行 ffmpeg/ffprobe 指令
 * 该工具会强制向用户请求确认后才会执行
 */
export const runFfCommand: AnyAgentTool<RunFfCommandParams> = {
  name: 'runFfCommand',
  description:
    '直接执行 ffmpeg/ffprobe 指令（兜底能力）。该工具会强制向用户请求确认后才会执行。',
  parameters,
  execute: async (params: RunFfCommandParams) => {
    const { tool: which, args, command, timeoutMs } = params;
    let finished = false;

    /** 安全结束工具执行，防止重复调用 */
    const safeEnd = (
      status: 'success' | 'error' | 'cancelled',
      message?: string,
    ) => {
      if (finished) return;
      finished = true;
      endToolExec('runFfCommand', status, message);
    };

    try {
      /** 解析参数 */
      const parsedArgs =
        Array.isArray(args) && args.length > 0
          ? args
          : command && command.trim()
            ? splitArgs(command)
            : [];

      if (parsedArgs.length === 0) {
        safeEnd('error', '未提供可执行参数');
        return '未提供可执行参数，请传入 args 或 command。';
      }

      const printable = `${which} ${parsedArgs.join(' ')}`.trim();
      startToolExec('runFfCommand', printable);
      progressToolExec('runFfCommand', { stage: '等待确认' });

      /** 请求用户确认 */
      const confirmed = await requestConfirmation(
        `是否确认执行: ${printable}?`,
        {
          operation: 'runFfCommand',
          tool: which,
          args: parsedArgs,
        },
      );

      if (!confirmed) {
        safeEnd('cancelled', '用户取消确认');
        return `用户取消了执行: ${printable}`;
      }

      const { ffmpegEnv, ffmpegPath } = getFfmpegPath();
      const execPath =
        which === 'ffprobe' ? MERGE_CONFIG_TOOL_FFPROBE_PATH : ffmpegPath;
      progressToolExec('runFfCommand', { stage: '执行中' });

      /** 判断是否需要注入进度参数 */
      const shouldInjectProgress =
        which === 'ffmpeg' && !parsedArgs.includes('-progress');
      const effectiveArgs = shouldInjectProgress
        ? ['-progress', 'pipe:2', '-nostats', ...parsedArgs]
        : parsedArgs;

      /** 获取输入路径和时长信息用于进度计算 */
      const maybeInputPath =
        which === 'ffmpeg' ? findFirstInputPath(parsedArgs) : undefined;
      const durationMs =
        shouldInjectProgress &&
        maybeInputPath &&
        (await fileExists(maybeInputPath))
          ? await tryGetDurationMs(maybeInputPath)
          : undefined;

      /** 执行命令 */
      const result = await new Promise<{
        stdout: string;
        stderr: string;
        exitCode: number | null;
        timedOut: boolean;
      }>((resolve, reject) => {
        const child = spawn(execPath, effectiveArgs, {
          env: ffmpegEnv,
        });

        let stdout = '';
        let stderr = '';
        let timedOut = false;
        let stderrCarry = '';
        let lastLogAt = 0;

        /** 设置超时定时器 */
        const timer = setTimeout(() => {
          timedOut = true;
          try {
            child.kill();
          } catch (e) {
            void e;
          }
        }, timeoutMs);

        /** 处理标准输出 */
        child.stdout.on('data', (buf: Buffer) => {
          const text = buf.toString();
          stdout += text;
          const now = Date.now();
          if (now - lastLogAt > 80) {
            lastLogAt = now;
            logToolExec('runFfCommand', 'stdout', text);
          }
        });

        /** 处理标准错误输出 */
        child.stderr.on('data', (buf: Buffer) => {
          const text = buf.toString();
          stderr += text;

          if (!shouldInjectProgress) {
            const now = Date.now();
            if (now - lastLogAt > 80) {
              lastLogAt = now;
              logToolExec('runFfCommand', 'stderr', text);
            }
            return;
          }

          stderrCarry += text;
          const lines = stderrCarry.split(/\r?\n/);
          stderrCarry = lines.pop() ?? '';

          lines.forEach((line) => {
            const trimmed = line.trim();
            if (!trimmed) return;

            const eqIndex = trimmed.indexOf('=');
            if (eqIndex <= 0) {
              logToolExec('runFfCommand', 'stderr', trimmed);
              return;
            }

            const key = trimmed.slice(0, eqIndex);
            const value = trimmed.slice(eqIndex + 1);

            if (key === 'out_time') {
              progressToolExec('runFfCommand', {
                timemark: value,
              });
              return;
            }

            if (key === 'out_time_ms') {
              const outTimeMs = Number(value);
              const percent =
                durationMs && Number.isFinite(outTimeMs) && outTimeMs >= 0
                  ? Math.min(100, Math.max(0, (outTimeMs / durationMs) * 100))
                  : undefined;
              progressToolExec('runFfCommand', {
                percent:
                  percent !== undefined
                    ? Number(percent.toFixed(2))
                    : undefined,
              });
              return;
            }

            if (key === 'progress') {
              if (value === 'end') {
                progressToolExec('runFfCommand', { percent: 100 });
              }
              return;
            }

            if (key === 'speed' || key === 'fps' || key === 'frame') {
              return;
            }

            logToolExec('runFfCommand', 'stderr', trimmed);
          });
        });

        child.on('error', (err) => {
          clearTimeout(timer);
          reject(err);
        });
        child.on('close', (code) => {
          clearTimeout(timer);
          resolve({ stdout, stderr, exitCode: code, timedOut });
        });
      });

      /** 根据执行结果设置状态 */
      if (result.timedOut) {
        safeEnd('cancelled', '执行超时');
      } else if (result.exitCode === 0) {
        safeEnd('success');
      } else {
        safeEnd('error', `退出码: ${result.exitCode ?? 'null'}`);
      }

      return JSON.stringify(
        {
          tool: which,
          executablePath: execPath,
          args: effectiveArgs,
          exitCode: result.exitCode,
          timedOut: result.timedOut,
          stdout: result.stdout,
          stderr: result.stderr,
        },
        null,
        2,
      );
    } catch (error) {
      safeEnd('error', error instanceof Error ? error.message : String(error));
      if (error instanceof Error) {
        return `执行失败: ${error.message}`;
      }
      return `执行失败: ${String(error)}`;
    }
  },
};
