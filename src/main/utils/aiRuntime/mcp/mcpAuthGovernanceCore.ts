/**
 * MCP 授权治理内核
 *
 * 口径：
 * - 重新授权：先清空旧凭据，再断开并重连，由连接路径在 401 时拉起授权流程；
 * - 取消授权：清空凭据并断开，不保留可用 token；
 * - 依赖全部注入，便于替身测试，不直接触达存储与网络。
 */

/** 授权操作后的状态 */
export type McpAuthOperationStatus = 'connected' | 'disconnected' | 'pending-auth' | 'error';

/** 授权操作结果 */
export interface McpAuthOperationResult {
  /** 是否成功 */
  ok: boolean;
  /** 操作后的运行时状态 */
  status: McpAuthOperationStatus;
  /** 失败原因 */
  error?: string;
  /** 真实授权流程产出的授权地址（仅远程 OAuth 且已拉起授权时携带） */
  authorizationUrl?: string;
}

/** 重新授权依赖 */
export interface McpReauthorizeDeps {
  /** 清空已存储凭据 */
  clearCredentials: () => Promise<void>;
  /** 断开当前连接 */
  disconnect: () => Promise<void>;
  /** 重新连接（返回状态与错误） */
  connect: () => Promise<{ status: string; error?: string }>;
}

/** 取消授权依赖 */
export interface McpUnauthorizeDeps {
  /** 清空已存储凭据 */
  clearCredentials: () => Promise<void>;
  /** 断开当前连接 */
  disconnect: () => Promise<void>;
}

/** 错误归一为文案 */
function toMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

/**
 * 执行重新授权
 *
 * @param deps 注入依赖
 * @returns 操作结果（连接失败时保留错误文案）
 */
export async function runMcpReauthorize(
  deps: McpReauthorizeDeps,
): Promise<McpAuthOperationResult> {
  try {
    await deps.clearCredentials();
  } catch (err) {
    return { ok: false, status: 'error', error: `清空凭据失败：${toMessage(err)}` };
  }
  // info 断开失败不阻断重连：连接路径会覆盖旧连接状态
  try {
    await deps.disconnect();
  } catch {
    // info 静默继续
  }
  try {
    const info = await deps.connect();
    if (info.status === 'connected') {
      return { ok: true, status: 'connected' };
    }
    return {
      ok: false,
      status: 'error',
      error: info.error ?? `连接状态为 ${info.status}`,
    };
  } catch (err) {
    return { ok: false, status: 'error', error: toMessage(err) };
  }
}

/**
 * 执行取消授权
 *
 * @param deps 注入依赖
 * @returns 操作结果（断开失败时保留错误文案）
 */
export async function runMcpUnauthorize(
  deps: McpUnauthorizeDeps,
): Promise<McpAuthOperationResult> {
  try {
    await deps.clearCredentials();
  } catch (err) {
    return { ok: false, status: 'error', error: `清空凭据失败：${toMessage(err)}` };
  }
  try {
    await deps.disconnect();
  } catch (err) {
    return { ok: false, status: 'error', error: `断开连接失败：${toMessage(err)}` };
  }
  return { ok: true, status: 'disconnected' };
}
