import { randomBytes } from 'node:crypto';
import {
  chmodSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';

/** 操作员令牌来源 */
export type OperatorTokenSource = 'env' | 'file' | 'none';

/** 操作员令牌信息 */
export interface OperatorTokenInfo {
  /** 实际令牌，空字符串表示未启用鉴权 */
  token: string;
  /** 来源 */
  source: OperatorTokenSource;
  /** 持久化路径 */
  filePath: string;
}

/** 提供操作员令牌选项 */
export interface ProvisionOperatorTokenOptions {
  /** 数据目录 */
  dataDir: string;
  /** 环境变量集合 */
  env?: NodeJS.ProcessEnv;
  /** 是否本机回环绑定 */
  bindLoopback: boolean;
}

/** 令牌格式 */
const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43,128}$/;

/** 解析令牌文件 */
export const resolveOperatorTokenFile = (dataDir: string): string =>
  path.join(dataDir, 'operator-token');

/** 读取已有令牌 */
const readExistingToken = (filePath: string): string => {
  if (!existsSync(filePath)) {
    return '';
  }
  try {
    const stat = lstatSync(filePath);
    if (!stat.isFile() || stat.isSymbolicLink()) {
      return '';
    }
    const value = readFileSync(filePath, 'utf8').trim();
    return TOKEN_PATTERN.test(value) ? value : '';
  } catch {
    return '';
  }
};

/** 原子写入令牌 */
const writeToken = (filePath: string, token: string): void => {
  if (existsSync(filePath) && lstatSync(filePath).isSymbolicLink()) {
    throw new Error('操作员令牌文件禁止使用符号链接');
  }
  mkdirSync(path.dirname(filePath), { recursive: true, mode: 0o700 });
  const temporary = `${filePath}.${process.pid}.tmp`;
  try {
    writeFileSync(temporary, `${token}\n`, { mode: 0o600 });
    chmodSync(temporary, 0o600);
    renameSync(temporary, filePath);
    chmodSync(filePath, 0o600);
  } finally {
    rmSync(temporary, { force: true });
  }
};

/**
 * 准备操作员令牌
 * 环境变量优先；否则复用文件；本机回环且无令牌时保持免密
 * @param options 选项
 * @returns 令牌信息
 */
export const provisionOperatorToken = (
  options: ProvisionOperatorTokenOptions,
): OperatorTokenInfo => {
  const env = options.env ?? process.env;
  const envToken = (env.YUNA_AUTH_TOKEN || '').trim();
  const filePath = (
    env.YUNA_OPERATOR_TOKEN_FILE || resolveOperatorTokenFile(options.dataDir)
  ).trim();
  if (envToken) {
    return { token: envToken, source: 'env', filePath };
  }
  const existing = readExistingToken(filePath);
  if (existing) {
    return { token: existing, source: 'file', filePath };
  }
  if (options.bindLoopback && env.YUNA_REQUIRE_AUTH !== '1') {
    return { token: '', source: 'none', filePath };
  }
  const token = randomBytes(32).toString('base64url');
  writeToken(filePath, token);
  return { token, source: 'file', filePath };
};
