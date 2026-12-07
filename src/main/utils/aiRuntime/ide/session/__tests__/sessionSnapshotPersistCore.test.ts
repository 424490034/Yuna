// info 快照原子持久化核心测试：原子写、崩溃恢复、防抖异步落盘与旧路径回退
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

import {
  createSessionSnapshotPersist,
  readJsonFileWithRecovery,
  renameSyncWithRetry,
  resolveSessionSnapshotPersistMode,
  writeJsonFileAtomicSync,
  type SessionSnapshotEnvelope,
} from '../sessionSnapshotPersistCore';

// info 信封形状校验（与 chatRpc 同构）
function isEnvelope(value: unknown): value is SessionSnapshotEnvelope<{ ok: boolean }> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return false;
  }
  const envelope = value as { savedAt?: unknown; payload?: unknown };
  return typeof envelope.savedAt === 'number' && typeof envelope.payload === 'object' && envelope.payload !== null;
}

describe('sessionSnapshotPersistCore', () => {
  let dir = '';
  let file = '';

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yuna-snapshot-persist-'));
    file = path.join(dir, 'ide-chat-snapshot.json');
  });

  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('atomic write 后可直接读取完整载荷', () => {
    writeJsonFileAtomicSync(file, { v: 1, savedAt: 100, payload: { ok: true } });
    const recovered = readJsonFileWithRecovery(file, isEnvelope);
    expect(recovered?.value.payload.ok).toBe(true);
    expect(recovered?.recoveredFromTemp).toBe(false);
  });

  it('rename 瞬时 EPERM 重试后成功（Windows 目标文件占用自恢复）', () => {
    const realRename = fs.renameSync;
    let calls = 0;
    const fakeRename = (from: string, to: string): void => {
      calls += 1;
      if (calls === 1) {
        const error = new Error('EPERM: operation not permitted') as NodeJS.ErrnoException;
        error.code = 'EPERM';
        throw error;
      }
      realRename(from, to);
    };
    const tmp = `${file}.tmp-fake`;
    fs.writeFileSync(tmp, '{"v":1,"savedAt":111,"payload":{"ok":true}}', 'utf8');
    renameSyncWithRetry(tmp, file, fakeRename);
    expect(calls).toBeGreaterThanOrEqual(2);
    expect(readJsonFileWithRecovery(file, isEnvelope)?.value.payload.ok).toBe(true);
  });

  it('rename 非瞬时错误（如权限缺失）不重试直接抛出', () => {
    let calls = 0;
    const fakeRename = (): void => {
      calls += 1;
      const error = new Error('ENOENT: no such file') as NodeJS.ErrnoException;
      error.code = 'ENOENT';
      throw error;
    };
    expect(() => renameSyncWithRetry(`${file}.tmp-x`, file, fakeRename)).toThrow('ENOENT');
    expect(calls).toBe(1);
  });

  it('主文件损坏时从最新完整临时文件恢复', () => {
    fs.writeFileSync(file, '{"broken":', 'utf8');
    const temp = `${file}.tmp-1-1000-aaaa`;
    fs.writeFileSync(temp, JSON.stringify({ v: 1, savedAt: 200, payload: { ok: true } }), 'utf8');
    const recovered = readJsonFileWithRecovery(file, isEnvelope);
    expect(recovered?.value.savedAt).toBe(200);
    expect(recovered?.value.payload.ok).toBe(true);
    expect(recovered?.recoveredFromTemp).toBe(true);
  });

  it('半写临时文件被跳过，不产生半条记录', () => {
    const good = `${file}.tmp-1-1000-good`;
    const torn = `${file}.tmp-1-2000-torn`;
    fs.writeFileSync(good, JSON.stringify({ v: 1, savedAt: 300, payload: { ok: true } }), 'utf8');
    // info 半写 JSON：临时文件写入中断场景
    fs.writeFileSync(torn, '{"v":1,"savedAt":400,"payload":{"ok":', 'utf8');
    // info 让半写文件 mtime 更新（排序优先命中，验证会被跳过）
    fs.utimesSync(torn, new Date(), new Date(Date.now() + 1000));
    const recovered = readJsonFileWithRecovery(file, isEnvelope);
    expect(recovered?.value.savedAt).toBe(300);
    expect(recovered?.value.payload.ok).toBe(true);
  });

  it('主文件与临时文件均不可用时返回 null', () => {
    fs.writeFileSync(file, 'not-json', 'utf8');
    expect(readJsonFileWithRecovery(file, isEnvelope)).toBeNull();
  });

  it('防抖落盘：push 后不立即写盘，flushAsync 后落盘一次', async () => {
    const persist = createSessionSnapshotPersist<{ ok: boolean }>({
      mode: 'atomic',
      resolveFile: () => file,
      debounceMs: 20,
      legacyPersist: () => {
        throw new Error('legacy path should not be used');
      },
    });
    persist.push({ ok: true });
    // info 防抖窗口内不应有落盘文件
    expect(fs.existsSync(file)).toBe(false);
    await persist.flushAsync();
    const recovered = readJsonFileWithRecovery(file, isEnvelope);
    expect(recovered?.value.payload.ok).toBe(true);
    persist.cancel();
  });

  it('同一窗口多次 push 仅落盘最后一次值', async () => {
    const persist = createSessionSnapshotPersist<{ ok: boolean; seq: number }>({
      mode: 'atomic',
      resolveFile: () => file,
      debounceMs: 50,
      legacyPersist: () => undefined,
    });
    persist.push({ ok: true, seq: 1 });
    persist.push({ ok: true, seq: 2 });
    await persist.flushAsync();
    const recovered = readJsonFileWithRecovery<SessionSnapshotEnvelope<{ ok: boolean; seq: number }>>(
      file,
      (value): value is SessionSnapshotEnvelope<{ ok: boolean; seq: number }> =>
        typeof value === 'object' &&
        value !== null &&
        (value as { payload?: unknown }).payload !== null &&
        typeof (value as { payload?: { seq?: unknown } }).payload?.seq === 'number',
    );
    expect(recovered?.value.payload.seq).toBe(2);
    persist.cancel();
  });

  it('legacy 模式直接调用旧落盘回调', () => {
    const calls: Array<{ ok: boolean }> = [];
    const persist = createSessionSnapshotPersist<{ ok: boolean }>({
      mode: 'legacy',
      resolveFile: () => file,
      debounceMs: 10,
      legacyPersist: (value) => calls.push(value),
    });
    persist.push({ ok: true });
    persist.flush();
    expect(calls).toEqual([{ ok: true }]);
    expect(fs.existsSync(file)).toBe(false);
  });

  it('模式解析：显式环境变量优先，测试环境缺省回退 legacy', () => {
    expect(resolveSessionSnapshotPersistMode({ YUNA_SESSION_SNAPSHOT_PERSIST: 'atomic' })).toBe('atomic');
    expect(resolveSessionSnapshotPersistMode({ YUNA_SESSION_SNAPSHOT_PERSIST: 'off' })).toBe('legacy');
    expect(resolveSessionSnapshotPersistMode({ JEST_WORKER_ID: '1' })).toBe('legacy');
    expect(resolveSessionSnapshotPersistMode({})).toBe('atomic');
  });
});
