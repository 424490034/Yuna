import { open } from 'node:fs/promises';
import { join } from 'node:path';
import { getGatewayManager } from '../instance';
import { logger } from '../../../../openclaw/utils/logger';
import { getOpenClawConfigDir } from '../../../../openclaw/utils/paths';

/** 默认读取尾部行数 */
const DEFAULT_TAIL_LINES = 200;

/**
 * 读取文件尾部 N 行
 * 使用反向块读取，避免大文件内存占用
 */
async function readTail(filePath: string, tailLines = DEFAULT_TAIL_LINES): Promise<string> {
  const safeTailLines = Math.max(1, Math.floor(tailLines));
  try {
    const file = await open(filePath, 'r');
    try {
      const fileStat = await file.stat();
      if (fileStat.size === 0) return '';

      const chunkSize = 64 * 1024;
      let position = fileStat.size;
      let content = '';
      let lineCount = 0;

      while (position > 0 && lineCount <= safeTailLines) {
        const bytesToRead = Math.min(chunkSize, position);
        position -= bytesToRead;
        const buffer = Buffer.allocUnsafe(bytesToRead);
        await file.read(buffer, 0, bytesToRead, position);
        content = `${buffer.toString('utf-8')}${content}`;
        lineCount = content.split('\n').length - 1;
      }

      const lines = content.split('\n');
      return lines.length <= safeTailLines ? content : lines.slice(-safeTailLines).join('\n');
    } finally {
      await file.close();
    }
  } catch {
    return '';
  }
}

/**
 * 获取 Gateway 诊断快照
 * 包含网关状态、健康度、能力快照及关键日志尾部
 */
export default async function () {
  const manager = getGatewayManager();
  const status = manager.getStatus();
  const diagnostics = manager.getDiagnostics();
  const capability = manager.getCapabilitySnapshot();

  const openClawDir = getOpenClawConfigDir();
  const [appLogTail, gatewayLogTail, gatewayErrLogTail] = await Promise.all([
    logger.readLogFile(DEFAULT_TAIL_LINES),
    readTail(join(openClawDir, 'logs', 'gateway.log')),
    readTail(join(openClawDir, 'logs', 'gateway.err.log')),
  ]);

  return {
    capturedAt: Date.now(),
    platform: process.platform,
    gateway: {
      ...status,
      ...diagnostics,
      ...capability.summary,
      capabilities: capability,
    },
    logTails: {
      app: appLogTail,
      gateway: gatewayLogTail,
      gatewayErr: gatewayErrLogTail,
    },
  };
}
