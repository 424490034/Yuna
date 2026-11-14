import path from 'node:path';
import fs from 'node:fs/promises';
import {
  createDefaultSettings,
  mergeSettings,
  type ServerSettings,
  type SettingsPersistence,
} from '../core/settings';

/** 文件设置存储接口 */
export interface SettingsStore extends SettingsPersistence {
  /** 判断设置文件是否存在 */
  exists(): Promise<boolean>;
}

/** POSIX 文件权限 */
const FILE_MODE = 0o600;

/**
 * 原子写入临时文件并替换目标文件
 * @param filePath 目标文件
 * @param payload 文件内容
 */
const writeAtomically = async (
  filePath: string,
  payload: string,
): Promise<void> => {
  const dir = path.dirname(filePath);
  await fs.mkdir(dir, { recursive: true });
  const tempPath = path.join(
    dir,
    `.${path.basename(filePath)}.${process.pid}.${Date.now()}.tmp`,
  );

  try {
    await fs.writeFile(tempPath, payload, { encoding: 'utf8', mode: FILE_MODE });
    if (process.platform !== 'win32') {
      try {
        await fs.chmod(tempPath, FILE_MODE);
      } catch {
        /* 权限收紧尽力而为 */
      }
    }
    await fs.rename(tempPath, filePath);
  } catch (error) {
    await fs.rm(tempPath, { force: true }).catch(() => undefined);
    throw error;
  }
};

/**
 * 解析设置文件内容，损坏时回退默认值
 * @param raw 原始 JSON 文本
 * @returns 合法设置
 */
const parseSettings = (raw: string): ServerSettings => {
  try {
    const parsed: unknown = JSON.parse(raw);
    return mergeSettings(
      createDefaultSettings(),
      parsed as Partial<ServerSettings>,
    );
  } catch {
    return createDefaultSettings();
  }
};

/** 基于 JSON 文件的设置存储 */
export class FileSettingsStore implements SettingsStore {
  /** 设置文件绝对路径 */
  private readonly filePath: string;

  constructor(filePath: string) {
    this.filePath = path.resolve(filePath);
  }

  /**
   * 判断设置文件是否存在
   * @returns 是否存在
   */
  async exists(): Promise<boolean> {
    try {
      await fs.access(this.filePath);
      return true;
    } catch {
      return false;
    }
  }

  /**
   * 读取设置，文件不存在或损坏时返回默认值
   * @returns 设置
   */
  async read(): Promise<ServerSettings> {
    let raw: string;
    try {
      raw = await fs.readFile(this.filePath, 'utf8');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        return createDefaultSettings();
      }
      throw error;
    }
    return parseSettings(raw);
  }

  /**
   * 原子写入设置
   * @param settings 设置
   */
  async write(settings: ServerSettings): Promise<void> {
    const payload = `${JSON.stringify(
      { proxyUrl: settings.proxyUrl, trackers: settings.trackers },
      null,
      2,
    )}\n`;
    await writeAtomically(this.filePath, payload);
  }
}

/**
 * 创建设置存储
 * @param filePath 设置文件路径
 * @returns 设置存储
 */
export const createSettingsStore = (filePath: string): SettingsStore => {
  return new FileSettingsStore(filePath);
};
