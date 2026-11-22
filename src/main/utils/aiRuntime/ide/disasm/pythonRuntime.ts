import path from 'node:path';
import { spawn } from 'node:child_process';

import type { DisasmBackend, DisasmBackendId } from './backend';
import { DisasmUnavailableError } from './errors';
import { binjaPythonDir, type DisasmAvailability } from './install';
import { resolveWorkerScriptPath } from './paths';
import type { DisasmWorkerRuntime } from './protocol';
import type { DisassemblerSettings } from './settings';

/** 解析 worker 运行时的函数签名 */
export type WorkerRuntimeResolver = (backend: DisasmBackendId) => Promise<DisasmWorkerRuntime>;

/** Python 探针结果 */
export interface PythonProbeResult {
  /** 是否成功 */
  ok: boolean;
  /** 标准错误文本 */
  stderr: string;
}

/** 当前平台默认 Python 命令 */
function defaultPythonCommand(): string {
  return process.platform === 'win32' ? 'python' : 'python3';
}

/** 将进程环境转换为字符串字典 */
function stringEnv(source: NodeJS.ProcessEnv): Record<string, string> {
  const result: Record<string, string> = {};
  for (const [key, value] of Object.entries(source)) {
    if (typeof value === 'string') {
      result[key] = value;
    }
  }
  return result;
}

/** 后端对应的 Python 探针代码 */
function probeCode(backend: DisasmBackendId): string {
  switch (backend) {
    case 'ida':
      return "import importlib.util as u,sys;sys.exit(0 if u.find_spec('ida_domain') and u.find_spec('idapro') else 3)";
    case 'ghidra':
      return "import importlib.util as u,sys;sys.exit(0 if u.find_spec('pyghidra') else 3)";
    case 'binja':
      return "import importlib.util as u,sys;sys.exit(0 if u.find_spec('binaryninja') else 3)";
  }
}

/** 运行 Python 探针，超时或非零退出视为不可用 */
export function probePythonRuntime(
  command: string,
  code: string,
  env: Record<string, string>,
  timeoutMs = 30_000,
): Promise<PythonProbeResult> {
  return new Promise<PythonProbeResult>((resolve) => {
    let settled = false;
    const child = spawn(command, ['-c', code], {
      env,
      stdio: ['ignore', 'ignore', 'pipe'],
      windowsHide: true,
    });
    let stderr = '';
    child.stderr?.on('data', (chunk: Buffer) => {
      stderr += chunk.toString('utf8');
    });
    const finish = (ok: boolean): void => {
      if (settled) {
        return;
      }
      settled = true;
      clearTimeout(timer);
      resolve({ ok, stderr: stderr.trim() });
    };
    const timer = setTimeout(() => {
      try {
        child.kill('SIGKILL');
      } catch {
        // 已退出
      }
      finish(false);
    }, timeoutMs);
    timer.unref();
    child.once('error', () => finish(false));
    child.once('exit', (codeValue) => finish(codeValue === 0));
  });
}

/** 构造后端 worker 运行时环境 */
function buildRuntimeEnv(
  backend: DisasmBackendId,
  availability: DisasmAvailability,
): Record<string, string> {
  const env = stringEnv(process.env);
  env.PYTHONUNBUFFERED = '1';
  env.PYTHONIOENCODING = 'utf-8';
  if (backend === 'ida' && availability.ida) {
    env.IDADIR = availability.ida;
  }
  if (backend === 'binja' && availability.binja) {
    const pythonDir = binjaPythonDir(availability.binja);
    env.PYTHONPATH = env.PYTHONPATH
      ? `${pythonDir}${path.delimiter}${env.PYTHONPATH}`
      : pythonDir;
    env.BN_DISABLE_USER_PLUGINS = '1';
    env.BN_DISABLE_REPOSITORY_PLUGINS = '1';
    if (process.env.BN_USER_DIRECTORY) {
      env.BN_USER_DIRECTORY = process.env.BN_USER_DIRECTORY;
    }
  }
  if (backend === 'ghidra') {
    const readiness = availability.ghidraReadiness;
    if (readiness?.installDir) {
      env.GHIDRA_INSTALL_DIR = readiness.installDir;
    }
    if (readiness?.javaHome) {
      env.JAVA_HOME = readiness.javaHome;
    }
  }
  return env;
}

/** 校验后端当前可用，缺失时抛出明确降级错误 */
function requireInstall(backend: DisasmBackendId, availability: DisasmAvailability): string {
  switch (backend) {
    case 'ida':
      if (!availability.ida) {
        throw new DisasmUnavailableError(
          'IDA unavailable: no IDA install with idalib found (disassembler.idaInstallDir, $IDADIR, ida-config.json, standard paths).',
        );
      }
      return availability.ida;
    case 'binja':
      if (!availability.binja) {
        throw new DisasmUnavailableError(
          'Binary Ninja unavailable: no install with the core library found (disassembler.binjaInstallDir, $BN_INSTALL_DIR, lastrun, default install locations).',
        );
      }
      return availability.binja;
    case 'ghidra': {
      const readiness = availability.ghidraReadiness;
      if (readiness && readiness.state !== 'ready') {
        throw new DisasmUnavailableError(
          `Ghidra unavailable: ${readiness.reason ?? readiness.state}.`,
        );
      }
      if (!availability.ghidra) {
        throw new DisasmUnavailableError(
          'Ghidra unavailable: the current platform is not supported for headless analysis.',
        );
      }
      return readiness?.installDir ?? process.env.GHIDRA_INSTALL_DIR ?? '';
    }
  }
}

/** 解析后端 worker 运行时；缺少安装、脚本或解释器时明确降级 */
export async function resolveWorkerRuntime(options: {
  /** 后端 */
  backend: DisasmBackendId;
  /** 后端静态定义 */
  definition: DisasmBackend;
  /** 设置 */
  settings: DisassemblerSettings;
  /** 可用性 */
  availability: DisasmAvailability;
  /** 显式 worker 脚本覆盖 */
  workerScript?: string;
}): Promise<DisasmWorkerRuntime> {
  const install = requireInstall(options.backend, options.availability);
  const script = options.workerScript ?? resolveWorkerScriptPath(options.definition);
  if (!script) {
    throw new DisasmUnavailableError(
      `${options.definition.label} worker script ${options.definition.workerFile} is missing; install the disasm resources.`,
    );
  }
  const command = options.settings.pythonPath || process.env.YUNA_DISASM_PYTHON || defaultPythonCommand();
  const env = buildRuntimeEnv(options.backend, options.availability);
  if (options.backend === 'ghidra' && install) {
    env.GHIDRA_INSTALL_DIR = install;
  }
  const probe = await probePythonRuntime(command, probeCode(options.backend), env);
  if (!probe.ok) {
    const stderr = probe.stderr ? `: ${probe.stderr}` : '';
    throw new DisasmUnavailableError(
      `${options.definition.label} unavailable: no Python interpreter can run its worker (${command})${stderr}`,
    );
  }
  return { command, baseArgs: ['-u', script], env };
}
