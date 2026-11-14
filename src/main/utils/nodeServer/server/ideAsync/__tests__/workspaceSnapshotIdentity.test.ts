/**
 * workspaceSnapshotIdentity 单测 — 身份键纯函数与参考记忆读取。
 *
 * 覆盖：三形态身份键识别、主根提取、清单文件优先/store 回退、终端 cwd 解析。
 */

import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  clearWorkspaceSnapshotStore,
  folderIdentityOf,
  isWorkspaceIdentityKey,
  mainRootOfIdentity,
  readRefsForIdentityWithFile,
  resolveTerminalCwd,
  writeWorkspaceSnapshotV2,
} from '../workspaceSnapshot';
import { WORKSPACE_REFS_FILE_REL, writeWorkspaceRefsFile } from '../workspaceRefsFile';

// info 用例共享的临时主项目根
let mainRoot = '';

beforeAll(async () => {
  mainRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'ws-id-core-'));
});

afterAll(async () => {
  await fs.rm(mainRoot, { recursive: true, force: true });
});

beforeEach(() => {
  clearWorkspaceSnapshotStore();
});

describe('身份键纯函数', () => {
  it('isWorkspaceIdentityKey：三形态前缀识别，裸路径不识别', () => {
    expect(isWorkspaceIdentityKey('folder:d:/work/a')).toBe(true);
    expect(isWorkspaceIdentityKey('untitled:c:/u/workspaces/1.yuna-workspace')).toBe(true);
    expect(isWorkspaceIdentityKey('file:d:/saved/team.yuna-workspace')).toBe(true);
    expect(isWorkspaceIdentityKey('D:/work/a')).toBe(false);
    expect(isWorkspaceIdentityKey('')).toBe(false);
  });

  it('mainRootOfIdentity：folder 身份提取主根，其余形态与空根返回 null', () => {
    expect(mainRootOfIdentity('folder:d:/work/a')).toBe('d:/work/a');
    expect(mainRootOfIdentity('folder:')).toBeNull();
    expect(mainRootOfIdentity('file:d:/saved/team.yuna-workspace')).toBeNull();
    expect(mainRootOfIdentity('untitled:c:/u/workspaces/1.yuna-workspace')).toBeNull();
  });
});

describe('readRefsForIdentityWithFile 参考记忆读取', () => {
  it('folder 身份：仓库内清单文件优先于 store 记忆', async () => {
    await writeWorkspaceRefsFile(mainRoot, ['D:/code/file-ref']);
    const identity = folderIdentityOf(mainRoot);
    const snapshot = {
      root: mainRoot,
      recents: [],
      refsByProject: { [identity]: ['D:/code/store-ref'] },
      untitledConfigPath: null,
    };
    expect(readRefsForIdentityWithFile(snapshot, identity)).toEqual(['D:/code/file-ref']);
  });

  it('folder 身份：清单文件缺失时回退 store 记忆', async () => {
    await fs.rm(path.join(mainRoot, WORKSPACE_REFS_FILE_REL), { force: true });
    const identity = folderIdentityOf(mainRoot);
    const snapshot = {
      root: mainRoot,
      recents: [],
      refsByProject: { [identity]: ['D:/code/store-ref'] },
      untitledConfigPath: null,
    };
    expect(readRefsForIdentityWithFile(snapshot, identity)).toEqual(['D:/code/store-ref']);
  });

  it('untitled 身份：恒走 store 记忆，不读清单文件', () => {
    const identity = 'untitled:c:/userdata/workspaces/1.yuna-workspace';
    const snapshot = {
      root: 'D:/work/main',
      recents: [],
      refsByProject: { [identity]: ['D:/code/untitled-ref'] },
      untitledConfigPath: 'C:/userData/workspaces/1.yuna-workspace',
    };
    expect(readRefsForIdentityWithFile(snapshot, identity)).toEqual(['D:/code/untitled-ref']);
    expect(readRefsForIdentityWithFile(snapshot, 'file:d:/saved/x.yuna-workspace')).toEqual([]);
  });
});

describe('resolveTerminalCwd 终端 cwd 解析', () => {
  it('空值缺省主根；相对路径拼接主根；绝对路径直通', () => {
    writeWorkspaceSnapshotV2({
      root: mainRoot,
      recents: [],
      refsByProject: {},
      untitledConfigPath: null,
    });
    expect(resolveTerminalCwd('')).toBe(mainRoot);
    expect(resolveTerminalCwd('src')).toBe(path.join(mainRoot, 'src'));
    expect(resolveTerminalCwd('D:/abs/path')).toBe('D:/abs/path');
  });

  it('未挂载：空值返回 null，相对路径保持原值', () => {
    writeWorkspaceSnapshotV2({
      root: null,
      recents: [],
      refsByProject: {},
      untitledConfigPath: null,
    });
    expect(resolveTerminalCwd('')).toBeNull();
    expect(resolveTerminalCwd('src')).toBe('src');
  });
});
