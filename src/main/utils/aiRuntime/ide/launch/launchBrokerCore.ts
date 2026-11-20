// info 启动代理：接收原始请求并强制校验，按提供方类型策略启动真实进程

import { randomUUID } from 'node:crypto'

import {
  LaunchBrokerError,
  type LaunchBrokerOptions,
  type LaunchProcessOptions,
} from './launchBrokerTypes'
import {
  type LaunchProviderKind,
  type LaunchValidationOptions,
  validateLaunchRequest,
} from './launchRequestCore'
import { type LaunchProcess } from './launchProcessCore'
import { spawnLaunchProcess } from './launchProcessSpawn'

export {
  DEFAULT_LAUNCH_STOP_GRACE_MS,
  DEFAULT_MAX_LAUNCH_OUTPUT_CHARS,
  LaunchBrokerError,
} from './launchBrokerTypes'
export type {
  LaunchBrokerErrorCode,
  LaunchBrokerOptions,
  LaunchExitResult,
  LaunchProcessOptions,
  LaunchProcessState,
} from './launchBrokerTypes'
export { LaunchProcess } from './launchProcessCore'
export { spawnLaunchProcess } from './launchProcessSpawn'
export { LaunchRequestError } from './launchRequestCore'
export type {
  LaunchErrorCode,
  LaunchProviderKind,
  LaunchProviderPolicy,
  LaunchRequestInput,
  LaunchValidationOptions,
  NormalizedLaunchRequest,
} from './launchRequestCore'

/** 启动代理 */
export class LaunchBroker {
  /** 请求校验选项 */
  private readonly validationOptions: LaunchValidationOptions
  /** 支持的提供方类型集合 */
  private readonly supportedKinds: ReadonlySet<LaunchProviderKind>
  /** 进程缺省选项 */
  private readonly processDefaults: Omit<LaunchProcessOptions, 'id'>

  constructor(options: LaunchBrokerOptions) {
    this.validationOptions = {
      providers: options.providers,
      defaultCwd: options.defaultCwd,
      defaultTimeoutMs: options.defaultTimeoutMs,
    }
    this.supportedKinds = new Set(options.supportedKinds ?? ['terminal', 'app'])
    this.processDefaults = {
      maxOutputChars: options.maxOutputChars,
      stopGraceMs: options.stopGraceMs,
      inheritEnv: options.inheritEnv,
      security: options.security,
    }
  }

  /** 校验原始请求并启动真实进程 */
  start(input: unknown, id?: string): LaunchProcess {
    const request = validateLaunchRequest(input, this.validationOptions)
    if (!this.supportedKinds.has(request.kind)) {
      throw new LaunchBrokerError('unsupported-provider', `不支持的提供方类型：${request.kind}`)
    }
    const processId = id === undefined ? `launch-${randomUUID()}` : id
    return spawnLaunchProcess(request, { id: processId, ...this.processDefaults })
  }
}
