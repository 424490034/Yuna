import { DESKTOP_STATE_VERSION } from './constants';
import type { DesktopIntegrationIo } from './types';

/** 桌面集成安装状态 */
export interface DesktopIntegrationState {
  /** 状态版本 */
  version: number;
  /** 本项目写入的文件 */
  files: string[];
}

/** 空状态 */
const EMPTY_STATE: DesktopIntegrationState = {
  version: DESKTOP_STATE_VERSION,
  files: [],
};

/**
 * 读取安装状态
 * 缺失或损坏时返回空状态，避免误删其他文件
 * @param io 文件读写实现
 * @param statePath 状态文件路径
 * @returns 安装状态
 */
export const readDesktopIntegrationState = async (
  io: DesktopIntegrationIo,
  statePath: string,
): Promise<DesktopIntegrationState> => {
  if (!io.exists(statePath)) {
    return { ...EMPTY_STATE, files: [] };
  }
  try {
    const parsed: unknown = JSON.parse(
      (await io.readFile(statePath)).toString('utf8'),
    );
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return { ...EMPTY_STATE, files: [] };
    }
    const record = parsed as Record<string, unknown>;
    const files = Array.isArray(record.files)
      ? record.files.filter((item): item is string => typeof item === 'string')
      : [];
    return {
      version:
        typeof record.version === 'number'
          ? record.version
          : DESKTOP_STATE_VERSION,
      files,
    };
  } catch {
    return { ...EMPTY_STATE, files: [] };
  }
};

/**
 * 写入安装状态
 * @param io 文件读写实现
 * @param statePath 状态文件路径
 * @param files 已写入的文件
 */
export const writeDesktopIntegrationState = async (
  io: DesktopIntegrationIo,
  statePath: string,
  files: string[],
): Promise<void> => {
  const state: DesktopIntegrationState = {
    version: DESKTOP_STATE_VERSION,
    files: [...new Set(files)].sort(),
  };
  await io.writeFile(statePath, `${JSON.stringify(state, null, 2)}\n`);
};

/**
 * 判断文件是否由本项目记录
 * @param state 安装状态
 * @param target 文件路径
 * @returns 是否托管
 */
export const isManagedFile = (
  state: DesktopIntegrationState,
  target: string,
): boolean => state.files.includes(target);
