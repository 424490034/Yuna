/**
 * workspaceIndexSnapshotCore 测试：快照序列化 round-trip、指纹校验、warm 判定与安全路径。
 */

import {
  DEFAULT_SNAPSHOT_WARM_MAX_AGE_MS,
  MAX_SNAPSHOT_DIR_MTIMES,
  MAX_SNAPSHOT_ENTRIES,
  MIN_SNAPSHOT_DIR_MTIMES,
  SNAPSHOT_SCHEMA_VERSION,
  buildSnapshotOptionsSignature,
  buildWorkspaceIndexSnapshot,
  computeSnapshotDirMtimeSampleLimit,
  computeSnapshotFingerprint,
  computeSnapshotOptionsHash,
  computeSnapshotRootHash,
  evaluateSnapshotForWarm,
  isWindowsDrivePath,
  normalizeSnapshotRoot,
  parseWorkspaceIndexSnapshot,
  serializeWorkspaceIndexSnapshot,
  type SnapshotWalkOptionsLike,
  type WorkspaceIndexSnapshot,
} from '../workspaceIndexSnapshotCore';
import type { CollectedEntry } from '../workspaceWalkCore';

/** 测试遍历选项 */
function walkOptions(overrides: Partial<SnapshotWalkOptionsLike> = {}): SnapshotWalkOptionsLike {
  return {
    includeDotDirs: false,
    ignoreDirs: ['node_modules', '.git'],
    maxFiles: 5000,
    followLinks: 'never',
    detail: 'minimal',
    order: 'path',
    ...overrides,
  };
}

/** 测试条目 */
const ENTRIES: CollectedEntry[] = [
  { rel: 'a.ts', type: 'file', mtimeMs: 100, size: 10 },
  { rel: 'sub', type: 'dir' },
  { rel: 'sub/b.ts', type: 'file', mtimeMs: 200, size: 20 },
];

/** 构建测试快照 */
function makeSnapshot(overrides: { now?: number; root?: string; truncated?: boolean } = {}): WorkspaceIndexSnapshot {
  return buildWorkspaceIndexSnapshot({
    root: overrides.root ?? '/secret/workspace',
    options: walkOptions(),
    entries: ENTRIES,
    rootMtimeMs: 1234,
    truncated: overrides.truncated ?? false,
    now: overrides.now ?? 1000,
  });
}

describe('快照哈希与签名', () => {
  it('根路径归一后哈希稳定，且哈希不包含明文绝对路径', () => {
    expect(normalizeSnapshotRoot('C:\\work\\ws\\')).toBe('c:/work/ws');
    const hash = computeSnapshotRootHash('C:/work/ws');
    expect(hash).toMatch(/^[a-f0-9]{64}$/);
    expect(hash).toBe(computeSnapshotRootHash('C:\\work\\ws\\'));
    expect(hash).not.toContain('work');
  });

  it('Windows 盘符根大小写折叠共享同一哈希，UNC 与非 Windows 保持区分', () => {
    expect(isWindowsDrivePath('C:\\Foo')).toBe(true);
    expect(isWindowsDrivePath('//Server/Share')).toBe(false);
    expect(normalizeSnapshotRoot('c:/Foo')).toBe('c:/foo');
    expect(normalizeSnapshotRoot('//Server/Share/')).toBe('//Server/Share');

    expect(computeSnapshotRootHash('C:\\Foo')).toBe(computeSnapshotRootHash('c:/foo'));
    expect(computeSnapshotRootHash('//Server/Share')).not.toBe(computeSnapshotRootHash('//server/share'));
    expect(computeSnapshotRootHash('/WS')).not.toBe(computeSnapshotRootHash('/ws'));
  });

  it('深层目录采样上限随规模与深度自适应并收敛到绝对上限', () => {
    expect(computeSnapshotDirMtimeSampleLimit({ dirCount: 0, maxDepth: 0 })).toBe(0);
    const shallow = computeSnapshotDirMtimeSampleLimit({ dirCount: 200, maxDepth: 2 });
    const deep = computeSnapshotDirMtimeSampleLimit({ dirCount: 200, maxDepth: 20 });
    expect(shallow).toBeGreaterThanOrEqual(MIN_SNAPSHOT_DIR_MTIMES);
    expect(deep).toBeGreaterThan(shallow);
    expect(computeSnapshotDirMtimeSampleLimit({ dirCount: 100_000, maxDepth: 100 })).toBe(MAX_SNAPSHOT_DIR_MTIMES);
  });

  it('忽略集顺序无关、指纹变化会改变选项哈希', () => {
    const base = computeSnapshotOptionsHash(buildSnapshotOptionsSignature(walkOptions()));
    const reordered = computeSnapshotOptionsHash(
      buildSnapshotOptionsSignature(walkOptions({ ignoreDirs: ['.git', 'node_modules'] })),
    );
    const withGitignore = computeSnapshotOptionsHash(
      buildSnapshotOptionsSignature(walkOptions({ gitignoreSignature: 'rules-a' })),
    );
    expect(reordered).toBe(base);
    expect(withGitignore).not.toBe(base);
  });
});

describe('快照 round-trip', () => {
  it('序列化后可无损解析（含 mtime/size 与截断标记）', () => {
    const snapshot = makeSnapshot({ truncated: true });
    const parsed = parseWorkspaceIndexSnapshot(serializeWorkspaceIndexSnapshot(snapshot));
    expect(parsed).toEqual(snapshot);
    expect(parsed?.schemaVersion).toBe(SNAPSHOT_SCHEMA_VERSION);
  });

  it('快照不含明文绝对路径', () => {
    const raw = serializeWorkspaceIndexSnapshot(makeSnapshot());
    expect(raw).not.toContain('/secret/workspace');
    expect(raw).not.toContain('secret');
  });

  it('条目超过上限时截断并标记 truncated', () => {
    const many: CollectedEntry[] = Array.from({ length: MAX_SNAPSHOT_ENTRIES + 5 }, (_, index) => ({
      rel: `f-${index}.ts`,
      type: 'file',
    }));
    const snapshot = buildWorkspaceIndexSnapshot({
      root: '/ws',
      options: walkOptions({ maxFiles: Number.POSITIVE_INFINITY }),
      entries: many,
      rootMtimeMs: 1,
      truncated: false,
      now: 1,
    });
    expect(snapshot.entries.length).toBe(MAX_SNAPSHOT_ENTRIES);
    expect(snapshot.truncated).toBe(true);
  });
});

describe('损坏与篡改回退', () => {
  it('非法 JSON 返回 null', () => {
    expect(parseWorkspaceIndexSnapshot('{bad-json')).toBeNull();
  });

  it('版本不符返回 null', () => {
    const snapshot = makeSnapshot();
    const raw = serializeWorkspaceIndexSnapshot({ ...snapshot, schemaVersion: 99 });
    expect(parseWorkspaceIndexSnapshot(raw)).toBeNull();
  });

  it('指纹不符返回 null', () => {
    const snapshot = makeSnapshot();
    const tampered: WorkspaceIndexSnapshot = {
      ...snapshot,
      entries: [...snapshot.entries, { rel: 'injected.ts', type: 'file' }],
    };
    const raw = serializeWorkspaceIndexSnapshot(tampered);
    expect(parseWorkspaceIndexSnapshot(raw)).toBeNull();
  });

  it('绝对路径/盘符/回退段条目视为损坏', () => {
    const rootHash = computeSnapshotRootHash('/secret/workspace');
    const optionsHash = computeSnapshotOptionsHash(buildSnapshotOptionsSignature(walkOptions()));
    for (const badRel of ['/abs/a.ts', 'C:/abs/a.ts', '../escape.ts', 'dir//x.ts', 'dir\\x.ts']) {
      const entries = [{ rel: badRel, type: 'file' as const }];
      const fingerprint = computeSnapshotFingerprint({ rootHash, optionsHash, entries });
      const raw = JSON.stringify({
        v: 1,
        rh: rootHash,
        oh: optionsHash,
        rm: 1,
        at: 1,
        tr: false,
        fp: fingerprint,
        e: [[badRel, 0, 0, 0]],
      });
      expect(parseWorkspaceIndexSnapshot(raw)).toBeNull();
    }
  });
});

describe('warm 判定', () => {
  it('根/选项/根 mtime 一致且未超龄时为 warm', () => {
    const snapshot = makeSnapshot();
    expect(
      evaluateSnapshotForWarm({
        snapshot,
        rootHash: snapshot.rootHash,
        optionsHash: snapshot.optionsHash,
        rootMtimeMs: snapshot.rootMtimeMs,
        now: snapshot.savedAt + 1000,
      }),
    ).toBe('warm');
  });

  it('根 mtime 变化或选项不符判为 mismatch', () => {
    const snapshot = makeSnapshot();
    const base = {
      snapshot,
      rootHash: snapshot.rootHash,
      optionsHash: snapshot.optionsHash,
      rootMtimeMs: snapshot.rootMtimeMs,
      now: snapshot.savedAt,
    };
    expect(evaluateSnapshotForWarm({ ...base, rootMtimeMs: snapshot.rootMtimeMs + 1 })).toBe('mismatch');
    expect(evaluateSnapshotForWarm({ ...base, optionsHash: 'f'.repeat(64) })).toBe('mismatch');
    expect(evaluateSnapshotForWarm({ ...base, rootHash: 'f'.repeat(64) })).toBe('mismatch');
  });

  it('深层目录一致且当前采样多出目录时仍为 warm，不误判合法变化', () => {
    const snapshot = buildWorkspaceIndexSnapshot({
      root: '/ws',
      options: walkOptions(),
      entries: ENTRIES,
      rootMtimeMs: 1234,
      truncated: false,
      dirMtimes: [{ rel: 'sub', mtimeMs: 321 }],
      now: 1000,
    });
    expect(
      evaluateSnapshotForWarm({
        snapshot,
        rootHash: snapshot.rootHash,
        optionsHash: snapshot.optionsHash,
        rootMtimeMs: snapshot.rootMtimeMs,
        currentDirMtimes: [
          { rel: 'sub', mtimeMs: 321 },
          { rel: 'sub/extra', mtimeMs: 999 },
        ],
        now: snapshot.savedAt + 1000,
      }),
    ).toBe('warm');
    expect(
      evaluateSnapshotForWarm({
        snapshot,
        rootHash: snapshot.rootHash,
        optionsHash: snapshot.optionsHash,
        rootMtimeMs: snapshot.rootMtimeMs,
        currentDirMtimes: [{ rel: 'sub', mtimeMs: 322 }],
        now: snapshot.savedAt + 1000,
      }),
    ).toBe('mismatch');
  });

  it('超过最大年龄判为 stale，未来时间判为 mismatch', () => {
    const snapshot = makeSnapshot();
    const base = {
      snapshot,
      rootHash: snapshot.rootHash,
      optionsHash: snapshot.optionsHash,
      rootMtimeMs: snapshot.rootMtimeMs,
      now: snapshot.savedAt,
    };
    expect(
      evaluateSnapshotForWarm({ ...base, now: snapshot.savedAt + DEFAULT_SNAPSHOT_WARM_MAX_AGE_MS + 1 }),
    ).toBe('stale');
    expect(evaluateSnapshotForWarm({ ...base, now: snapshot.savedAt - 120_000 })).toBe('mismatch');
  });
});
