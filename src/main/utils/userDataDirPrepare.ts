/**
 * @file 打包形态默认 userData 目录准备
 * info 仅在应用启动早期调用：尝试创建安装目录同级的 yuna_database 并做写入探测；
 * info 任一环节失败返回 false，由引导层保持 Electron 默认 userData（%APPDATA%\Yuna）。
 */
import fs from 'node:fs';
import path from 'node:path';
import type { UserDataDirDecision } from './userDataPath';

/** 写入探测文件名前缀 */
const WRITE_PROBE_PREFIX = '.yuna-write-probe-';

/** 新 userData 下的应用临时目录名 */
export const USER_DATA_TEMP_DIR_NAME = 'temp';

/** 目录准备所需的文件系统能力 */
export interface UserDataDirPrepareFs {
  /** 递归创建目录 */
  mkdirSync: (dir: string, options: { recursive: true }) => unknown;
  /** 读取路径属性 */
  statSync: (target: string) => { isDirectory: () => boolean };
  /** 写入探测文件 */
  writeFileSync: (target: string, content: string) => void;
  /** 删除探测文件 */
  unlinkSync: (target: string) => void;
}

/** 默认文件系统实现 */
export const defaultUserDataDirPrepareFs: UserDataDirPrepareFs = {
  mkdirSync: (dir, options) => fs.mkdirSync(dir, options),
  statSync: (target) => fs.statSync(target),
  writeFileSync: (target, content) => fs.writeFileSync(target, content),
  unlinkSync: (target) => fs.unlinkSync(target),
};

/**
 * 准备打包形态默认数据目录
 * @param dir 待准备的目录
 * @param io 文件系统能力（测试可注入）
 * @returns 目录存在且可写时为 true；任何失败返回 false
 */
export const prepareUserDataDir = (
  dir: string,
  io: UserDataDirPrepareFs = defaultUserDataDirPrepareFs,
): boolean => {
  try {
    io.mkdirSync(dir, { recursive: true });
    if (!io.statSync(dir).isDirectory()) {
      return false;
    }
    const probe = path.join(
      dir,
      `${WRITE_PROBE_PREFIX}${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    );
    io.writeFileSync(probe, '');
    try {
      io.unlinkSync(probe);
    } catch {
      // info 探测文件清理失败不影响目录可用性判断
    }
    return true;
  } catch {
    return false;
  }
};

/**
 * 计算最终生效的 userData 目录
 * info 仅打包默认目录需要落地探测；探测失败返回 null，引导层据此保持 Electron 默认 userData
 * @param decision 目录决策
 * @param io 文件系统能力（测试可注入）
 * @returns 最终生效目录；null 表示保持 Electron 默认
 */
export const resolveEffectiveUserDataDir = (
  decision: UserDataDirDecision,
  io: UserDataDirPrepareFs = defaultUserDataDirPrepareFs,
): string | null => {
  if (decision.source !== 'packaged-default') {
    return decision.dir;
  }
  if (!decision.dir) {
    return null;
  }
  return prepareUserDataDir(decision.dir, io) ? decision.dir : null;
};

/**
 * 计算 userData 下的应用临时目录
 * @param userDataDir userData 根目录
 * @returns userData 下的 temp 子目录
 */
export const resolveUserDataTempDir = (userDataDir: string): string =>
  path.join(userDataDir, USER_DATA_TEMP_DIR_NAME);
