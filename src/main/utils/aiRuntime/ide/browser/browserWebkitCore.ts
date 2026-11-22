// info WebKit/ABKit 主机探测：解析可执行文件、校验可用性并读取版本元数据
// info 只做本地文件与进程探测，不下载、不联网

import { execFile } from 'node:child_process';
import { constants as fsConstants } from 'node:fs';
import { access } from 'node:fs/promises';
import { dirname, extname, join, resolve } from 'node:path';
import {
  readVersionRecord,
  resolveAbkitHostName,
  resolveAbkitHostPath,
  statPathOrNull,
} from './browserWebkitMetadata';

export {
  ABKIT_VERSION_FILE,
  inspectAbkitInstall,
  resolveAbkitHostName,
  resolveAbkitHostPath,
  resolveAbkitInstallDir,
  type AbkitInstallInspection,
} from './browserWebkitMetadata';

/** 版本查询默认超时（毫秒） */
const DEFAULT_VERSION_TIMEOUT_MS = 3_000;
/** 版本号匹配模式（支持预发布后缀） */
const VERSION_PATTERN = /\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?/;
/** Windows 可直接执行的文件扩展名集合 */
const WINDOWS_EXECUTABLE_EXTENSIONS = new Set(['.exe', '.com', '.cmd', '.bat']);

/** WebKit 主机不可用原因 */
export type WebkitHostFailure =
  | 'missing'
  | 'not-a-file'
  | 'not-executable'
  | 'version-failed'
  | 'version-unparsed';
/** WebKit 主机可用性结果 */
export interface WebkitHostAvailability {
  available: boolean;
  executablePath?: string;
  version?: string;
  installDir?: string;
  versionFile?: string;
  recordedVersion?: string;
  stale: boolean;
  failure?: WebkitHostFailure;
  detail?: string;
}
/** 探测输入 */
export interface WebkitHostProbeInput {
  configuredPath?: string;
  env?: Record<string, string | undefined>;
  homeDir?: string;
  platform?: NodeJS.Platform;
  versionTimeoutMs?: number;
}
/** 命令执行结果 */
interface CommandOutcome {
  ok: boolean;
  stdout: string;
  stderr: string;
  failure?: string;
}

/** 执行可执行文件并限时收集输出 */
function runExecutable(
  executable: string,
  args: readonly string[],
  timeoutMs: number,
): Promise<CommandOutcome> {
  return new Promise((resolvePromise) => {
    const options = { timeout: timeoutMs, windowsHide: true, maxBuffer: 64 * 1024 };
    execFile(executable, [...args], options, (error, stdout, stderr) => {
      resolvePromise({
        ok: !error,
        stdout: typeof stdout === 'string' ? stdout : '',
        stderr: typeof stderr === 'string' ? stderr : '',
        ...(error ? { failure: error.message } : {}),
      });
    });
  });
}

/** 从命令输出中提取版本号 */
function extractVersion(output: string): string | undefined {
  return VERSION_PATTERN.exec(output)?.[0];
}

/** 归一化版本号（去掉首尾空白与前缀 v） */
function normalizeVersion(version: string): string {
  return version.trim().replace(/^[vV]/, '');
}

/** 依次尝试 --version 与 -v，返回真实版本或失败原因 */
async function queryVersion(
  executable: string,
  timeoutMs: number,
): Promise<{ version?: string; failure?: WebkitHostFailure; detail?: string }> {
  /** 版本查询候选参数 */
  const attempts: readonly (readonly string[])[] = [['--version'], ['-v']];
  /** 最近一次失败细节 */
  let detail = 'version output did not contain a version';
  /** 是否至少有一次命令正常退出 */
  let sawSuccess = false;
  for (const args of attempts) {
    const outcome = await runExecutable(executable, args, timeoutMs);
    sawSuccess = sawSuccess || outcome.ok;
    // info 仅在命令正常退出时采信版本，避免从错误输出中伪造成功
    const version = outcome.ok
      ? extractVersion(outcome.stdout) ?? extractVersion(outcome.stderr)
      : undefined;
    if (version) {
      return { version: normalizeVersion(version) };
    }
    if (outcome.failure) {
      detail = outcome.failure;
    }
  }
  return { failure: sawSuccess ? 'version-unparsed' : 'version-failed', detail };
}

/** 判断文件在当前平台是否可执行 */
async function isExecutable(
  filePath: string,
  platform: NodeJS.Platform,
): Promise<boolean> {
  if (platform === 'win32') {
    return WINDOWS_EXECUTABLE_EXTENSIONS.has(extname(filePath).toLowerCase());
  }
  try {
    await access(filePath, fsConstants.X_OK);
    return true;
  } catch {
    return false;
  }
}

/** 解析探测入口：显式设置优先，其次环境变量，最后 ABKit 默认路径 */
function resolveCandidatePath(
  input: WebkitHostProbeInput,
  platform: NodeJS.Platform,
): string {
  const env = input.env ?? process.env;
  const configured = (input.configuredPath ?? env.YUNA_WEBKIT_EXECUTABLE ?? '').trim();
  return configured
    ? resolve(configured)
    : resolveAbkitHostPath({ homeDir: input.homeDir, platform });
}

/** 构造不可用结果并保留已解析路径与元数据 */
function unavailable(input: {
  failure: WebkitHostFailure;
  detail: string;
  executablePath?: string;
  installDir?: string;
  versionFile?: string;
  recordedVersion?: string;
  stale?: boolean;
}): WebkitHostAvailability {
  return {
    available: false,
    failure: input.failure,
    detail: input.detail,
    stale: input.stale ?? true,
    ...(input.executablePath ? { executablePath: input.executablePath } : {}),
    ...(input.installDir ? { installDir: input.installDir } : {}),
    ...(input.versionFile ? { versionFile: input.versionFile } : {}),
    ...(input.recordedVersion ? { recordedVersion: input.recordedVersion } : {}),
  };
}

/** 探测 WebKit/ABKit 主机是否存在、可执行并返回真实版本 */
export async function probeWebkitHost(
  input: WebkitHostProbeInput = {},
): Promise<WebkitHostAvailability> {
  const platform = input.platform ?? process.platform;
  const candidate = resolveCandidatePath(input, platform);
  const candidateStat = await statPathOrNull(candidate);
  if (!candidateStat) {
    return unavailable({
      failure: 'missing',
      detail: `webkit host not found: ${candidate}`,
      executablePath: candidate,
      installDir: dirname(candidate),
      stale: false,
    });
  }
  /** 最终检查的可执行文件（配置目录时补主机文件名） */
  let executablePath = candidate;
  /** 可执行文件状态 */
  let executableStat = candidateStat;
  if (candidateStat.isDirectory()) {
    executablePath = join(candidate, resolveAbkitHostName(platform));
    const hostStat = await statPathOrNull(executablePath);
    if (!hostStat) {
      return unavailable({
        failure: 'missing',
        detail: `webkit host not found: ${executablePath}`,
        executablePath,
        installDir: candidate,
        stale: false,
      });
    }
    executableStat = hostStat;
  }
  const installDir = dirname(executablePath);
  const record = await readVersionRecord(installDir);
  if (!executableStat.isFile()) {
    return unavailable({
      failure: 'not-a-file',
      detail: `webkit host is not a file: ${executablePath}`,
      executablePath,
      installDir,
      ...record,
    });
  }
  if (!(await isExecutable(executablePath, platform))) {
    return unavailable({
      failure: 'not-executable',
      detail: `webkit host is not executable: ${executablePath}`,
      executablePath,
      installDir,
      ...record,
    });
  }
  const probed = await queryVersion(
    executablePath,
    input.versionTimeoutMs ?? DEFAULT_VERSION_TIMEOUT_MS,
  );
  if (!probed.version) {
    return unavailable({
      failure: probed.failure ?? 'version-failed',
      detail: probed.detail ?? 'version query failed',
      executablePath,
      installDir,
      ...record,
    });
  }
  return {
    available: true,
    executablePath,
    version: probed.version,
    installDir,
    ...record,
    stale:
      record.recordedVersion === undefined ||
      normalizeVersion(record.recordedVersion) !== probed.version,
  };
}
