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
  type ShellGitDirtyState,
} from '../agentSnapshotService';

const readFileMock = fs.readFile as unknown as jest.Mock;
const readRootMock = readIdeWorkspaceRoot as unknown as jest.Mock;
const writeSyncMock = writeTextFileAtomicSync as unknown as jest.Mock;

/** 让 fs.readFile 返回指定文本（utf8 buffer）；null 表示文件不存在（ENOENT） */
function stubDisk(text: string | null): void {
  if (text === null) {
    readFileMock.mockRejectedValue(Object.assign(new Error('ENOENT'), { code: 'ENOENT' }));
    return;
  }
  readFileMock.mockResolvedValue(Buffer.from(text, 'utf8'));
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
    // info 全局根与传入根不同源：写盘必须落在传入根下，证明按调用方根解析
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

/** 构造 shell 对账用的脏状态（内容缓存直给，绕开真实 git 捕获） */
function makeDirtyState(
  wsRel: string,
  before: string | null,
  after: string | null,
): { beforeState: ShellGitDirtyState; afterState: ShellGitDirtyState } {
  const build = (content: string | null): ShellGitDirtyState => ({
    topLevel: '/ws',
    entries: [{ repoRel: wsRel, wsRel }],
    contentByWsPath: new Map([[wsRel, content]]),
    encodingByWsPath: new Map(),
  });
  return { beforeState: build(before), afterState: build(after) };
}

describe('agentSnapshotService shell 对账跨会话归属排除', () => {
  beforeEach(() => {
    clearIdeAgentSnapshotStore();
    readRootMock.mockReturnValue('/ws');
    readFileMock.mockReset();
    writeSyncMock.mockReset();
  });

  it('其他会话已登记（写前同步登记）的文件：本会话 shell 对账跳过，归属并行会话', async () => {
    // info 并行会话先经文件工具写前登记（现实链路中该登记先于内容变化落场）
    stubDisk('other baseline');
    await registerSnapshotBeforeWrite('t-parallel', 'x.ts');
    expect(listSnapshotPaths('t-parallel')).toEqual(['x.ts']);

    // info 本会话命令窗口内该文件被并行会话改写：对账不得抢登记
    const { beforeState, afterState } = makeDirtyState(
      'x.ts',
      'other baseline',
      'parallel wrote',
    );
    stubDisk('parallel wrote');
    await recordShellWorkspaceSnapshots('t-self', '/ws', beforeState, afterState);

    expect(listSnapshotPaths('t-self')).toEqual([]);
    // info 并行会话自身的登记不受影响
    expect(listSnapshotPaths('t-parallel')).toEqual(['x.ts']);
  });

  it('无人认领的窗口内变化文件：照常登记进本会话（单会话语义回归）', async () => {
    const { beforeState, afterState } = makeDirtyState('y.ts', 'baseline', 'command changed');
    stubDisk('command changed');
    await recordShellWorkspaceSnapshots('t-solo', '/ws', beforeState, afterState);

    expect(listSnapshotPaths('t-solo')).toEqual(['y.ts']);
  });

  it('本会话已登记的文件：不被归属排除，首写基线保留（去重不覆盖）', async () => {
    stubDisk('self baseline');
    await registerSnapshotBeforeWrite('t-self-owned', 'z.ts');

    // info 本会话命令（如格式化器）继续改写同一文件：对账仍走首写为准的去重路径
    const { beforeState, afterState } = makeDirtyState(
      'z.ts',
      'self baseline',
      'formatter output',
    );
    stubDisk('formatter output');
    await recordShellWorkspaceSnapshots('t-self-owned', '/ws', beforeState, afterState);

    expect(listSnapshotPaths('t-self-owned')).toEqual(['z.ts']);
    const patches = await buildPendingPatchesForThread('t-self-owned');
    expect(patches).toHaveLength(1);
    expect(patches[0].relPath).toBe('z.ts');
  });
});