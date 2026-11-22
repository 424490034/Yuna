// info macOS 隔离与信任检测
// info 只检测并给出用户操作提示，不静默清除隔离属性，也不伪造信任成功

import { spawnSync } from 'node:child_process';
import type { FfmpegTrustStatus } from './ffmpegVerificationTypes';

/** 命令执行结果 */
interface CommandResult {
  /** 命令是否可用 */
  available: boolean;
  /** 退出码 */
  code: number | null;
  /** 标准输出 */
  stdout: string;
  /** 标准错误 */
  stderr: string;
}

/** 执行本地命令 */
const runCommand = (command: string, args: string[]): CommandResult => {
  const result = spawnSync(command, args, {
    encoding: 'utf8',
    timeout: 5000,
    windowsHide: true,
  });
  if (result.error) {
    return {
      available: false,
      code: null,
      stdout: '',
      stderr: result.error.message,
    };
  }
  return {
    available: true,
    code: result.status,
    stdout: result.stdout ?? '',
    stderr: result.stderr ?? '',
  };
};

/**
 * 检测 macOS 隔离与代码签名状态
 * @param binaryPath 二进制路径
 * @param platform 平台
 * @returns 信任状态
 */
export const inspectFfmpegTrust = (
  binaryPath: string,
  platform: NodeJS.Platform,
): FfmpegTrustStatus => {
  if (platform !== 'darwin') {
    return {
      supported: false,
      quarantine: 'none',
      codeSignature: 'unknown',
      gatekeeper: 'unknown',
      requiresUserAction: false,
      message: null,
    };
  }
  const quarantineProbe = runCommand('xattr', [
    '-p',
    'com.apple.quarantine',
    binaryPath,
  ]);
  let quarantine: FfmpegTrustStatus['quarantine'] = 'unknown';
  if (quarantineProbe.available) {
    quarantine =
      quarantineProbe.code === 0 && quarantineProbe.stdout.trim()
        ? 'quarantined'
        : 'none';
  }
  const signatureProbe = runCommand('codesign', [
    '--verify',
    '--strict',
    binaryPath,
  ]);
  let codeSignature: FfmpegTrustStatus['codeSignature'] = 'unknown';
  if (signatureProbe.available) {
    codeSignature =
      signatureProbe.code === 0
        ? 'valid'
        : /not signed/i.test(signatureProbe.stderr)
          ? 'unsigned'
          : 'invalid';
  }
  const gatekeeperProbe = runCommand('spctl', [
    '--assess',
    '--type',
    'execute',
    binaryPath,
  ]);
  const gatekeeper: FfmpegTrustStatus['gatekeeper'] = gatekeeperProbe.available
    ? gatekeeperProbe.code === 0
      ? 'accepted'
      : 'rejected'
    : 'unknown';
  const requiresUserAction =
    quarantine === 'quarantined' ||
    gatekeeper === 'rejected' ||
    codeSignature === 'invalid';
  let message: string | null = null;
  if (quarantine === 'quarantined') {
    message =
      '检测到 macOS 隔离属性，请在“系统设置 → 隐私与安全性”中确认允许，或手动执行 xattr -d com.apple.quarantine 后重试';
  } else if (gatekeeper === 'rejected' || codeSignature === 'invalid') {
    message =
      'macOS 信任评估未通过，请确认安装包来源并在系统设置中手动允许运行';
  }
  return {
    supported: true,
    quarantine,
    codeSignature,
    gatekeeper,
    requiresUserAction,
    message,
  };
};
