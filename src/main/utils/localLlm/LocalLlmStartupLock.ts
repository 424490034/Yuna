/**
 * 本地 LLM 跨重启启动锁。
 *
 * 锁文件使用用户数据目录下的 local-llm 子目录，记录引擎 pid、端口、模块身份与启动时间。
 * 首次创建使用 O_EXCL 原子占位，接管时以临时文件 + rename 原子替换，释放时只删除与自身记录一致的锁。
 * 运行时令牌仅保存在该锁文件中，并以仅当前用户可读的权限收紧，不写入配置、日志或命令行。
 */

import { execFile } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { promises as fs } from 'node:fs';
import { userInfo } from 'node:os';
import { dirname } from 'node:path';
import { isLocalLlmPort } from '../../../shared/localLlm/contracts';
import { isLocalLlmProcessAlive } from './LocalLlmProcessTree';

// 锁文件名
export const LOCAL_LLM_STARTUP_LOCK_FILE_NAME = 'local-llm-startup.lock.json';

// 锁记录版本号
export const LOCAL_LLM_STARTUP_LOCK_VERSION = 1;

// 启动锁记录：包含仅当前用户可读的运行时令牌
export interface LocalLlmStartupLockRecord {
  // 记录版本
  version: typeof LOCAL_LLM_STARTUP_LOCK_VERSION;
  // 引擎进程 pid
  pid: number;
  // 引擎监听端口；尚未握手时为 0
  port: number;
  // 本次启动的运行时令牌
  token: string;
  // 模块唯一标识
  moduleId: string;
  // 模块版本
  moduleVersion: string;
  // 模块身份指纹（清单原始字节的 sha256）
  moduleKey: string;
  // 模块根目录绝对路径
  moduleRoot: string;
  // 模块入口绝对路径
  entrypointPath: string;
  // 启动时间（ISO-8601 字符串）
  startedAt: string;
}

// 启动锁读取结果
export type LocalLlmStartupLockReadResult =
  | { state: 'missing' }
  | { state: 'invalid'; reason: string }
  | { state: 'present'; record: LocalLlmStartupLockRecord };

// 启动锁原子占位结果
export type LocalLlmStartupLockAcquireResult =
  | { acquired: true; record: LocalLlmStartupLockRecord }
  | { acquired: false; existing: LocalLlmStartupLockReadResult };

// 启动锁可注入依赖
export interface LocalLlmStartupLockOptions {
  // 锁文件绝对路径
  lockFilePath: string;
  // 目标平台
  platform?: NodeJS.Platform;
  // 自定义权限收紧实现，测试可注入
  tightenPermissions?: (filePath: string) => Promise<void>;
}

// 当前平台默认收紧锁文件权限：POSIX 改 0600，Windows 移除继承并只授权当前用户
async function defaultTightenPermissions(filePath: string, platform: NodeJS.Platform): Promise<void> {
  if (platform !== 'win32') {
    await fs.chmod(filePath, 0o600);
    return;
  }
  let username = process.env.USERNAME ?? '';
  if (username.length === 0) {
    try {
      username = userInfo().username;
    } catch {
      username = '';
    }
  }
  if (username.length === 0) {
    return;
  }
  await new Promise<void>((resolve) => {
    const child = execFile(
      'icacls',
      [filePath, '/inheritance:r', '/grant:r', `${username}:F`],
      { windowsHide: true },
      () => resolve(),
    );
    child.once('error', () => resolve());
  });
}

// 判断未知值是否为合法锁记录
function parseLockRecord(value: unknown): LocalLlmStartupLockRecord | null {
  if (typeof value !== 'object' || value === null) {
    return null;
  }
  const candidate = value as Record<string, unknown>;
  if (candidate.version !== LOCAL_LLM_STARTUP_LOCK_VERSION) {
    return null;
  }
  const { pid, port, token, moduleId, moduleVersion, moduleKey, moduleRoot, entrypointPath, startedAt } =
    candidate;
  if (typeof pid !== 'number' || !Number.isInteger(pid) || pid <= 0) {
    return null;
  }
  if (typeof port !== 'number' || (port !== 0 && !isLocalLlmPort(port))) {
    return null;
  }
  if (typeof token !== 'string' || token.length === 0 || /\s/.test(token)) {
    return null;
  }
  const textFields = [moduleId, moduleVersion, moduleKey, moduleRoot, entrypointPath, startedAt];
  if (textFields.some((field) => typeof field !== 'string' || field.length === 0)) {
    return null;
  }
  if (typeof startedAt !== 'string' || Number.isNaN(Date.parse(startedAt))) {
    return null;
  }
  return {
    version: LOCAL_LLM_STARTUP_LOCK_VERSION,
    pid,
    port,
    token,
    moduleId: moduleId as string,
    moduleVersion: moduleVersion as string,
    moduleKey: moduleKey as string,
    moduleRoot: moduleRoot as string,
    entrypointPath: entrypointPath as string,
    startedAt,
  };
}

// 判断两条记录是否指向同一次启动：令牌与启动时间唯一标识一次启动，pid 可能随握手补全而变化
export function isSameLocalLlmStartupLockRecord(
  left: LocalLlmStartupLockRecord,
  right: LocalLlmStartupLockRecord,
): boolean {
  return left.token === right.token && left.startedAt === right.startedAt;
}

// 启动锁读写器
export class LocalLlmStartupLock {
  // 锁文件绝对路径
  readonly lockFilePath: string;
  // 目标平台
  private readonly platform: NodeJS.Platform;
  // 权限收紧实现
  private readonly tighten: (filePath: string) => Promise<void>;

  // 保存锁路径与可注入依赖
  constructor(options: LocalLlmStartupLockOptions) {
    this.lockFilePath = options.lockFilePath;
    this.platform = options.platform ?? process.platform;
    this.tighten =
      options.tightenPermissions ??
      ((filePath: string) => defaultTightenPermissions(filePath, this.platform));
  }

  // 读取并校验锁文件
  async read(): Promise<LocalLlmStartupLockReadResult> {
    let raw: string;
    try {
      raw = await fs.readFile(this.lockFilePath, 'utf8');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        return { state: 'missing' };
      }
      return { state: 'invalid', reason: 'unreadable' };
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      return { state: 'invalid', reason: 'invalid_json' };
    }
    const record = parseLockRecord(parsed);
    if (record === null) {
      return { state: 'invalid', reason: 'invalid_record' };
    }
    return { state: 'present', record };
  }

  // 以 O_EXCL 原子创建锁文件；已存在时返回现有内容
  async tryAcquire(record: LocalLlmStartupLockRecord): Promise<LocalLlmStartupLockAcquireResult> {
    await fs.mkdir(dirname(this.lockFilePath), { recursive: true });
    let handle: Awaited<ReturnType<typeof fs.open>> | null = null;
    try {
      handle = await fs.open(this.lockFilePath, 'wx', 0o600);
      await handle.writeFile(`${JSON.stringify(record)}\n`, 'utf8');
      await handle.sync();
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'EEXIST') {
        return { acquired: false, existing: await this.read() };
      }
      throw error;
    } finally {
      if (handle !== null) {
        await handle.close().catch(() => undefined);
      }
    }
    await this.tighten(this.lockFilePath);
    return { acquired: true, record };
  }

  // 以临时文件 + rename 原子替换锁内容，用于接管已有引擎后的所有权声明
  async replace(record: LocalLlmStartupLockRecord): Promise<void> {
    await fs.mkdir(dirname(this.lockFilePath), { recursive: true });
    const temporaryPath = `${this.lockFilePath}.${process.pid}.${randomBytes(6).toString('hex')}.tmp`;
    let handle: Awaited<ReturnType<typeof fs.open>> | null = null;
    try {
      handle = await fs.open(temporaryPath, 'wx', 0o600);
      await handle.writeFile(`${JSON.stringify(record)}\n`, 'utf8');
      await handle.sync();
      await handle.close();
      handle = null;
      await this.tighten(temporaryPath);
      await fs.rename(temporaryPath, this.lockFilePath);
    } catch (error) {
      if (handle !== null) {
        await handle.close().catch(() => undefined);
      }
      await fs.unlink(temporaryPath).catch(() => undefined);
      throw error;
    }
  }

  // 仅当锁内容仍与自身记录一致时删除锁文件
  async release(record: LocalLlmStartupLockRecord): Promise<boolean> {
    const current = await this.read();
    if (current.state !== 'present' || !isSameLocalLlmStartupLockRecord(current.record, record)) {
      return false;
    }
    try {
      await fs.unlink(this.lockFilePath);
      return true;
    } catch (error) {
      return (error as NodeJS.ErrnoException).code === 'ENOENT';
    }
  }

  // 无条件清除锁文件，供确认失效或损坏的锁使用
  async clear(): Promise<void> {
    await fs.unlink(this.lockFilePath).catch(() => undefined);
  }

  // 判断锁记录指向的进程是否仍存活
  isProcessAlive(record: LocalLlmStartupLockRecord): boolean {
    return isLocalLlmProcessAlive(record.pid);
  }
}
