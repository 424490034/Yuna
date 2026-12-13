import {
  ENGINE_RUNTIME_PYTHON,
  applyEngineProcessEnv,
} from '../../securityCore/processEnvContract';
import { envPassthroughKey, filterEnv, filterSensitiveEnv } from './pythonEnvPassthroughCore';
import type { EnvPassthrough } from './pythonEnvPassthroughCore';

// Python 子进程环境构造选项
export interface PythonEnvOptions {
  // 显式注入的环境
  env?: NodeJS.ProcessEnv;
  // 额外允许继承的环境变量白名单
  envPassthrough?: EnvPassthrough;
  // 子进程工作目录
  cwd?: string;
}

// 解释器可用性缓存：仅记录成功，按命令、目录与透传环境隔离
const interpreterAvailability = new Set<string>();

// 计算可用性缓存键，纳入透传设置避免跨设置误复用
export function availabilityKey(command: string, options: PythonEnvOptions): string {
  return [
    command,
    options.cwd ?? '',
    envPassthroughKey(options.envPassthrough, { ...process.env, ...options.env }),
  ].join('\0');
}

// 判断解释器是否已记录为可用
export function hasInterpreterAvailability(command: string, options: PythonEnvOptions): boolean {
  return interpreterAvailability.has(availabilityKey(command, options));
}

// 记录解释器可用
export function markInterpreterAvailability(command: string, options: PythonEnvOptions): void {
  interpreterAvailability.add(availabilityKey(command, options));
}

// 清除失效的解释器可用记录
export function forgetInterpreterAvailability(command: string, options: PythonEnvOptions): void {
  interpreterAvailability.delete(availabilityKey(command, options));
}

// 组装 Python 子进程环境：基础环境按白名单继承，显式注入仅阻断敏感键
export function buildPythonEnv(options: PythonEnvOptions): NodeJS.ProcessEnv {
  // 按透传白名单过滤后的基础环境
  const baseEnv = filterEnv(process.env, options.envPassthrough);
  // 显式注入的环境，保留调用方意图但屏蔽 provider 密钥
  const explicitEnv = filterSensitiveEnv(options.env);
  return applyEngineProcessEnv(
    { ...baseEnv, ...explicitEnv, PYTHONIOENCODING: 'utf-8' },
    { runtime: ENGINE_RUNTIME_PYTHON },
  );
}
