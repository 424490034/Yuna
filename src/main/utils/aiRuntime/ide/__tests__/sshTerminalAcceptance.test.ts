/**
 * @jest-environment node
 */
/**
 * SSH/终端验收（L12）
 *
 * 终端拉起真实 pty 命令并核对退出与残留；SSH 覆盖连接池配额、断链退避、
 * 配置写回与真实连接开关；未提供真实 SSH 目标时明确跳过。
 */
import { describe, expect, it } from '@jest/globals';
import { spawn } from 'node:child_process';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';

import { sshTargetKey, createSshPool } from '../ssh/sshPoolCore';
import { upsertSshConfigHost, removeSshConfigHost } from '../ssh/sshConfigWriterCore';
import {
  getTerminalSession,
  killTerminalSession,
  runOneShotCommand,
} from '../terminal/terminalSessionService';
import { isProcessAlive } from './helpers/processProbe';

/** 是否具备真实 SSH 目标（需显式配置，缺省跳过） */
const SSH_HOST = process.env.YUNA_SSH_HOST ?? '';

/** 真实 SSH 连接用例分组 */
const sshDescribe = SSH_HOST ? describe : describe.skip;

describe('L12 终端真实命令', () => {
  it('一次性命令在真实 pty 中执行并退出，退出后无残留进程', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'yuna-l12-term-'));
    try {
      const shell = process.env.ComSpec ?? process.env.SHELL ?? undefined;
      const result = await runOneShotCommand({
        command: 'echo YUNA_L12_TERMINAL_OK',
        cwd: root,
        ...(shell ? { shell } : {}),
        timeoutMs: 30_000,
        ownerWinId: null,
      });
      expect(result.timedOut).toBe(false);
      expect(result.exitCode).toBe(0);
      expect(result.output).toContain('YUNA_L12_TERMINAL_OK');
      const pid = getTerminalSession(result.id)?.pid;
      if (typeof pid === 'number' && pid > 0) {
        expect(isProcessAlive(pid)).toBe(false);
      }
      killTerminalSession(result.id);
    } finally {
      await fs.rm(root, { recursive: true, force: true });
    }
  }, 60_000);
});

describe('L12 SSH 连接池与配置', () => {
  it('同目标复用、并发上限、断链退避与重新申请', () => {
    const pool = createSshPool({ maxPerTarget: 2, reconnectBaseMs: 500, reconnectMaxMs: 4_000 });
    const target = { host: 'demo.internal', port: 2202, user: 'ops' };
    const key = sshTargetKey(target);
    expect(key).toBe('ops@demo.internal:2202');

    const first = pool.acquire(target, 1_000);
    const second = pool.acquire(target, 1_000);
    expect(first?.connectionId).not.toBe(second?.connectionId);
    expect(pool.acquire(target, 1_000)).toBeUndefined();

    pool.release(first?.connectionId, 2_000);
    const reused = pool.acquire(target, 3_000);
    expect(reused?.connectionId).toBe(first?.connectionId);

    pool.markBroken(first!.connectionId, 4_000);
    expect(pool.get(first!.connectionId)).toBeUndefined();
    expect(pool.nextRetryDelayForTarget(target)).toBe(500);
    expect(pool.stats(key)).toMatchObject({ busy: 1, broken: 0 });

    pool.markBroken(second!.connectionId, 5_000);
    expect(pool.nextRetryDelayForTarget(target)).toBe(1_000);
    expect(pool.acquire(target, 6_000)?.connectionId).toBeDefined();
  });

  it('SSH config 增改删保留未知指令与其它主机', () => {
    const original = [
      'Host alpha',
      '  HostName alpha.example.com',
      '  ProxyCommand nc %h %p',
      '',
      'Host beta',
      '  HostName beta.example.com',
      '',
    ].join('\n');
    const added = upsertSshConfigHost(original, 'beta', {
      hostName: 'beta2.example.com',
      port: 2222,
    });
    expect(added.text).toContain('Host alpha');
    expect(added.text).toContain('ProxyCommand nc %h %p');
    expect(added.text).toContain('HostName beta2.example.com');
    expect(added.text).toContain('Port 2222');
    const removed = removeSshConfigHost(added.text, 'alpha');
    expect(removed.text).not.toContain('Host alpha');
    expect(removed.text).toContain('Host beta');
  });

  sshDescribe('真实 SSH 连接', () => {
    it('远端执行 echo 并返回结果', async () => {
      const child = spawn('ssh', [
        '-o',
        'BatchMode=yes',
        '-o',
        'ConnectTimeout=8',
        SSH_HOST,
        'echo YUNA_L12_SSH_OK',
      ]);
      let output = '';
      child.stdout.on('data', (chunk) => {
        output += String(chunk);
      });
      const code = await new Promise<number | null>((resolve) => child.once('exit', resolve));
      expect(code).toBe(0);
      expect(output).toContain('YUNA_L12_SSH_OK');
    }, 60_000);
  });
});
