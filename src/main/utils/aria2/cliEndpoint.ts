import fs from 'node:fs';
import path from 'node:path';

/** CLI endpoint 子目录 */
export const DOWNLOAD_CLI_ENDPOINT_DIR = 'aria2';

/** CLI endpoint 文件名 */
export const DOWNLOAD_CLI_ENDPOINT_FILENAME = 'cli-endpoint.json';

/** endpoint 文件内容 */
export interface DownloadCliEndpointPayload {
  /** nodeServer 实际监听端口 */
  port: number;
  /** nodeServer 访问 token（未配置时为空字符串） */
  token: string;
  /** 写入进程 ID */
  pid: number;
  /** 写入时间（ISO 8601） */
  updatedAt: string;
}

/** 写入 endpoint 的选项 */
export interface WriteDownloadCliEndpointOptions {
  /** userData 根目录 */
  userDataDir: string;
  /** nodeServer 实际端口 */
  port: number;
  /** nodeServer token */
  token?: string;
  /** 进程 ID */
  pid?: number;
  /** 当前时间戳 */
  now?: number;
}

/**
 * 解析 CLI endpoint 文件路径
 * @param userDataDir userData 根目录
 * @returns endpoint 文件绝对路径
 */
export const resolveDownloadCliEndpointPath = (userDataDir: string): string =>
  path.join(
    userDataDir,
    DOWNLOAD_CLI_ENDPOINT_DIR,
    DOWNLOAD_CLI_ENDPOINT_FILENAME,
  );

/**
 * 写入 CLI endpoint 文件
 * 原子写入 + 0600 权限，避免 token 中途暴露；Windows 仅能继承父目录 ACL
 * @param options 写入选项
 * @returns 实际写入内容
 */
export const writeDownloadCliEndpointFile = (
  options: WriteDownloadCliEndpointOptions,
): DownloadCliEndpointPayload => {
  const target = resolveDownloadCliEndpointPath(options.userDataDir);
  fs.mkdirSync(path.dirname(target), { recursive: true, mode: 0o700 });

  const payload: DownloadCliEndpointPayload = {
    port: options.port,
    token: options.token ?? '',
    pid: options.pid ?? process.pid,
    updatedAt: new Date(options.now ?? Date.now()).toISOString(),
  };

  const temporary = `${target}.${payload.pid}.tmp`;
  try {
    fs.writeFileSync(temporary, `${JSON.stringify(payload, null, 2)}\n`, {
      mode: 0o600,
    });
    fs.chmodSync(temporary, 0o600);
    fs.renameSync(temporary, target);
    fs.chmodSync(target, 0o600);
  } finally {
    try {
      fs.rmSync(temporary, { force: true });
    } catch {
      // 临时文件清理失败不影响正式文件
    }
  }

  return payload;
};

/**
 * 清理 CLI endpoint 文件
 * @param userDataDir userData 根目录
 */
export const clearDownloadCliEndpointFile = (userDataDir: string): void => {
  try {
    fs.rmSync(resolveDownloadCliEndpointPath(userDataDir), { force: true });
  } catch {
    // 清理失败不影响退出流程
  }
};
