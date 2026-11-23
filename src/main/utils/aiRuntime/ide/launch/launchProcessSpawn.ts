// info 使用已归一化请求启动真实进程：安全校验、禁用 Shell、透传参数/环境/目录并保留有界输出

import { spawn } from 'node:child_process'

import { SubprocessSecurityGuard } from '../../../subprocess/subprocessSecurityGuardCore'
import {
  DEFAULT_LAUNCH_STOP_GRACE_MS,
  DEFAULT_MAX_LAUNCH_OUTPUT_CHARS,
  type LaunchProcessOptions,
} from './launchBrokerTypes'
import { type NormalizedLaunchRequest } from './launchTypes'
import { LaunchProcess } from './launchProcessCore'
import {
  assertLaunchProcessId,
  assertNormalizedLaunchRequest,
  assertPositiveInteger,
  resolveEnv,
} from './launchProcessSupport'

/** 使用已归一化请求启动真实进程 */
export function spawnLaunchProcess(
  request: NormalizedLaunchRequest,
  options: LaunchProcessOptions,
): LaunchProcess {
  assertNormalizedLaunchRequest(request)
  assertLaunchProcessId(options.id)
  const maxOutputChars = options.maxOutputChars ?? DEFAULT_MAX_LAUNCH_OUTPUT_CHARS
  assertPositiveInteger(maxOutputChars, '输出上限')
  const stopGraceMs = options.stopGraceMs ?? DEFAULT_LAUNCH_STOP_GRACE_MS
  assertPositiveInteger(stopGraceMs, '停止等待时间')
  const security = new SubprocessSecurityGuard(options.security)
  security.assertSpawnInput({
    command: request.command,
    args: request.args,
    cwd: request.cwd,
  })
  const terminateTree = security.terminateTree
  const child = spawn(request.command, request.args, {
    cwd: request.cwd,
    env: security.buildEnvironment(resolveEnv(request, options.inheritEnv)),
    shell: false,
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
    detached: terminateTree && process.platform !== 'win32',
  })
  return new LaunchProcess({
    id: options.id,
    request,
    child,
    maxOutputChars,
    stopGraceMs,
    terminateTree,
    ...(options.onOutput ? { onOutput: options.onOutput } : {}),
  })
}
