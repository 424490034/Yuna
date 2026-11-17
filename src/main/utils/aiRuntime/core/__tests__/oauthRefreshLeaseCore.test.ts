/**
 * @jest-environment node
 */
// info OAuth 刷新跨进程租约单元测试：原子创建、过期接管、释放归属、忙时跳过
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

import {
  acquireOAuthRefreshLease,
  runOAuthRefreshWithLease,
} from '../oauthRefreshLeaseCore';

describe('OAuth 刷新跨进程租约', () => {
  let directory: string;

  beforeEach(() => {
    directory = mkdtempSync(path.join(os.tmpdir(), 'yuna-lease-'));
  });

  afterEach(() => {
    rmSync(directory, { recursive: true, force: true });
  });

  it('原子创建：同一键第二次获取在等待窗口为 0 时失败', async () => {
    const first = await acquireOAuthRefreshLease({ directory, key: 'provider-a', waitMs: 0 });
    expect(first).not.toBeNull();
    const second = await acquireOAuthRefreshLease({ directory, key: 'provider-a', waitMs: 0 });
    expect(second).toBeNull();
    first?.release();
    const third = await acquireOAuthRefreshLease({ directory, key: 'provider-a', waitMs: 0 });
    expect(third).not.toBeNull();
    third?.release();
  });

  it('租约文件不包含凭证字段', async () => {
    const handle = await acquireOAuthRefreshLease({ directory, key: 'provider-a', waitMs: 0 });
    const files = readdirSync(directory);
    expect(files).toHaveLength(1);
    expect(files[0].endsWith('.lease')).toBe(true);
    const parsed = JSON.parse(readFileSync(path.join(directory, files[0]), 'utf8')) as Record<string, unknown>;
    expect(parsed).not.toHaveProperty('accessToken');
    expect(parsed).not.toHaveProperty('refreshToken');
    expect(Object.keys(parsed).sort()).toEqual(
      ['acquiredAt', 'expiresAt', 'key', 'ownerToken', 'pid'].sort(),
    );
    handle?.release();
  });

  it('过期租约可被接管，旧持有者释放不误删新租约', async () => {
    let now = 1_000;
    const oldHandle = await acquireOAuthRefreshLease({
      directory,
      key: 'provider-a',
      ttlMs: 100,
      waitMs: 0,
      now: () => now,
    });
    expect(oldHandle).not.toBeNull();
    now = 2_000;
    expect(oldHandle?.isHeld()).toBe(false);
    const newHandle = await acquireOAuthRefreshLease({
      directory,
      key: 'provider-a',
      ttlMs: 100,
      waitMs: 0,
      now: () => now,
    });
    expect(newHandle).not.toBeNull();
    oldHandle?.release();
    expect(newHandle?.isHeld()).toBe(true);
    newHandle?.release();
    expect(newHandle?.isHeld()).toBe(false);
  });

  it('租约被占用时跳过任务', async () => {
    const holder = await acquireOAuthRefreshLease({ directory, key: 'provider-a', waitMs: 0 });
    const task = jest.fn(async () => 'done');
    const result = await runOAuthRefreshWithLease({
      directory,
      key: 'provider-a',
      waitMs: 0,
      task,
    });
    expect(result).toEqual({ status: 'skipped', reason: 'busy' });
    expect(task).not.toHaveBeenCalled();
    holder?.release();
  });

  it('租约目录不可用时返回 unavailable 供调用方退化', async () => {
    const blocked = path.join(directory, 'blocked');
    writeFileSync(blocked, 'file');
    const task = jest.fn(async () => 'done');
    const result = await runOAuthRefreshWithLease({
      directory: blocked,
      key: 'provider-a',
      waitMs: 0,
      task,
    });
    expect(result).toEqual({ status: 'skipped', reason: 'unavailable' });
    expect(task).not.toHaveBeenCalled();
  });

  it('任务执行完成后自动释放租约', async () => {
    const result = await runOAuthRefreshWithLease({
      directory,
      key: 'provider-a',
      waitMs: 0,
      task: async (context) => {
        expect(context.isHeld()).toBe(true);
        return 'done';
      },
    });
    expect(result).toEqual({ status: 'executed', value: 'done' });
    const again = await acquireOAuthRefreshLease({ directory, key: 'provider-a', waitMs: 0 });
    expect(again).not.toBeNull();
    again?.release();
  });
});
