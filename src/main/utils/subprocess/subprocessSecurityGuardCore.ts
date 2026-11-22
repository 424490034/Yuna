// info 子进程安全守卫：启动前校验、环境过滤、消息校验与认证令牌校验

import {
  assertMessageBytes,
  assertNoShellMetacharacters,
  assertRequestIdValue,
  assertWorkingDirectory,
  filterProcessEnvironment,
} from './subprocessSecurityCore'
import {
  type ResolvedSecurityOptions,
  resolveSecurityOptions,
} from './subprocessSecurityOptionsCore'
import {
  SubprocessSecurityError,
  type SpawnValidationInput,
  type SubprocessSecurityOptions,
} from './subprocessSecurityTypes'

/** 子进程安全守卫 */
export class SubprocessSecurityGuard {
  /** 归一化配置 */
  private readonly options: ResolvedSecurityOptions

  constructor(options?: SubprocessSecurityOptions) {
    this.options = resolveSecurityOptions(options)
  }

  /** 是否启用安全校验 */
  get enabled(): boolean {
    return this.options.enabled
  }

  /** 是否要求认证握手 */
  get requiresAuth(): boolean {
    return this.options.requireAuth
  }

  /** 认证令牌 */
  get authToken(): string | undefined {
    return this.options.authToken
  }

  /** 是否启用进程树终止 */
  get terminateTree(): boolean {
    return this.options.terminateTree
  }

  /** 认证握手超时毫秒 */
  get handshakeTimeoutMs(): number {
    return this.options.handshakeTimeoutMs
  }

  /** 构建子进程环境（启用安全时过滤继承环境） */
  buildEnvironment(
    base?: Record<string, string | undefined>,
  ): Record<string, string | undefined> | undefined {
    if (!this.options.enabled) {
      return base
    }
    return this.filterEnvironment(base ?? process.env)
  }

  /** 按允许/拒绝列表过滤环境 */
  filterEnvironment(
    env: Record<string, string | undefined>,
  ): Record<string, string | undefined> {
    if (!this.options.enabled) {
      return { ...env }
    }
    return filterProcessEnvironment(env, this.options.envAllowlist, this.options.envDenylist)
  }

  /** 启动前校验命令、参数与工作目录 */
  assertSpawnInput(input: SpawnValidationInput): void {
    if (!this.options.enabled) {
      return
    }
    if (this.options.rejectShellMetacharacters) {
      assertNoShellMetacharacters(input.command, 'command')
      for (const arg of input.args ?? []) {
        assertNoShellMetacharacters(arg, 'args')
      }
      if (input.cwd !== undefined) {
        assertNoShellMetacharacters(input.cwd, 'cwd')
      }
    }
    if (input.cwd !== undefined) {
      this.assertWorkingDirectory(input.cwd)
    }
  }

  /** 校验工作目录存在且位于允许根目录内 */
  assertWorkingDirectory(cwd: string): void {
    if (!this.options.enabled) {
      return
    }
    assertWorkingDirectory({
      cwd,
      allowedRoots: this.options.allowedCwdRoots,
      requireExists: this.options.requireCwdExists,
    })
  }

  /** 校验请求 id 合法 */
  assertRequestId(id: string): void {
    if (!this.options.enabled) {
      return
    }
    assertRequestIdValue(id, this.options.maxRequestIdLength)
  }

  /** 校验消息可序列化且不超过字节上限 */
  encodeOutgoing(message: unknown): string {
    let line: string
    try {
      line = JSON.stringify(message)
    } catch {
      throw new SubprocessSecurityError('invalid-payload', 'message', '消息无法序列化')
    }
    if (this.options.enabled) {
      assertMessageBytes('message', line, this.options.maxMessageBytes)
    }
    return line
  }

  /** 校验单个请求消息的 id 与 Shell 元字符 */
  assertOutgoingRequest(id: string, method: string): void {
    if (!this.options.enabled) {
      return
    }
    this.assertRequestId(id)
    if (this.options.rejectShellMetacharacters) {
      assertNoShellMetacharacters(method, 'method')
    }
  }

  /** 校验入站响应行不超过字节上限 */
  assertIncomingLine(line: string): void {
    if (!this.options.enabled) {
      return
    }
    assertMessageBytes('response', line, this.options.maxMessageBytes)
  }

  /** 校验认证令牌 */
  assertAuthToken(token: string | undefined): void {
    if (!this.options.enabled || !this.options.requireAuth) {
      return
    }
    if (typeof token !== 'string' || token.length === 0) {
      throw new SubprocessSecurityError('auth-missing', 'token', '缺少认证令牌')
    }
    if (token !== this.options.authToken) {
      throw new SubprocessSecurityError('auth-invalid', 'token', '认证令牌不正确')
    }
  }
}
