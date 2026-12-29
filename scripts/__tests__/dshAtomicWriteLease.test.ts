import { mkdtemp, readFile, rm, stat, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { FileLockError, withFileLock } from '@deepseek-ai/dsh-atomic-write';

describe('dsh atomic-write lease lock', () => {
  let root: string;

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'dsh-atomic-write-lease-'));
  });

  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  it('reclaims an ancient zero-byte lock and releases its replacement', async () => {
    const target = join(root, 'zero');
    await writeFile(`${target}.lock`, '');
    const past = new Date(Date.now() - 60_000);
    await utimes(`${target}.lock`, past, past);

    await expect(withFileLock(target, async () => 42, { waitMs: 500 })).resolves.toBe(42);
    await expect(stat(`${target}.lock`)).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('reclaims a legacy lock whose recorded PID is gone', async () => {
    const target = join(root, 'legacy');
    await writeFile(`${target}.lock`, '2147483647\n');

    await expect(withFileLock(target, async () => 'ready', { waitMs: 500 })).resolves.toBe('ready');
  });

  it('reports holder diagnostics instead of a bare writer-lock timeout', async () => {
    const target = join(root, 'busy');
    const record = {
      v: 2,
      pid: process.pid,
      instanceId: 'external-holder',
      createdAt: Date.now(),
      label: 'unit-holder',
      leaseMs: 60_000,
    };
    await writeFile(`${target}.lock`, `${JSON.stringify(record)}\n`);

    await expect(withFileLock(target, async () => 1, { waitMs: 80 })).rejects.toMatchObject({
      code: 'FILE_LOCK_TIMEOUT',
      holder: { pid: process.pid, label: 'unit-holder', reason: 'lease-active', leaseMs: 60_000 },
    });
    await expect(withFileLock(target, async () => 1, { waitMs: 80 })).rejects.toThrow(
      /pid=\d+.*label="unit-holder".*leaseMs=60000/,
    );
  });

  it('releases on an operation exception and preserves the original failure', async () => {
    const target = join(root, 'throw');
    await expect(
      withFileLock(
        target,
        async () => {
          throw new Error('operation failed');
        },
        { waitMs: 200, leaseMs: 2_000, heartbeatMs: 100, label: 'unit' },
      ),
    ).rejects.toThrow('operation failed');
    await expect(stat(`${target}.lock`)).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('renews the lease while the operation is still running and lets a successor acquire after release', async () => {
    const target = join(root, 'heartbeat');
    const first = withFileLock(
      target,
      async () => {
        await new Promise(resolve => setTimeout(resolve, 450));
        return 'first';
      },
      { waitMs: 1_000, leaseMs: 150, heartbeatMs: 30 },
    );
    const second = withFileLock(target, async () => 'second', { waitMs: 1_500 });

    await expect(first).resolves.toBe('first');
    await expect(second).resolves.toBe('second');
  });

  it('reclaims a lock whose lease stopped renewing even when the PID is still alive', async () => {
    const target = join(root, 'expired-lease');
    const record = {
      v: 2,
      pid: process.pid,
      instanceId: 'stalled-holder',
      createdAt: Date.now() - 60_000,
      leaseMs: 1_000,
    };
    await writeFile(`${target}.lock`, `${JSON.stringify(record)}\n`);
    const past = new Date(Date.now() - 60_000);
    await utimes(`${target}.lock`, past, past);

    await expect(withFileLock(target, async () => 'reclaimed', { waitMs: 500 })).resolves.toBe('reclaimed');
  });

  it('retains holder metadata separately from the human-readable error', async () => {
    const target = join(root, 'metadata');
    const record = {
      v: 2,
      pid: process.pid,
      instanceId: 'named-holder',
      createdAt: Date.now(),
      label: 'cua-test',
    };
    await writeFile(`${target}.lock`, `${JSON.stringify(record)}\n`);
    let error: unknown;
    try {
      await withFileLock(target, async () => 1, { waitMs: 50 });
    } catch (caught) {
      error = caught;
    }
    expect(error).toBeInstanceOf(FileLockError);
    expect((error as FileLockError).lockPath).toBe(`${target}.lock`);
    expect(await readFile(`${target}.lock`, 'utf8')).toContain('cua-test');
  });
});
