/**
 * agentSnapshotService 单测 — 补丁应用「过期放行」语义
 *
 * 覆盖：审阅面板应用补丁时，若补丁上下文/基线已与文件当前状态不匹配（过期），
 * 视同已应用放行并清除 pending，不再阻塞；环境类错误仍显式失败。
 */
import fs from 'node:fs/promises';
import path from 'node:path';

// info 隔离 fs 依赖：readFile 由用例逐条 stub，写盘走 mock
jest.mock('node:fs/promises', () => ({
  readFile: jest.fn(),
  mkdir: jest.fn(async () => undefined),
  rm: jest.fn(async () => undefined),
  writeFile: jest.fn(async () => undefined),
  rename: jest.fn(async () => undefined),
  unlink: jest.fn(async () => undefined),
}));

// info 隔离工作区根解析（避免加载 workspaceRpc 重依赖链）
jest.mock('../../../../nodeServer/server/ideAsync/workspaceRpc', () => ({
  readIdeWorkspaceRoot: jest.fn(() => '/ws'),
}));

// info 保留真实 decodeTextBuffer，仅替换同步写盘（过期路径不写盘，正常路径断言调用次数）
jest.mock('../../../core/textEncoding', () => {
  const actual = jest.requireActual('../../../core/textEncoding');
  return { ...actual, writeTextFileAtomicSync: jest.fn() };
});

import { readIdeWorkspaceRoot } from '../../../../nodeServer/server/ideAsync/workspaceRpc';
import { writeTextFileAtomicSync } from '../../../core/textEncoding';
import { buildUnifiedDiff } from '../agentSnapshotCore';
import {
  applyChunkToWorkspace,
  buildPendingPatchesForThread,
  clearIdeAgentSnapshotStore,
  listSnapshotPaths,
  recordShellWorkspaceSnapshots,
  registerSnapshotBeforeWrite,
  shouldSnapshotShellPath,
  type ShellGitDirtyState,
} from '../agentSnapshotService';

const readFileMock = fs.readFile as unknown as jest.Mock;
const readRootMock = readIdeWorkspaceRoot as unknown as jest.Mock;
const writeSyncMock = writeTextFileAtomicSync as unknown as jest.Mock;
const originalPlatform = process.platform;

/** 让 fs.readFile 返回指定文本（utf8 buffer）；null 表示文件不存在（ENOENT） */
function stubDisk(text: string | null): void {
  if (text === null) {
    readFileMock.mockRejectedValue(Object.assign(new Error('ENOENT'), { code: 'ENOENT' }));
    return;
  }
  readFileMock.mockResolvedValue(Buffer.from(text, 'utf8'));
}

// info 每例后复位平台判定：归属排除键的大小写归一化按 process.platform 分支，用例可改写模拟其他平台
afterEach(() => {
  Object.defineProperty(process, 'platform', { value: originalPlatform, configurable: true });
});

/** 构造 shell 对账脏状态（before=命令前缓存内容，after=命令后缓存内容；null=不在该时点脏集） */
function makeDirtyState(
  wsRel: string,
  before: string | null,
  after: string | null,
): { beforeState: ShellGitDirtyState; afterState: ShellGitDirtyState } {
  const make = (content: string | null): ShellGitDirtyState => ({
    topLevel: '/ws',
    entries: content === null ? [] : [{ repoRel: wsRel, wsRel }],
    contentByWsPath: new Map([[wsRel, content]]),
    encodingByWsPath: new Map(),
  });
  return { beforeState: make(before), afterState: make(after) };
}

describe('agentSnapshotService 补丁应用过期放行', () => {
  beforeEach(() => {
    clearIdeAgentSnapshotStore();
    readRootMock.mockReturnValue('/ws');
    readFileMock.mockReset();
    writeSyncMock.mockReset();
  });

  it('基线漂移（审阅期文件被改动）：视同已应用放行并清除 pending，不覆盖磁盘', async () => {
    stubDisk('orig1\norig2');
    await registerSnapshotBeforeWrite('t-drift', 'a.ts');
    expect(listSnapshotPaths('t-drift')).toEqual(['a.ts']);

    const chunk = buildUnifiedDiff('a.ts', 'orig1\norig2', 'orig1\nchanged');
    // info 审阅期用户手动改成别的内容（既非基线也非补丁结果）
    stubDisk('user edited');
    const r = await applyChunkToWorkspace('t-drift', 'a.ts', chunk);

    expect(r.ok).toBe(true);
    expect(listSnapshotPaths('t-drift')).toEqual([]);
    expect(writeSyncMock).not.toHaveBeenCalled();
  });

  it('补丁上下文不匹配（过期）：视同已应用放行并清除 pending', async () => {
    stubDisk('baseline A\nbaseline B');
    await registerSnapshotBeforeWrite('t-stale', 'b.ts');

    // info 补丁基于完全不同的内容生成 → 上下文校验失败
    const chunk = buildUnifiedDiff('b.ts', 'other X\nother Y', 'other X\nother Z');
    stubDisk('baseline A\nbaseline B');
    const r = await applyChunkToWorkspace('t-stale', 'b.ts', chunk);

    expect(r.ok).toBe(true);
    expect(listSnapshotPaths('t-stale')).toEqual([]);
  });

  it('正常应用（磁盘=基线）：写盘并清除 pending（回归）', async () => {
    stubDisk('l1\nl2');
    await registerSnapshotBeforeWrite('t-ok', 'd.ts');

    const chunk = buildUnifiedDiff('d.ts', 'l1\nl2', 'l1\nl2-changed');
    stubDisk('l1\nl2');
    const r = await applyChunkToWorkspace('t-ok', 'd.ts', chunk);

    expect(r.ok).toBe(true);
    expect(writeSyncMock).toHaveBeenCalledTimes(1);
    expect(listSnapshotPaths('t-ok')).toEqual([]);
  });

  it('无工作区（环境类错误）：仍显式失败（无快照兜底路径）', async () => {
    readRootMock.mockReturnValue(null);
    const chunk = buildUnifiedDiff('c.ts', 'x', 'y');
    const r = await applyChunkToWorkspace('t-nows', 'c.ts', chunk);

    expect(r.ok).toBe(false);
    expect(r.error).toBe('no-workspace-or-outside');
  });

  it('显式传入工作区根（窗口/线程级）：按该根解析，不读全局「上次工作区」', async () => {
    // info 清空前序用例的调用计数：本次全程不得回落全局根
    readRootMock.mockClear();
    // info 全局根与传入根不同口径：写盘必须落在传入根下，证明按调用方根解析
    readRootMock.mockReturnValue('/global-ws');
    stubDisk('l1\nl2');
    await registerSnapshotBeforeWrite('t-scope', 'd.ts', 'D:/proj');

    const chunk = buildUnifiedDiff('d.ts', 'l1\nl2', 'l1\nl2-changed');
    stubDisk('l1\nl2');
    const r = await applyChunkToWorkspace('t-scope', 'd.ts', chunk, 'D:/proj');

    expect(r.ok).toBe(true);
    expect(writeSyncMock).toHaveBeenCalledTimes(1);
    expect(writeSyncMock.mock.calls[0][0]).toBe(path.resolve('D:/proj', 'd.ts'));
    // info 全程未回落全局根
    expect(readRootMock).not.toHaveBeenCalled();
  });
});

describe('agentSnapshotService shell 对账跨会话归属排除', () => {
  beforeEach(() => {
    clearIdeAgentSnapshotStore();
    readRootMock.mockReturnValue('/ws');
    readFileMock.mockReset();
    writeSyncMock.mockReset();
  });

  /** 让对账路径的磁盘读取返回指定内容 */
  function stubDiskContent(content: string | null): void {
    if (content === null) {
      readFileMock.mockRejectedValue(Object.assign(new Error('ENOENT'), { code: 'ENOENT' }));
      return;
    }
    readFileMock.mockResolvedValue(Buffer.from(content, 'utf8'));
  }

  it('其他线程会话表已含该文件：本会话 shell 对账不登记', async () => {
    // info 并行会话（另一线程）的写前快照登记：内容与命令窗口内磁盘状态一致（并行会话写入后未再变动）
    stubDiskContent('B-parallel-written');
    await registerSnapshotBeforeWrite('t-other', 'x.ts');
    expect(listSnapshotPaths('t-other')).toEqual(['x.ts']);

    // info 本会话命令窗口内该文件被并行会话改写：命令前 dirty（内容 A），命令后仍 dirty（内容 B）
    const { beforeState, afterState } = makeDirtyState('x.ts', 'A-before', 'B-parallel-written');
    stubDiskContent('B-parallel-written');
    await recordShellWorkspaceSnapshots('t-self', '/ws', beforeState, afterState);

    // info 归属并行会话：本会话不登记；并行会话自身登记不受影响
    expect(listSnapshotPaths('t-self')).toEqual([]);
    expect(listSnapshotPaths('t-other')).toEqual(['x.ts']);
  });

  it('其他线程会话表未含该文件：窗口内命令造成的脏变化照常登记（单会话语义回归）', async () => {
    const { beforeState, afterState } = makeDirtyState('y.ts', 'A-before', 'B-command-changed');
    stubDiskContent('B-command-changed');
    await recordShellWorkspaceSnapshots('t-solo', '/ws', beforeState, afterState);

    expect(listSnapshotPaths('t-solo')).toEqual(['y.ts']);
    const patches = await buildPendingPatchesForThread('t-solo');
    expect(patches).toHaveLength(1);
    expect(patches[0].relPath).toBe('y.ts');
  });

  it('命令前未脏、命令后新脏（clean→dirty）且无人认领：以命令前状态（不存在）为基线登记', async () => {
    const { beforeState, afterState } = makeDirtyState('n.ts', null, 'B-newly-dirty');
    stubDiskContent('B-newly-dirty');
    await recordShellWorkspaceSnapshots('t-new', '/ws', beforeState, afterState);

    expect(listSnapshotPaths('t-new')).toEqual(['n.ts']);
  });

  it('其他线程登记的工作区根不同（多工作区同仓）：按绝对路径比对仍归属并行会话', async () => {
    // info 并行会话根在子目录：同一物理文件在两侧工作区的相对路径不同（x.ts vs p/x.ts），绝对路径同指一个文件
    stubDiskContent('B-parallel-written');
    await registerSnapshotBeforeWrite('t-other-ws', 'x.ts', '/ws/p');
    expect(listSnapshotPaths('t-other-ws')).toEqual(['x.ts']);

    const { beforeState, afterState } = makeDirtyState(
      'p/x.ts',
      'A-before',
      'B-parallel-written',
    );
    stubDiskContent('B-parallel-written');
    await recordShellWorkspaceSnapshots('t-self-ws', '/ws', beforeState, afterState);

    expect(listSnapshotPaths('t-self-ws')).toEqual([]);
    expect(listSnapshotPaths('t-other-ws')).toEqual(['x.ts']);
  });

  it('并发登记不同线程：合并写盘后各线程快照均可读回', async () => {
    stubDiskContent('base');
    await Promise.all([
      registerSnapshotBeforeWrite('t-batch-a', 'a.ts'),
      registerSnapshotBeforeWrite('t-batch-b', 'b.ts'),
    ]);
    expect(listSnapshotPaths('t-batch-a')).toEqual(['a.ts']);
    expect(listSnapshotPaths('t-batch-b')).toEqual(['b.ts']);
  });

  it('命令后脏集已含文件内容时复用已读 buffer，不再重复读盘', async () => {
    readFileMock.mockReset();
    const { beforeState, afterState } = makeDirtyState('buffer.ts', 'A-before', 'B-command-changed');
    await recordShellWorkspaceSnapshots('t-buffer', '/ws', beforeState, afterState);

    expect(readFileMock).not.toHaveBeenCalled();
    expect(listSnapshotPaths('t-buffer')).toEqual(['buffer.ts']);
  });

  it('win32 平台：路径大小写不一致仍判定归属并行会话', async () => {
    Object.defineProperty(process, 'platform', { value: 'win32', configurable: true });

    // info 并行会话登记的绝对路径大小写与本会话解析结果不同（win32 盘符/目录大小写不敏感）
    stubDiskContent('B-parallel-written');
    await registerSnapshotBeforeWrite('t-other-case', 'src/X.ts', 'D:/ws');
    expect(listSnapshotPaths('t-other-case')).toEqual(['src/X.ts']);

    const { beforeState, afterState } = makeDirtyState(
      'src/X.ts',
      'A-before',
      'B-parallel-written',
    );
    stubDiskContent('B-parallel-written');
    await recordShellWorkspaceSnapshots('t-self-case', 'd:/ws', beforeState, afterState);

    expect(listSnapshotPaths('t-self-case')).toEqual([]);
  });

  it('shell 快照路径过滤：生成目录/二进制扩展名跳过，普通源码纳入', () => {
    expect(shouldSnapshotShellPath('src/app.ts')).toBe(true);
    expect(shouldSnapshotShellPath('docs/readme.md')).toBe(true);
    expect(shouldSnapshotShellPath('node_modules/pkg/index.js')).toBe(false);
    expect(shouldSnapshotShellPath('dist/main.js')).toBe(false);
    expect(shouldSnapshotShellPath('web/dist/bundle.js')).toBe(false);
    expect(shouldSnapshotShellPath('assets/logo.png')).toBe(false);
    expect(shouldSnapshotShellPath('package-lock.json')).toBe(false);
    expect(shouldSnapshotShellPath('.git/HEAD')).toBe(false);
  });
});
