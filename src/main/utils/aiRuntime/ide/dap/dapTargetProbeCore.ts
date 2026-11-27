/**
 * DAP 附加目标探测核心
 *
 * 口径：
 * - 未显式指定 adapter 时，按目标进程可执行名推断运行时适配器；
 * - 按端口附加时探测 /json/version，V8 inspector 走 js-debug，其余走 debugpy；
 * - 探测失败只返回 null/false，不抛出，不影响显式 adapter 路径。
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

/** 进程可执行名解析器（测试可注入） */
export type DapExecutableNameResolver = (pid: number) => string | null;

/** V8 inspector 探测器（测试可注入） */
export type DapV8InspectorProbe = (host: string, port: number) => Promise<boolean>;

/** 端口探测超时（毫秒） */
const ATTACH_PROBE_TIMEOUT_MS = 1_000;

/** 运行时可执行名 → 适配器 id */
const RUNTIME_ADAPTERS: ReadonlyArray<readonly [RegExp, string]> = [
  [/^(node|nodejs|deno|electron)(\.exe)?$/i, 'js-debug-adapter'],
  [/^python(\d+(\.\d+)*)?(\.exe)?$/i, 'debugpy'],
  [/^dotnet(\.exe)?$/i, 'netcoredbg'],
  [/^ruby(\.exe)?$/i, 'rdbg'],
  [/^php(\.exe)?$/i, 'php-debug-adapter'],
];

/** 合法 pid 归一化（非正整数或超范围返回 undefined） */
export function normalizeAttachPid(pid: number | undefined): number | undefined {
  if (pid === undefined || !Number.isInteger(pid) || pid <= 0 || pid > 0x7fff_ffff) {
    return undefined;
  }
  return pid;
}

/** 按可执行名匹配运行时适配器 id */
export function runtimeAdapterNameForImage(image: string | null | undefined): string | undefined {
  if (!image) {
    return undefined;
  }
  return RUNTIME_ADAPTERS.find(([pattern]) => pattern.test(image))?.[1];
}

/** 解析 Windows 进程映像名 */
function windowsImageName(pid: number): string | null {
  const result = spawnSync('tasklist', ['/FI', `PID eq ${pid}`, '/FO', 'CSV', '/NH'], {
    encoding: 'utf8',
    timeout: ATTACH_PROBE_TIMEOUT_MS,
    windowsHide: true,
  });
  if (result.status !== 0 || typeof result.stdout !== 'string') {
    return null;
  }
  const match = /^"([^"]+)"/.exec(result.stdout.trim());
  return match?.[1] ?? null;
}

/** 解析 POSIX 进程可执行名 */
function posixImageName(pid: number): string | null {
  try {
    if (process.platform === 'linux') {
      return path.basename(fs.readlinkSync(`/proc/${pid}/exe`));
    }
  } catch {
    // info /proc 不可读时回退 ps
  }
  const result = spawnSync('ps', ['-p', String(pid), '-o', 'comm='], {
    encoding: 'utf8',
    timeout: ATTACH_PROBE_TIMEOUT_MS,
  });
  if (result.status !== 0 || typeof result.stdout !== 'string') {
    return null;
  }
  return path.basename(result.stdout.trim()) || null;
}

/** 默认进程可执行名解析（平台命令失败返回 null） */
export const defaultExecutableNameOf: DapExecutableNameResolver = (pid) => {
  try {
    return process.platform === 'win32' ? windowsImageName(pid) : posixImageName(pid);
  } catch {
    return null;
  }
};

/** 默认 V8 inspector 探测：/json/version 返回 V8 或协议版本字段 */
export const defaultProbeV8Inspector: DapV8InspectorProbe = async (host, port) => {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ATTACH_PROBE_TIMEOUT_MS);
  timer.unref?.();
  try {
    const response = await fetch(`http://${host}:${port}/json/version`, { signal: controller.signal });
    if (!response.ok) {
      return false;
    }
    const body = (await response.json()) as Record<string, unknown>;
    return typeof body['V8-Version'] === 'string' || typeof body['Protocol-Version'] === 'string';
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
};

/**
 * 按 pid 推断运行时适配器 id。
 * @param pid 目标进程 id
 * @param resolveImage 可执行名解析器（缺省平台探测）
 * @returns 适配器 id 或 undefined
 */
export function runtimeAdapterForPid(
  pid: number | undefined,
  resolveImage: DapExecutableNameResolver = defaultExecutableNameOf,
): string | undefined {
  const target = normalizeAttachPid(pid);
  if (target === undefined) {
    return undefined;
  }
  return runtimeAdapterNameForImage(resolveImage(target));
}
