// info FFmpeg/ffprobe 功能探测
// info 执行二进制 -version，确认可运行且输出对应版本 banner；用于安装后校验等需要执行确认的场景
// info 仅缓存成功结果，按路径+大小+修改时间失效，避免瞬时失败长期影响重试

import { spawn } from 'node:child_process';
import { promises as fs } from 'node:fs';
import path from 'node:path';

import type { FfmpegBinaryName } from './ffmpegVerificationConfig';

/** 功能探测结果 */
export interface FfmpegFunctionalProbeResult {
  /** 是否可执行且输出版本 banner */
  ok: boolean;
  /** 截断后的命令输出（成功或失败诊断用） */
  output?: string;
  /** 失败原因 */
  error?: string;
}

/** 功能探测函数（可注入测试实现） */
export type FfmpegFunctionalProbe = (
  binaryPath: string,
  name: FfmpegBinaryName,
) => Promise<FfmpegFunctionalProbeResult>;

/** 单次探测超时（毫秒） */
const PROBE_TIMEOUT_MS = 10000;

/** 探测最大尝试次数（首次执行可能被 AV 扫描或临时文件锁影响） */
const PROBE_MAX_ATTEMPTS = 2;

/** 探测重试间隔（毫秒） */
const PROBE_RETRY_DELAY_MS = 500;

/** 输出保留上限（字符） */
const MAX_OUTPUT_CHARS = 8192;

/** 成功结果缓存上限 */
const MAX_CACHE_ENTRIES = 8;

/** 成功结果缓存有效期（毫秒） */
const CACHE_TTL_MS = 60_000;

/** 成功结果缓存条目 */
interface CachedProbe {
  /** 探测结果 */
  result: FfmpegFunctionalProbeResult;
  /** 缓存写入时间 */
  at: number;
}

/** 成功结果缓存：路径+大小+修改时间+目录修改时间 → 结果 */
const successCache = new Map<string, CachedProbe>();

/** 可取消延时 */
function delay(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

/** 截断命令输出 */
function truncateOutput(value: string): string {
  return value.length > MAX_OUTPUT_CHARS
    ? value.slice(0, MAX_OUTPUT_CHARS)
    : value;
}

/** 构造缓存键（包含目录修改时间，动态库增删后自动失效） */
async function buildCacheKey(binaryPath: string): Promise<string> {
  try {
    const stat = await fs.stat(binaryPath);
    const dirStat = await fs.stat(path.dirname(binaryPath)).catch(() => null);
    return `${binaryPath}|${stat.size}|${stat.mtimeMs}|${dirStat?.mtimeMs ?? 0}`;
  } catch {
    return binaryPath;
  }
}

/** 执行一次版本命令 */
function runVersionCommand(
  binaryPath: string,
  name: FfmpegBinaryName,
): Promise<FfmpegFunctionalProbeResult> {
  return new Promise((resolve) => {
    let settled = false;
    let timedOut = false;
    let stdout = '';
    let stderr = '';
    // 只允许结算一次，避免 error/close 重复回调
    const finish = (result: FfmpegFunctionalProbeResult): void => {
      if (settled) return;
      settled = true;
      resolve(result);
    };
    const child = spawn(binaryPath, ['-version'], {
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    // 超时强制终止，避免损坏二进制长期挂起
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill('SIGKILL');
    }, PROBE_TIMEOUT_MS);
    child.stdout?.on('data', (chunk: Buffer) => {
      if (stdout.length >= MAX_OUTPUT_CHARS) return;
      stdout += chunk.toString().slice(0, MAX_OUTPUT_CHARS - stdout.length);
    });
    child.stderr?.on('data', (chunk: Buffer) => {
      if (stderr.length >= MAX_OUTPUT_CHARS) return;
      stderr += chunk.toString().slice(0, MAX_OUTPUT_CHARS - stderr.length);
    });
    child.on('error', (error) => {
      clearTimeout(timer);
      finish({ ok: false, error: error.message });
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (timedOut) {
        finish({ ok: false, error: `版本命令超时（${PROBE_TIMEOUT_MS}ms）` });
        return;
      }
      const output = truncateOutput(`${stdout}${stderr}`.trim());
      if (code !== 0) {
        finish({ ok: false, output, error: `版本命令退出码 ${code ?? -1}` });
        return;
      }
      const banner = new RegExp(`\\b${name}\\s+version\\b`, 'i');
      if (!banner.test(output)) {
        finish({ ok: false, output, error: '未输出版本信息' });
        return;
      }
      finish({ ok: true, output });
    });
  });
}

/**
 * 探测 FFmpeg/ffprobe 是否可执行并输出版本信息
 * @param binaryPath 二进制路径
 * @param name 逻辑名
 * @returns 探测结果
 */
export async function probeFfmpegBinary(
  binaryPath: string,
  name: FfmpegBinaryName,
): Promise<FfmpegFunctionalProbeResult> {
  const cacheKey = await buildCacheKey(binaryPath);
  const cached = successCache.get(cacheKey);
  if (cached && Date.now() - cached.at <= CACHE_TTL_MS) {
    return cached.result;
  }
  if (cached) {
    successCache.delete(cacheKey);
  }
  // info 首次执行可能被 AV 扫描或临时文件锁影响，失败后重试一次再判定
  let result: FfmpegFunctionalProbeResult = { ok: false, error: '探测未执行' };
  for (let attempt = 1; attempt <= PROBE_MAX_ATTEMPTS; attempt += 1) {
    result = await runVersionCommand(binaryPath, name);
    if (result.ok) {
      break;
    }
    if (attempt < PROBE_MAX_ATTEMPTS) {
      await delay(PROBE_RETRY_DELAY_MS);
    }
  }
  if (result.ok) {
    successCache.set(cacheKey, { result, at: Date.now() });
    if (successCache.size > MAX_CACHE_ENTRIES) {
      const oldest = successCache.keys().next().value;
      if (oldest) {
        successCache.delete(oldest);
      }
    }
  }
  return result;
}
