import fsSync from 'node:fs';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { StoreStorageKey } from '../../../../../consts';
import {
  buildCurrentFolders,
  clearWorkspaceSnapshotStore,
  normalizeIdentityKey,
  readRefsForIdentity,
  readWorkspaceSnapshotV2,
  resetStartupSeedSettleForTest,
  resolveStartupConfigPath,
  resolveWorkspaceIdentityPreference,
  settleStartupUntitledSeedSync,
  writeWorkspaceSnapshotV2,
  workspaceStore,
  type IdeWorkspaceSnapshotV2,
} from '../workspaceSnapshot';

/** 空快照工厂 */
function emptySnapshot(): IdeWorkspaceSnapshotV2 {
  return { root: null, recents: [], refsByProject: {}, untitledConfigPath: null };
}

beforeEach(() => {
  clearWorkspaceSnapshotStore();
});

describe('workspaceSnapshot V2', () => {
  it('旧格式 V1 数据读出补齐默认字段', () => {
    // info 模拟存量 electron-store 数据：仅 root + recents
    workspaceStore.set(StoreStorageKey.IdeYunaWorkspaceStore, {
      root: 'D:\\work\\main-project',
      recents: ['D:\\work\\main-project', 'D:\\work\\old'],
    });
    const snapshot = readWorkspaceSnapshotV2();
    expect(snapshot.root).toBe('D:\\work\\main-project');
    expect(snapshot.recents).toEqual(['D:\\work\\main-project', 'D:\\work\\old']);
    expect(snapshot.refsByProject).toEqual({});
    expect(snapshot.untitledConfigPath).toBeNull();
    expect(snapshot.lastConfigPath).toBeNull();
  });

  it('写读往返保留 refs 与 untitled 字段（identity 缺省按 untitled 推导）', () => {
    const snapshot: IdeWorkspaceSnapshotV2 = {
      root: 'D:\\work\\main-project',
      recents: ['D:\\work\\main-project'],
      refsByProject: { 'd:/work/main-project': ['D:\\code\\vscode-main'] },
      untitledConfigPath: 'C:\\userData\\workspaces\\123.yuna-workspace',
      // info 未保存组合工作区：载体文件同时写入 lastConfigPath（真实关闭窗口时的落盘形态）
      lastConfigPath: 'C:\\userData\\workspaces\\123.yuna-workspace',
    };
    writeWorkspaceSnapshotV2(snapshot);
    // info 存量快照无 identity：读取侧按 untitled 临时文件推导身份键（V3 零迁移语义）
    expect(readWorkspaceSnapshotV2()).toEqual({
      ...snapshot,
      identity: 'untitled:c:/userdata/workspaces/123.yuna-workspace',
    });
  });

  it('非法 refsByProject 条目被过滤（非数组 / 含非字符串 / 空键）', () => {
    workspaceStore.set(StoreStorageKey.IdeYunaWorkspaceStore, {
      root: 'D:\\work\\main',
      recents: [],
      refsByProject: {
        'd:/work/main': ['D:\\code\\ref-a', 42, null, 'D:\\code\\ref-b'],
        '': ['D:\\code\\junk'],
        'd:/broken': 'not-an-array',
      },
    });
    const snapshot = readWorkspaceSnapshotV2();
    expect(snapshot.refsByProject).toEqual({
      'd:/work/main': ['D:\\code\\ref-a', 'D:\\code\\ref-b'],
    });
  });

  it('root 置空时 untitled 归 null（组合失效）但 refs 记忆保留', () => {
    writeWorkspaceSnapshotV2({
      root: 'D:\\work\\main-project',
      recents: [],
      refsByProject: { 'd:/work/main-project': ['D:\\code\\vscode-main'] },
      untitledConfigPath: 'C:\\userData\\workspaces\\123.yuna-workspace',
    });
    // info root 有效时 untitled 载体正常落盘
    const trimmed = readWorkspaceSnapshotV2();
    expect(trimmed.untitledConfigPath).toBe('C:\\userData\\workspaces\\123.yuna-workspace');
    writeWorkspaceSnapshotV2({
      root: null,
      recents: [],
      refsByProject: { 'd:/work/main-project': ['D:\\code\\vscode-main'] },
      untitledConfigPath: 'C:\\userData\\workspaces\\123.yuna-workspace',
    });
    const snapshot = readWorkspaceSnapshotV2();
    expect(snapshot.root).toBeNull();
    expect(snapshot.untitledConfigPath).toBeNull();
    expect(snapshot.refsByProject['d:/work/main-project']).toEqual(['D:\\code\\vscode-main']);
  });

  it('lastConfigPath 承载已保存工作区载体（重启种子按它恢复而非 untitled 字段）', () => {
    // info 已保存工作区文件：untitledConfigPath 为 null，仅 lastConfigPath 记录载体
    writeWorkspaceSnapshotV2({
      root: 'D:\\work\\main-project',
      recents: ['D:\\work\\main-project', 'D:\\code\\combo.yuna-workspace'],
      refsByProject: {},
      untitledConfigPath: null,
      lastConfigPath: 'D:\\code\\combo.yuna-workspace',
    });
    const snapshot = readWorkspaceSnapshotV2();
    expect(snapshot.lastConfigPath).toBe('D:\\code\\combo.yuna-workspace');
    expect(resolveStartupConfigPath(snapshot)).toBe('D:\\code\\combo.yuna-workspace');
  });

  it('lastConfigPath 在 root 置空时归 null（载体随工作区失效）', () => {
    writeWorkspaceSnapshotV2({
      root: 'D:\\work\\main-project',
      recents: [],
      refsByProject: {},
      untitledConfigPath: null,
      lastConfigPath: 'D:\\code\\combo.yuna-workspace',
    });
    expect(readWorkspaceSnapshotV2().lastConfigPath).toBe('D:\\code\\combo.yuna-workspace');
    writeWorkspaceSnapshotV2({
      root: null,
      recents: [],
      refsByProject: {},
      untitledConfigPath: null,
      lastConfigPath: 'D:\\code\\combo.yuna-workspace',
    });
    expect(readWorkspaceSnapshotV2().lastConfigPath).toBeNull();
  });

  it('resolveStartupConfigPath：lastConfigPath 优先，存量快照回落 untitledConfigPath', () => {
    // info 存量快照（无 lastConfigPath 键）：回落旧的未保存态语义
    expect(
      resolveStartupConfigPath({
        root: 'D:\\work\\main',
        recents: [],
        refsByProject: {},
        untitledConfigPath: 'C:\\userData\\workspaces\\legacy.yuna-workspace',
      }),
    ).toBe('C:\\userData\\workspaces\\legacy.yuna-workspace');
    // info 新快照：lastConfigPath 权威（即使 untitled 字段另有值）
    expect(
      resolveStartupConfigPath({
        root: 'D:\\work\\main',
        recents: [],
        refsByProject: {},
        untitledConfigPath: null,
        lastConfigPath: 'D:\\code\\combo.yuna-workspace',
      }),
    ).toBe('D:\\code\\combo.yuna-workspace');
    // info 普通目录工作区：无载体
    expect(resolveStartupConfigPath(emptySnapshot())).toBeNull();
  });

  it('buildCurrentFolders 物化主项目 + 参考项目（main 在前）', () => {
    const folders = buildCurrentFolders({
      root: 'D:\\Work\\Main-Project',
      recents: [],
      refsByProject: { 'd:/work/main-project': ['D:\\code\\vscode-main', 'D:\\code\\lib'] },
      untitledConfigPath: null,
    });
    expect(folders).toHaveLength(3);
    expect(folders[0]).toMatchObject({ rootKey: 'main', kind: 'main', name: 'Main-Project' });
    expect(folders[1]).toMatchObject({ rootKey: 'd:/code/vscode-main', kind: 'reference' });
    expect(folders[2]).toMatchObject({ rootKey: 'd:/code/lib', kind: 'reference' });
  });

  it('buildCurrentFolders 无 root 或无 refs 时退化为空/单元素', () => {
    expect(buildCurrentFolders(emptySnapshot())).toEqual([]);
    const onlyMain = buildCurrentFolders({
      root: 'D:\\work\\main',
      recents: [],
      refsByProject: {},
      untitledConfigPath: null,
    });
    expect(onlyMain).toHaveLength(1);
    expect(onlyMain[0].rootKey).toBe('main');
  });

  it('buildCurrentFolders 参考项目读取当前主项目键的记忆', () => {
    const folders = buildCurrentFolders({
      root: 'D:\\work\\project-a',
      recents: [],
      refsByProject: {
        'd:/work/project-a': ['D:\\code\\ref-a'],
        'd:/work/project-b': ['D:\\code\\ref-b'],
      },
      untitledConfigPath: null,
    });
    // info 只物化当前主项目的 refs，其它主项目的记忆不出现
    expect(folders.map((f) => f.rootKey)).toEqual(['main', 'd:/code/ref-a']);
  });
});

describe('工作区身份解析优先级（参考项目读取同源）', () => {
  it('normalizeIdentityKey：身份键原样，裸路径归一为 folder 键，空值 null', () => {
    expect(normalizeIdentityKey('folder:d:/work/main')).toBe('folder:d:/work/main');
    expect(normalizeIdentityKey('untitled:c:/u/workspaces/1.yuna-workspace')).toBe(
      'untitled:c:/u/workspaces/1.yuna-workspace',
    );
    expect(normalizeIdentityKey('D:\\Work\\Main\\')).toBe('folder:d:/work/main');
    expect(normalizeIdentityKey('')).toBeNull();
    expect(normalizeIdentityKey('   ')).toBeNull();
    expect(normalizeIdentityKey(undefined)).toBeNull();
  });

  it('resolveWorkspaceIdentityPreference：线程绑定优先，其次窗口，最后全局', () => {
    expect(
      resolveWorkspaceIdentityPreference({
        bound: 'folder:d:/work/a',
        windowIdentity: 'folder:d:/work/b',
        globalIdentity: 'folder:d:/work/c',
      }),
    ).toBe('folder:d:/work/a');
    expect(
      resolveWorkspaceIdentityPreference({
        windowIdentity: 'folder:d:/work/b',
        globalIdentity: 'folder:d:/work/c',
      }),
    ).toBe('folder:d:/work/b');
    expect(resolveWorkspaceIdentityPreference({ globalIdentity: 'folder:d:/work/c' })).toBe(
      'folder:d:/work/c',
    );
    expect(resolveWorkspaceIdentityPreference({})).toBeNull();
  });

  it('窗口身份与全局身份不同时，按窗口身份能取到已添加的参考项目', () => {
    const snapshot: IdeWorkspaceSnapshotV2 = {
      root: 'D:\\work\\global',
      recents: [],
      refsByProject: { 'folder:d:/work/window': ['D:\\code\\ref-window'] },
      untitledConfigPath: null,
      identity: 'folder:d:/work/global',
    };
    const identity = resolveWorkspaceIdentityPreference({
      windowIdentity: 'folder:d:/work/window',
      globalIdentity: 'folder:d:/work/global',
    });
    expect(readRefsForIdentity(snapshot, identity ?? '')).toEqual(['D:\\code\\ref-window']);
    // info 回归基线：修复前用全局身份取 refs 得到空清单（模型读不到参考项目）
    expect(readRefsForIdentity(snapshot, 'folder:d:/work/global')).toEqual([]);
  });
});

describe('启动种子结算（untitled 扫描回挂）', () => {
  let base = '';
  let untitledDir = '';
  let mainRootA = '';
  let mainRootB = '';

  /** 路径 → 身份键归一形（normRootKey 同构） */
  const normKeyOf = (p: string): string =>
    p.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();

  /** 在 untitled 目录写载体文件（folders 首项即主项目；broken 模拟损坏孤儿） */
  async function writeCarrier(fileName: string, mainRoot: string, broken = false): Promise<string> {
    const abs = path.join(untitledDir, fileName);
    await fs.writeFile(
      abs,
      broken ? '{broken-json' : JSON.stringify({ folders: [{ path: mainRoot }] }),
      'utf-8',
    );
    return abs;
  }

  beforeEach(async () => {
    base = await fs.mkdtemp(path.join(os.tmpdir(), 'ws-seed-'));
    untitledDir = path.join(base, 'workspaces');
    await fs.mkdir(untitledDir, { recursive: true });
    mainRootA = path.join(base, 'proj-a');
    mainRootB = path.join(base, 'proj-b');
    await fs.mkdir(mainRootA, { recursive: true });
    await fs.mkdir(mainRootB, { recursive: true });
    clearWorkspaceSnapshotStore();
    resetStartupSeedSettleForTest();
  });

  afterEach(async () => {
    await fs.rm(base, { recursive: true, force: true });
  });

  it('种子载体有效：直通使用（不回挂）', async () => {
    const carrier = await writeCarrier('1700000000000-aaaa1111.yuna-workspace', mainRootA);
    writeWorkspaceSnapshotV2({
      root: path.resolve(mainRootA),
      recents: [carrier],
      refsByProject: {},
      untitledConfigPath: carrier,
      lastConfigPath: carrier,
    });
    const r = settleStartupUntitledSeedSync({ untitledDir });
    expect(r).toEqual({ configPath: carrier, repaired: false, removedOrphans: 0 });
    expect(fsSync.existsSync(carrier)).toBe(true);
    expect(readWorkspaceSnapshotV2().lastConfigPath).toBe(carrier);
  });

  it('种子失效：回挂文件名时间戳最新的可解析载体', async () => {
    const oldCarrier = await writeCarrier('1700000000000-aaaa1111.yuna-workspace', mainRootA);
    const newCarrier = await writeCarrier('1800000000000-bbbb2222.yuna-workspace', mainRootB);
    writeWorkspaceSnapshotV2({
      root: path.resolve(mainRootA),
      recents: [],
      refsByProject: {},
      untitledConfigPath: null,
      lastConfigPath: path.join(untitledDir, 'ghost.yuna-workspace'),
    });
    const r = settleStartupUntitledSeedSync({ untitledDir });
    expect(r).toEqual({ configPath: newCarrier, repaired: true, removedOrphans: 0 });
    const snapshot = readWorkspaceSnapshotV2();
    expect(snapshot.root).toBe(path.resolve(mainRootB));
    expect(snapshot.lastConfigPath).toBe(newCarrier);
    expect(snapshot.untitledConfigPath).toBe(newCarrier);
    expect(snapshot.identity).toBe(`untitled:${normKeyOf(newCarrier)}`);
    // info 旧载体非孤儿：保留不删（历史载体可经最近列表手动重开）
    expect(fsSync.existsSync(oldCarrier)).toBe(true);
  });

  it('孤儿载体：删除文件并从 recents 移除（有效载体保留并回挂）', async () => {
    const goodCarrier = await writeCarrier('1800000000000-bbbb2222.yuna-workspace', mainRootB);
    const badCarrier = await writeCarrier('1790000000000-cccc3333.yuna-workspace', mainRootA, true);
    writeWorkspaceSnapshotV2({
      root: path.resolve(mainRootB),
      recents: [badCarrier, goodCarrier],
      refsByProject: {},
      untitledConfigPath: null,
      lastConfigPath: null,
    });
    const r = settleStartupUntitledSeedSync({ untitledDir });
    expect(r.removedOrphans).toBe(1);
    expect(fsSync.existsSync(badCarrier)).toBe(false);
    expect(fsSync.existsSync(goodCarrier)).toBe(true);
    const snapshot = readWorkspaceSnapshotV2();
    expect(snapshot.recents).toEqual([goodCarrier]);
    expect(r.configPath).toBe(goodCarrier);
    expect(snapshot.lastConfigPath).toBe(goodCarrier);
  });

  it('种子有效时仍清理目录内孤儿（recents 同步剔除）', async () => {
    const carrier = await writeCarrier('1800000000000-bbbb2222.yuna-workspace', mainRootB);
    const bad = await writeCarrier('1700000000000-aaaa1111.yuna-workspace', mainRootA, true);
    writeWorkspaceSnapshotV2({
      root: path.resolve(mainRootB),
      recents: [bad, carrier],
      refsByProject: {},
      untitledConfigPath: carrier,
      lastConfigPath: carrier,
    });
    const r = settleStartupUntitledSeedSync({ untitledDir });
    expect(r).toEqual({ configPath: carrier, repaired: false, removedOrphans: 1 });
    expect(fsSync.existsSync(bad)).toBe(false);
    expect(readWorkspaceSnapshotV2().recents).toEqual([carrier]);
  });

  it('种子与目录均无有效载体：失效种子置空，回落目录身份', async () => {
    const badCarrier = await writeCarrier('1700000000000-aaaa1111.yuna-workspace', mainRootA, true);
    writeWorkspaceSnapshotV2({
      root: path.resolve(mainRootA),
      recents: [badCarrier],
      refsByProject: {},
      untitledConfigPath: badCarrier,
      lastConfigPath: badCarrier,
    });
    const r = settleStartupUntitledSeedSync({ untitledDir });
    expect(r).toEqual({ configPath: null, repaired: true, removedOrphans: 1 });
    const snapshot = readWorkspaceSnapshotV2();
    expect(snapshot.root).toBe(path.resolve(mainRootA));
    expect(snapshot.lastConfigPath).toBeNull();
    expect(snapshot.untitledConfigPath).toBeNull();
    expect(snapshot.recents).toEqual([]);
    expect(fsSync.existsSync(badCarrier)).toBe(false);
  });

  it('幂等：同进程二次调用直通（不再扫描清理）', async () => {
    const badCarrier = await writeCarrier('1700000000000-aaaa1111.yuna-workspace', mainRootA, true);
    writeWorkspaceSnapshotV2({
      root: path.resolve(mainRootA),
      recents: [badCarrier],
      refsByProject: {},
      untitledConfigPath: null,
      lastConfigPath: badCarrier,
    });
    const first = settleStartupUntitledSeedSync({ untitledDir });
    expect(first.removedOrphans).toBe(1);
    const second = settleStartupUntitledSeedSync({ untitledDir });
    expect(second).toEqual({ configPath: null, repaired: false, removedOrphans: 0 });
  });

  it('目录不存在：安全直通（读取既有种子）', () => {
    writeWorkspaceSnapshotV2({
      root: path.resolve(mainRootA),
      recents: [],
      refsByProject: {},
      untitledConfigPath: null,
      lastConfigPath: null,
    });
    const r = settleStartupUntitledSeedSync({ untitledDir: path.join(base, 'ghost-dir') });
    expect(r).toEqual({ configPath: null, repaired: false, removedOrphans: 0 });
  });

  it('recents 死条目清理：指向已删除 untitled 载体的条目剔除（目录外已保存文件条目保留）', async () => {
    const goodCarrier = await writeCarrier('1800000000000-bbbb2222.yuna-workspace', mainRootB);
    const ghostTmp = path.join(untitledDir, '1700000000000-dddd4444.yuna-workspace');
    const savedElsewhere = path.join(base, 'elsewhere.yuna-workspace');
    writeWorkspaceSnapshotV2({
      root: path.resolve(mainRootB),
      recents: [ghostTmp, savedElsewhere, goodCarrier],
      refsByProject: {},
      untitledConfigPath: null,
      lastConfigPath: goodCarrier,
    });
    const r = settleStartupUntitledSeedSync({ untitledDir });
    expect(r).toEqual({ configPath: goodCarrier, repaired: false, removedOrphans: 0 });
    expect(readWorkspaceSnapshotV2().recents).toEqual([savedElsewhere, goodCarrier]);
  });
});
