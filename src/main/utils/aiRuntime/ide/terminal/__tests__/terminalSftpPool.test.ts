/**
 * SFTP 连接池接线单测（并发上限、归还名额、空闲回收）
 *
 * @jest-environment node
 */

jest.mock('ssh2-sftp-client', () => ({
  __esModule: true,
  default: jest.fn().mockImplementation(() => ({
    connect: jest.fn().mockResolvedValue(undefined),
    cwd: jest.fn().mockResolvedValue('/home/test'),
    end: jest.fn().mockResolvedValue(undefined),
    chmod: jest.fn().mockResolvedValue(undefined),
  })),
}));

jest.mock('electron', () => ({
  shell: { openPath: jest.fn().mockResolvedValue('') },
}));

jest.mock('ssh2/lib/protocol/constants', () => ({
  SUPPORTED_CIPHER: ['aes256-gcm@openssh.com'],
  SUPPORTED_COMPRESSION: ['none'],
  SUPPORTED_KEX: ['curve25519-sha256'],
  SUPPORTED_MAC: ['hmac-sha2-256'],
  SUPPORTED_SERVER_HOST_KEY: ['ssh-ed25519'],
}));

jest.mock('../terminalProfileSecrets', () => ({
  getTerminalProfilePassword: () => 'test-password',
}));

import {
  closeTerminalSftpConnection,
  openTerminalSftpConnection,
  sweepIdleSftpConnections,
} from '../terminalSftpService';
import type { TerminalSftpProfileSnapshot } from '../terminalSftpService';

/** 构造 SSH Profile 快照 */
function makeProfile(host: string): TerminalSftpProfileSnapshot {
  return {
    id: `profile-${host}`,
    kind: 'ssh',
    sshHost: host,
    sshPort: 22,
    sshUser: 'tester',
    sshAuthMode: 'password',
  };
}

describe('terminalSftpService 连接池', () => {
  it('同一目标超过并发上限时拒绝', async () => {
    const profile = makeProfile('pool-limit.test');
    const opened: string[] = [];
    for (let i = 0; i < 4; i += 1) {
      const result = await openTerminalSftpConnection(profile);
      expect(result.ok).toBe(true);
      if (result.ok) opened.push(result.connectionId);
    }
    const overflow = await openTerminalSftpConnection(profile);
    expect(overflow.ok).toBe(false);
    if (!overflow.ok) {
      expect(overflow.error).toContain('并发连接数已达上限');
    }
    for (const connectionId of opened) {
      await closeTerminalSftpConnection(connectionId);
    }
  });

  it('关闭连接后名额归还', async () => {
    const profile = makeProfile('pool-release.test');
    const first = await openTerminalSftpConnection(profile);
    expect(first.ok).toBe(true);
    if (first.ok) {
      await closeTerminalSftpConnection(first.connectionId);
    }
    const reopened = await openTerminalSftpConnection(profile);
    expect(reopened.ok).toBe(true);
    if (reopened.ok) {
      await closeTerminalSftpConnection(reopened.connectionId);
    }
  });

  it('空闲回收关闭超时连接', async () => {
    const profile = makeProfile('pool-idle.test');
    const opened = await openTerminalSftpConnection(profile);
    expect(opened.ok).toBe(true);
    const closed = await sweepIdleSftpConnections(Date.now() + 11 * 60 * 1000);
    expect(closed).toBeGreaterThanOrEqual(1);
    if (opened.ok) {
      // info 已回收的连接再次关闭是幂等的
      await closeTerminalSftpConnection(opened.connectionId);
    }
  });
});
