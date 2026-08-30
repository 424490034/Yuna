import { app, utilityProcess } from 'electron';
import { existsSync } from 'fs';
import { readFile } from 'fs/promises';
import { join } from 'path';
import { prependPathEntry } from './env-path';
import { logger } from './logger';
import { getOpenClawConfigDir, getOpenClawDir, getOpenClawEntryPath } from './paths';
import { getSetting } from './store';
import { getUvMirrorEnv } from './uv-env';

/** Control UI 浏览器配对客户端 ID */
export const CONTROL_UI_BROWSER_CLIENT_ID = 'openclaw-control-ui';

export type PendingDevicePairingRequest = {
  /** 请求 ID */
  requestId?: string;
  /** 客户端 ID */
  clientId?: string;
  /** 客户端模式 */
  clientMode?: string;
  /** 单角色 */
  role?: string;
  /** 多角色 */
  roles?: string[];
  /** 权限范围 */
  scopes?: string[];
  /** 平台信息 */
  platform?: string;
};

export type DevicePairingList = {
  /** 待审批请求 */
  pending?: PendingDevicePairingRequest[];
  /** 已配对设备 */
  paired?: unknown[];
};

export type GatewayPairingRpcClient = {
  /** Gateway 是否已连接 */
  isConnected: () => boolean;
  /** Gateway 状态 */
  getStatus?: () => { port?: number };
  /** Gateway RPC 调用 */
  rpc: <T>(method: string, params?: unknown, timeoutMs?: number) => Promise<T>;
};

const DEFAULT_POLL_INTERVAL_MS = 800;
const LIST_RPC_TIMEOUT_MS = 10_000;
const APPROVE_RPC_TIMEOUT_MS = 15_000;
const CLI_APPROVE_TIMEOUT_MS = 20_000;

let activeWatcher: { cancel: () => void } | null = null;

/** 判断是否为 Control UI 浏览器配对请求 */
export function isControlUiBrowserPairingRequest(
  request: PendingDevicePairingRequest,
): boolean {
  const clientId = typeof request.clientId === 'string' ? request.clientId.trim() : '';
  return clientId === CONTROL_UI_BROWSER_CLIENT_ID;
}

/** 解析设备配对列表 */
function parseDevicePairingList(value: unknown): DevicePairingList {
  const record = typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};
  return {
    pending: Array.isArray(record.pending)
      ? (record.pending as PendingDevicePairingRequest[])
      : [],
    paired: Array.isArray(record.paired) ? record.paired : [],
  };
}

/** 读取本地待配对请求文件 */
export async function readLocalPendingPairingRequests(): Promise<PendingDevicePairingRequest[]> {
  const pendingPath = join(getOpenClawConfigDir(), 'devices', 'pending.json');
  try {
    const raw = await readFile(pendingPath, 'utf8');
    const parsed = JSON.parse(raw) as Record<string, PendingDevicePairingRequest>;
    if (!parsed || typeof parsed !== 'object') return [];
    return Object.values(parsed).filter((entry) => entry && typeof entry === 'object');
  } catch {
    return [];
  }
}

/** 合并 Gateway RPC 和本地文件中的待配对请求 */
async function listPendingPairingRequests(
  gateway: GatewayPairingRpcClient,
): Promise<PendingDevicePairingRequest[]> {
  const merged = new Map<string, PendingDevicePairingRequest>();

  for (const request of await readLocalPendingPairingRequests()) {
    const requestId = typeof request.requestId === 'string' ? request.requestId.trim() : '';
    if (requestId) merged.set(requestId, request);
  }

  if (gateway.isConnected()) {
    try {
      const list = parseDevicePairingList(
        await gateway.rpc<unknown>('device.pair.list', {}, LIST_RPC_TIMEOUT_MS),
      );
      for (const request of list.pending ?? []) {
        const requestId = typeof request.requestId === 'string' ? request.requestId.trim() : '';
        if (requestId) merged.set(requestId, request);
      }
    } catch (error) {
      logger.debug(`[control-ui] device.pair.list RPC failed, using local pending file: ${String(error)}`);
    }
  }

  return [...merged.values()];
}

/** 获取打包内置二进制目录 */
function getBundledBinPath(): string {
  const target = `${process.platform}-${process.arch}`;
  return app.isPackaged
    ? join(process.resourcesPath, 'bin')
    : join(process.cwd(), 'resources', 'bin', target);
}

/** 通过 OpenClaw CLI 审批设备配对请求 */
async function approveViaOpenClawCli(requestId: string): Promise<boolean> {
  const entryScript = getOpenClawEntryPath();
  const openclawDir = getOpenClawDir();
  if (!existsSync(entryScript)) {
    logger.warn('[control-ui] Cannot run devices approve: OpenClaw entry missing');
    return false;
  }

  const token = (await getSetting('gatewayToken')) || '';
  if (!token) {
    logger.warn('[control-ui] Cannot run devices approve: gateway token missing');
    return false;
  }
  const args = ['devices', 'approve', requestId, '--token', token, '--timeout', String(CLI_APPROVE_TIMEOUT_MS)];
  const binPath = getBundledBinPath();
  const baseEnv = existsSync(binPath)
    ? prependPathEntry(process.env as Record<string, string | undefined>, binPath).env
    : process.env;
  const uvEnv = await getUvMirrorEnv();

  return await new Promise<boolean>((resolve) => {
    const child = utilityProcess.fork(entryScript, args, {
      cwd: openclawDir,
      stdio: 'pipe',
      env: {
        ...baseEnv,
        ...uvEnv,
        OPENCLAW_NO_RESPAWN: '1',
        OPENCLAW_EMBEDDED_IN: 'YunaPlatform',
      } as NodeJS.ProcessEnv,
    });

    let settled = false;
    const finish = (ok: boolean) => {
      if (settled) return;
      settled = true;
      resolve(ok);
    };

    const timeout = setTimeout(() => {
      logger.warn(`[control-ui] devices approve timed out for ${requestId}`);
      try {
        child.kill();
      } catch {
        // ignore
      }
      finish(false);
    }, CLI_APPROVE_TIMEOUT_MS + 5_000);

    child.on('error', (error) => {
      clearTimeout(timeout);
      logger.warn(`[control-ui] devices approve spawn failed: ${String(error)}`);
      finish(false);
    });

    child.on('exit', (code: number) => {
      clearTimeout(timeout);
      finish(code === 0);
    });
  });
}

/** 审批单个设备配对请求 */
async function approvePairingRequest(
  gateway: GatewayPairingRpcClient,
  requestId: string,
): Promise<boolean> {
  if (gateway.isConnected()) {
    try {
      await gateway.rpc('device.pair.approve', { requestId }, APPROVE_RPC_TIMEOUT_MS);
      return true;
    } catch (error) {
      logger.debug(
        `[control-ui] device.pair.approve RPC failed for ${requestId}, trying CLI fallback: ${String(error)}`,
      );
    }
  }

  return approveViaOpenClawCli(requestId);
}

/** 可取消 sleep */
function sleep(ms: number, signal: { cancelled: boolean }): Promise<void> {
  return new Promise((resolve) => {
    if (signal.cancelled) {
      resolve();
      return;
    }

    const timer = setTimeout(() => {
      clearTimeout(timer);
      resolve();
    }, ms);
  });
}

/** 审批当前待处理的 Control UI 浏览器配对请求 */
export async function approvePendingControlUiPairingRequests(
  gateway: GatewayPairingRpcClient,
  options?: { approvedRequestIds?: Set<string> },
): Promise<string[]> {
  const approvedRequestIds = options?.approvedRequestIds ?? new Set<string>();
  const pending = await listPendingPairingRequests(gateway);
  const approved: string[] = [];

  for (const request of pending) {
    if (!isControlUiBrowserPairingRequest(request)) continue;

    const requestId = typeof request.requestId === 'string' ? request.requestId.trim() : '';
    if (!requestId || approvedRequestIds.has(requestId)) continue;

    try {
      const ok = await approvePairingRequest(gateway, requestId);
      if (!ok) continue;
      approvedRequestIds.add(requestId);
      approved.push(requestId);
      logger.info(
        `[control-ui] Auto-approved browser device pairing (requestId=${requestId}, mode=${request.clientMode ?? 'unknown'})`,
      );
    } catch (error) {
      logger.warn(
        `[control-ui] Failed to auto-approve pairing request ${requestId}: ${String(error)}`,
      );
    }
  }

  return approved;
}

/** 轮询审批 Control UI 浏览器配对请求 */
async function watchControlUiPairingApprovals(
  gateway: GatewayPairingRpcClient,
  signal: { cancelled: boolean },
  timeoutMs: number | null,
  pollIntervalMs: number,
): Promise<void> {
  const approvedRequestIds = new Set<string>();
  const deadline = timeoutMs == null ? null : Date.now() + timeoutMs;

  while (!signal.cancelled && (deadline == null || Date.now() < deadline)) {
    try {
      await approvePendingControlUiPairingRequests(gateway, { approvedRequestIds });
    } catch (error) {
      logger.debug(`[control-ui] Pairing poll error: ${String(error)}`);
    }

    await sleep(pollIntervalMs, signal);
  }
}

/** 启动 Control UI 浏览器配对自动审批监听 */
// info 对齐 ClawX：timeout 传 null 表示轮询直到 cancel 被调用（连接期间持续监听）
export function scheduleControlUiDeviceAutoApproval(
  gateway: GatewayPairingRpcClient,
  options?: {
    /** 不传或传 null 表示轮询直到 cancelControlUiDeviceAutoApproval() 被调用 */
    timeoutMs?: number | null;
    /** 轮询间隔 */
    pollIntervalMs?: number;
  },
): void {
  activeWatcher?.cancel();

  const signal = { cancelled: false };
  const cancel = () => {
    signal.cancelled = true;
  };
  activeWatcher = { cancel };

  const timeoutMs = options?.timeoutMs === undefined
    ? null
    : options.timeoutMs;
  const pollIntervalMs = options?.pollIntervalMs ?? DEFAULT_POLL_INTERVAL_MS;

  void watchControlUiPairingApprovals(gateway, signal, timeoutMs, pollIntervalMs)
    .catch((error) => {
      logger.warn(`[control-ui] Auto-approval watcher failed: ${String(error)}`);
    })
    .finally(() => {
      if (activeWatcher?.cancel === cancel) {
        activeWatcher = null;
      }
    });
}

/** 取消 Control UI 浏览器配对自动审批监听 */
export function cancelControlUiDeviceAutoApproval(): void {
  activeWatcher?.cancel();
  activeWatcher = null;
}
