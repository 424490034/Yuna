import fs from 'node:fs';
import path from 'node:path';
import { promises as fsp } from 'node:fs';
import type { DesktopIntegrationIo } from './types';

/** 默认文件读写实现 */
const defaultIo: DesktopIntegrationIo = {
  exists: (target) => {
    try {
      return fs.existsSync(target);
    } catch {
      return false;
    }
  },
  readFile: (target) => fsp.readFile(target),
  writeFile: async (target, data) => {
    await fsp.mkdir(path.dirname(target), { recursive: true });
    await fsp.writeFile(target, data);
  },
  copyFile: async (source, target) => {
    await fsp.mkdir(path.dirname(target), { recursive: true });
    await fsp.copyFile(source, target);
  },
  mkdir: async (target) => {
    await fsp.mkdir(target, { recursive: true });
  },
  remove: (target) => fsp.rm(target, { force: true }),
  size: (target) => {
    try {
      const stat = fs.statSync(target);
      return stat.isFile() ? stat.size : null;
    } catch {
      return null;
    }
  },
};

/**
 * 合并文件读写适配器
 * @param overrides 覆盖实现
 * @returns 完整实现
 */
export const createDesktopIntegrationIo = (
  overrides?: Partial<DesktopIntegrationIo>,
): DesktopIntegrationIo => ({ ...defaultIo, ...overrides });
