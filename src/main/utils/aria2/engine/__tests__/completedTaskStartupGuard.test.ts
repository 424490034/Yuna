import { mkdtemp, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  CompletedTaskStartupGuard,
  parseSessionRunIntent,
} from '../completedTaskStartupGuard';
import type { StartupGuardRpc } from '../completedTaskStartupGuard';

/** 生成磁力链接 */
const magnet = (hash: string) => `magnet:?xt=urn:btih:${hash}&dn=test`;

/** 生成会话文本 */
const sessionText = (
  entries: Array<{ source: string; gid: string; paused?: boolean }>,
) =>
  `${entries
    .map((entry) =>
      [
        entry.source,
        ` gid=${entry.gid}`,
        ' dir=/downloads',
        entry.paused ? ' pause=true' : '',
      ]
        .filter(Boolean)
        .join('\n'),
    )
    .join('\n\n')}\n`;

/** 创建 RPC mock */
const createRpc = (statuses: Record<string, string>) =>
  ({
    tellStatus: jest.fn(async (gid: string) => statuses[gid] ?? null),
    forceRemove: jest.fn(async () => undefined),
    unpause: jest.fn(async () => undefined),
    changeGlobalOption: jest.fn(async () => undefined),
  }) as StartupGuardRpc & {
    tellStatus: jest.Mock;
    forceRemove: jest.Mock;
    unpause: jest.Mock;
    changeGlobalOption: jest.Mock;
  };

describe('parseSessionRunIntent', () => {
  it('保留暂停与运行意图', () => {
    const text = sessionText([
      { source: magnet('a'.repeat(40)), gid: '0123456789abcdef' },
      {
        source: magnet('b'.repeat(40)),
        gid: 'fedcba9876543210',
        paused: true,
      },
    ]);
    const intent = parseSessionRunIntent(text);
    expect(intent.get('0123456789abcdef')).toBe(true);
    expect(intent.get('fedcba9876543210')).toBe(false);
  });
});

describe('CompletedTaskStartupGuard', () => {
  it('没有已完成任务时跳过守卫', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'aria2-guard-'));
    const sessionPath = join(dir, 'download.session');
    await writeFile(
      sessionPath,
      sessionText([{ source: magnet('a'.repeat(40)), gid: '0123456789abcdef' }]),
      'utf8',
    );
    const guard = new CompletedTaskStartupGuard({
      completedGids: () => new Set<string>(),
      rpc: createRpc({}),
      removeResult: jest.fn(async () => undefined),
    });

    await expect(
      guard.prepare([
        `--save-session=${sessionPath}`,
        `--input-file=${sessionPath}`,
      ]),
    ).resolves.toBeNull();
  });

  it('回收已完成任务并解除暂停屏障', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'aria2-guard-'));
    const sessionPath = join(dir, 'download.session');
    const completedGid = '0123456789abcdef';
    await writeFile(
      sessionPath,
      sessionText([
        { source: magnet('a'.repeat(40)), gid: completedGid },
      ]),
      'utf8',
    );
    const rpc = createRpc({ [completedGid]: 'waiting' });
    const removeResult = jest.fn(async () => undefined);
    const guard = new CompletedTaskStartupGuard({
      completedGids: () => new Set([completedGid]),
      rpc,
      removeResult,
    });

    const prepared = await guard.prepare([
      `--save-session=${sessionPath}`,
      `--input-file=${sessionPath}`,
    ]);
    expect(prepared).not.toBeNull();
    expect(prepared?.args).toContain('--pause=true');
    expect(prepared?.args.some((arg) => arg.startsWith('--pause=') && arg !== '--pause=true')).toBe(false);
    const journalPath = `${sessionPath}.completed-recovery.json`;
    expect(existsSync(journalPath)).toBe(true);

    await prepared?.reconcile(() => false);
    expect(rpc.forceRemove).toHaveBeenCalledWith(completedGid);
    expect(removeResult).toHaveBeenCalledWith(completedGid);
    expect(rpc.changeGlobalOption).toHaveBeenCalledWith({ pause: 'false' });
    expect(existsSync(journalPath)).toBe(false);
  });

  it('保持暂停任务不被自动恢复', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'aria2-guard-'));
    const sessionPath = join(dir, 'download.session');
    const completedGid = '0123456789abcdef';
    const pausedGid = 'fedcba9876543210';
    const runningGid = '0011223344556677';
    await writeFile(
      sessionPath,
      sessionText([
        { source: magnet('a'.repeat(40)), gid: completedGid },
        { source: magnet('b'.repeat(40)), gid: pausedGid, paused: true },
        { source: magnet('c'.repeat(40)), gid: runningGid },
      ]),
      'utf8',
    );
    const rpc = createRpc({
      [completedGid]: 'complete',
      [pausedGid]: 'paused',
      [runningGid]: 'paused',
    });
    const guard = new CompletedTaskStartupGuard({
      completedGids: () => new Set([completedGid]),
      rpc,
      removeResult: jest.fn(async () => undefined),
      resumeOnStartup: () => true,
    });

    const prepared = await guard.prepare([
      `--save-session=${sessionPath}`,
      `--input-file=${sessionPath}`,
    ]);
    await prepared?.reconcile(() => false);

    expect(rpc.unpause).toHaveBeenCalledWith(runningGid);
    expect(rpc.unpause).not.toHaveBeenCalledWith(pausedGid);
    expect(rpc.unpause).not.toHaveBeenCalledWith(completedGid);
  });
});
