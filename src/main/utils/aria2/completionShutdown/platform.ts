import { execFile, execFileSync } from 'node:child_process';

/** 系统关机命令 */
export interface ShutdownCommand {
  /** 可执行文件 */
  command: string;
  /** 参数列表 */
  args: string[];
}

/** 平台关机能力 */
export interface PlatformShutdownSupport {
  /** 是否受支持 */
  supported: boolean;
  /** 不支持原因 */
  reason: string;
}

/** 系统关机错误 */
export class PlatformShutdownError extends Error {
  constructor(
    message: string,
    /** 错误分类 */
    public readonly code: 'unavailable' | 'failed',
  ) {
    super(message);
    this.name = 'PlatformShutdownError';
  }
}

/**
 * 检测可执行文件是否存在
 * 不执行目标命令，仅做能力判断
 * @param command 可执行文件名
 * @returns 是否存在
 */
export const defaultCommandExists = (command: string): boolean => {
  try {
    const probe = process.platform === 'win32' ? 'where' : 'which';
    execFileSync(probe, [command], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
};

/**
 * 解析平台关机命令
 * @param platform 平台标识
 * @param commandExists 可执行文件探测方法
 * @returns 关机命令，不支持时返回 null
 */
export const resolveShutdownCommand = (
  platform: NodeJS.Platform = process.platform,
  commandExists: (command: string) => boolean = defaultCommandExists,
): ShutdownCommand | null => {
  if (platform === 'win32') {
    return commandExists('shutdown.exe')
      ? { command: 'shutdown.exe', args: ['/s', '/t', '0'] }
      : null;
  }
  if (platform === 'darwin') {
    return commandExists('osascript')
      ? {
          command: 'osascript',
          args: ['-e', 'tell application "System Events" to shut down'],
        }
      : null;
  }
  if (platform === 'linux') {
    if (commandExists('systemctl')) {
      return { command: 'systemctl', args: ['poweroff'] };
    }
    if (commandExists('shutdown')) {
      return { command: 'shutdown', args: ['-h', 'now'] };
    }
  }
  return null;
};

/**
 * 判断平台是否支持系统关机
 * @param platform 平台标识
 * @param commandExists 可执行文件探测方法
 * @returns 能力标记
 */
export const detectShutdownSupport = (
  platform: NodeJS.Platform = process.platform,
  commandExists: (command: string) => boolean = defaultCommandExists,
): PlatformShutdownSupport => {
  const command = resolveShutdownCommand(platform, commandExists);
  if (command) {
    return { supported: true, reason: '' };
  }
  return {
    supported: false,
    reason: `当前平台（${platform}）未找到可用的系统关机命令`,
  };
};

/**
 * 执行系统关机命令
 * 依赖系统自身权限策略，不进行提权或绕过
 * @param command 关机命令
 * @returns 执行结果
 */
export const runShutdownCommand = (
  command: ShutdownCommand,
): Promise<void> =>
  new Promise((resolve, reject) => {
    execFile(command.command, command.args, (error, _stdout, stderr) => {
      if (!error) {
        resolve();
        return;
      }
      const detail = stderr?.trim() || error.message;
      reject(new PlatformShutdownError(detail || '系统关机命令执行失败', 'failed'));
    });
  });

/**
 * 创建系统关机执行器
 * @param platform 平台标识
 * @param commandExists 可执行文件探测方法
 * @returns 关机执行函数
 */
export const createSystemShutdown = (
  platform: NodeJS.Platform = process.platform,
  commandExists: (command: string) => boolean = defaultCommandExists,
) => {
  return async (): Promise<void> => {
    const command = resolveShutdownCommand(platform, commandExists);
    if (!command) {
      throw new PlatformShutdownError('当前平台不支持系统关机', 'unavailable');
    }
    await runShutdownCommand(command);
  };
};
