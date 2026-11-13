import { execFile } from 'node:child_process';
import { aria2Logger } from '../../logger';
import type { EngineCapabilities } from './types';

/** fork 专属 sqlite3 持久化特性标识 */
export const FEATURE_SQLITE3_PERSISTENCE = 'SQLite3-Persistence';

/** 能力探测失败时的保守报告 */
export const UNSUPPORTED_ENGINE_CAPABILITIES: EngineCapabilities = {
  version: '',
  features: [],
  hasSqlitePersistence: false,
  hasForkPersistence: false,
  hasSaveSessionInterval: true,
};

/**
 * 解析 aria2c --version 输出
 * 仅识别版本、编译特性与持久化能力，不依赖外部进程
 * @param output 版本输出
 * @returns 能力报告
 */
export const parseEngineVersionOutput = (
  output: string,
): EngineCapabilities => {
  const versionMatch = output.match(/aria2 version\s+(\S+)/i);
  if (!versionMatch) {
    return { ...UNSUPPORTED_ENGINE_CAPABILITIES };
  }

  const featuresMatch = output.match(/Enabled Features:\s*(.+)/i);
  const features = featuresMatch
    ? featuresMatch[1]
        .split(',')
        .map((item) => item.trim())
        .filter(Boolean)
    : [];
  const hasSqlitePersistence = features.includes(
    FEATURE_SQLITE3_PERSISTENCE,
  );

  return {
    version: versionMatch[1],
    features,
    hasSqlitePersistence,
    hasForkPersistence: hasSqlitePersistence,
    hasSaveSessionInterval: true,
  };
};

/**
 * 执行版本查询
 * @param binaryPath 引擎二进制路径
 * @returns 版本输出
 */
const runVersionOutput = (binaryPath: string): Promise<string> =>
  new Promise((resolve, reject) => {
    execFile(
      binaryPath,
      ['--version'],
      { timeout: 5000, windowsHide: true, encoding: 'utf8' },
      (error, stdout) => {
        if (error) {
          reject(error);
          return;
        }
        resolve(stdout);
      },
    );
  });

/**
 * 启动前探测引擎能力
 * 探测失败时返回不支持 sqlite3 的保守能力，保证引擎仍可用文本会话启动
 * @param binaryPath 引擎二进制路径
 * @param runVersion 可注入的版本查询函数
 * @returns 能力报告
 */
export const probeEngineCapabilities = async (
  binaryPath: string,
  runVersion: (path: string) => Promise<string> = runVersionOutput,
): Promise<EngineCapabilities> => {
  try {
    const output = await runVersion(binaryPath);
    return parseEngineVersionOutput(output);
  } catch (error) {
    aria2Logger.warn(
      '[Yuna-Aria2] engine capability probe failed, fallback to text session:',
      (error as { message?: string }).message,
    );
    return { ...UNSUPPORTED_ENGINE_CAPABILITIES };
  }
};
