/**
 * OpenClaw 设备配对管理
 * 直接读写 OpenClaw 的本地配对文件，绕过 CLI 和 Gateway
 */
import { dirname, join } from 'node:path';
import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { homedir } from 'node:os';

import { logger } from './logger';

import type {
  PendingDevice,
  PairedDevice,
  DevicePairingList,
  DeviceListResponse,
  DeviceApproveResponse,
} from '../../nodeServer/types/ai/openclawDeviceType';

/** 待审批请求 TTL（5分钟） */
const PENDING_TTL_MS = 5 * 60 * 1000;

/**
 * 获取 OpenClaw 配对目录路径
 */
function getDevicePairingDir(): string {
  return join(homedir(), '.openclaw', 'devices');
}

/**
 * 获取待审批设备文件路径
 */
function getPendingFilePath(): string {
  return join(getDevicePairingDir(), 'pending.json');
}

/**
 * 获取已配对设备文件路径
 */
function getPairedFilePath(): string {
  return join(getDevicePairingDir(), 'paired.json');
}

/**
 * 确保目录存在
 */
function ensureDirExists(dir: string): void {
  if (!existsSync(dir)) {
    mkdirSync(dir, { recursive: true });
  }
}

/**
 * 安全读取 JSON 文件
 */
function readJsonFile<T>(filePath: string): T | null {
  try {
    if (!existsSync(filePath)) {
      return null;
    }
    const content = readFileSync(filePath, 'utf-8');
    return JSON.parse(content) as T;
  } catch (error) {
    logger.error(`Failed to read JSON file ${filePath}:`, error);
    return null;
  }
}

/**
 * 安全写入 JSON 文件
 */
function writeJsonFile<T>(filePath: string, data: T): boolean {
  try {
    ensureDirExists(dirname(filePath));
    writeFileSync(filePath, JSON.stringify(data, null, 2), 'utf-8');
    return true;
  } catch (error) {
    logger.error(`Failed to write JSON file ${filePath}:`, error);
    return false;
  }
}

/**
 * 清理过期的待审批请求
 */
function pruneExpiredPending(
  pendingById: Record<string, PendingDevice>,
  nowMs: number,
): void {
  for (const [id, req] of Object.entries(pendingById)) {
    if (typeof req.ts === 'number' && nowMs - req.ts > PENDING_TTL_MS) {
      delete pendingById[id];
    }
  }
}

/**
 * 查询设备配对列表
 * 直接读取本地文件，不需要连接 Gateway
 */
export async function listDevicePairing(): Promise<DeviceListResponse> {
  try {
    const pendingPath = getPendingFilePath();
    const pairedPath = getPairedFilePath();

    const pendingById =
      readJsonFile<Record<string, PendingDevice>>(pendingPath) ?? {};
    const pairedByDeviceId =
      readJsonFile<Record<string, PairedDevice>>(pairedPath) ?? {};

    // 清理过期请求
    pruneExpiredPending(pendingById, Date.now());

    const pending = Object.values(pendingById).sort(
      (a, b) => (b.ts ?? 0) - (a.ts ?? 0),
    );
    const paired = Object.values(pairedByDeviceId).sort(
      (a, b) => (b.approvedAtMs ?? 0) - (a.approvedAtMs ?? 0),
    );

    const result: DevicePairingList = { pending, paired };

    return {
      success: true,
      data: result,
    };
  } catch (error) {
    logger.error('Failed to list device pairing:', error);
    return {
      success: false,
      error: String(error),
    };
  }
}

/**
 * 批准设备配对请求
 * 直接写入本地文件，不需要连接 Gateway
 */
export async function approveDevicePairing(
  requestId: string,
): Promise<DeviceApproveResponse> {
  try {
    if (!requestId || typeof requestId !== 'string' || !requestId.trim()) {
      return {
        success: false,
        error: '请求ID不能为空',
      };
    }

    const trimmedRequestId = requestId.trim();
    const pendingPath = getPendingFilePath();
    const pairedPath = getPairedFilePath();

    const pendingById =
      readJsonFile<Record<string, PendingDevice>>(pendingPath) ?? {};
    const pairedByDeviceId =
      readJsonFile<Record<string, PairedDevice>>(pairedPath) ?? {};

    const pending = pendingById[trimmedRequestId];
    if (!pending) {
      return {
        success: false,
        error: '找不到待审批请求',
      };
    }

    const now = Date.now();
    const existing = pairedByDeviceId[pending.deviceId];

    // 构建已配对设备信息
    const device: PairedDevice = {
      deviceId: pending.deviceId,
      displayName: pending.displayName,
      roles: pending.roles ?? (pending.role ? [pending.role] : []),
      scopes: pending.scopes ?? [],
      remoteIp: pending.remoteIp,
      createdAtMs: existing?.createdAtMs ?? now,
      approvedAtMs: now,
    };

    // 从待审批列表移除
    delete pendingById[trimmedRequestId];

    // 添加到已配对列表
    pairedByDeviceId[device.deviceId] = device;

    // 写入文件
    const pendingWritten = writeJsonFile(pendingPath, pendingById);
    const pairedWritten = writeJsonFile(pairedPath, pairedByDeviceId);

    if (!pendingWritten || !pairedWritten) {
      return {
        success: false,
        error: '写入配对文件失败',
      };
    }

    logger.info(
      `Device approved: ${device.deviceId} (request: ${trimmedRequestId})`,
    );

    return {
      success: true,
      requestId: trimmedRequestId,
      device,
    };
  } catch (error) {
    logger.error('Failed to approve device pairing:', error);
    return {
      success: false,
      error: String(error),
    };
  }
}

/**
 * 拒绝设备配对请求
 */
export async function rejectDevicePairing(
  requestId: string,
): Promise<{ success: boolean; error?: string }> {
  try {
    if (!requestId || typeof requestId !== 'string' || !requestId.trim()) {
      return {
        success: false,
        error: '请求ID不能为空',
      };
    }

    const trimmedRequestId = requestId.trim();
    const pendingPath = getPendingFilePath();

    const pendingById =
      readJsonFile<Record<string, PendingDevice>>(pendingPath) ?? {};

    if (!pendingById[trimmedRequestId]) {
      return {
        success: false,
        error: '找不到待审批请求',
      };
    }

    delete pendingById[trimmedRequestId];

    const written = writeJsonFile(pendingPath, pendingById);
    if (!written) {
      return {
        success: false,
        error: '写入配对文件失败',
      };
    }

    logger.info(`Device request rejected: ${trimmedRequestId}`);

    return { success: true };
  } catch (error) {
    logger.error('Failed to reject device pairing:', error);
    return {
      success: false,
      error: String(error),
    };
  }
}
