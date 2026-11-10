/**
 * @jest-environment node
 */
/**
 * 命令通道端到端接线测试：真实 shell 执行 prepareCommand 改写产物，
 * 证明 scheme:// 读（普通词操作数定位）与写（重定向目标落盘 / out:// 回复槽投递）
 * 在真实命令执行链上可用（与 run_command 接线同一消费顺序：prepare → 执行 → finalize）。
 */
import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';

import { createUrlShellFixture } from './helpers/urlShellFixture';

/** shell 引号族（Windows cmd / 其余 POSIX） */
const shellFamily = process.platform === 'win32' ? ('cmd' as const) : ('posix' as const);

/**
 * 用真实系统 shell 执行改写产物。
 * @param command 已改写的命令文本
 * @returns stdout 与是否成功
 */
function runRealShell(command: string): { stdout: string; ok: boolean } {
  if (process.platform === 'win32') {
    const result = spawnSync(process.env.ComSpec ?? 'cmd.exe', ['/d', '/s', '/c', command], {
      encoding: 'utf8',
      windowsHide: true,
    });
    return { stdout: result.stdout ?? '', ok: result.status === 0 };
  }
  const result = spawnSync('bash', ['-c', command], { encoding: 'utf8' });
  return { stdout: result.stdout ?? '', ok: result.status === 0 };
}

/** 按平台拼读文件命令（cmd type / POSIX cat） */
function readCommand(url: string): string {
  return shellFamily === 'cmd' ? `type ${url}` : `cat ${url}`;
}

// info Windows 下 cmd 对含中文的用户临时路径存在代码页限制，真实 shell 端到端用例仅在 POSIX 运行
(process.platform === 'win32' ? describe.skip : describe)('命令通道 URL 文件系统端到端（真实 shell）', () => {
  it('读：scheme:// 操作数定位为宿主路径后真实 shell 可读', async () => {
    const fixture = await createUrlShellFixture();
    try {
      const session = fixture.makeSession({ shellFamily, tier: 'exec' });
      const prepared = await session.prepareCommand(readCommand('local://hello.txt'));
      // info 改写发生且产物指向真实宿主路径（不再是 URL）
      expect(prepared.rewritten).toBe(true);
      expect(prepared.command).toContain(path.join(fixture.localRoot, 'hello.txt'));
      const run = runRealShell(prepared.command);
      expect(run.ok).toBe(true);
      expect(run.stdout).toContain('hello url shell');
      const finalized = await session.finalize(prepared);
      expect(finalized.replies).toEqual([]);
      await session.dispose();
    } finally {
      await fixture.dispose();
    }
  });

  it('写：重定向到 scheme:// 目标经真实 shell 落盘', async () => {
    const fixture = await createUrlShellFixture();
    try {
      const session = fixture.makeSession({ shellFamily, tier: 'exec' });
      const target = 'local://out.txt';
      const prepared = await session.prepareCommand(
        shellFamily === 'cmd' ? `echo channel-e2e> ${target}` : `echo channel-e2e > ${target}`,
      );
      expect(prepared.rewritten).toBe(true);
      const run = runRealShell(prepared.command);
      expect(run.ok).toBe(true);
      await session.finalize(prepared);
      const written = await fs.readFile(path.join(fixture.localRoot, 'out.txt'), 'utf8');
      expect(written).toContain('channel-e2e');
      await session.dispose();
    } finally {
      await fixture.dispose();
    }
  });

  it('写：out:// 回复槽经真实 shell 写入后 finalize 投递到回复通道', async () => {
    const fixture = await createUrlShellFixture();
    try {
      const session = fixture.makeSession({ shellFamily, tier: 'exec' });
      const prepared = await session.prepareCommand(
        shellFamily === 'cmd' ? 'echo mid-turn reply> out://' : 'echo mid-turn reply > out://',
      );
      expect(prepared.rewritten).toBe(true);
      expect(prepared.replySinks).toHaveLength(1);
      const run = runRealShell(prepared.command);
      expect(run.ok).toBe(true);
      const finalized = await session.finalize(prepared);
      expect(finalized.replies.join('\n')).toContain('mid-turn reply');
      await session.dispose();
    } finally {
      await fixture.dispose();
    }
  });
});
