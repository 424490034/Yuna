/**
 * 窗口工作区根规范化测试：realpath 去重（联接/大小写别名）与多根 folder 去重。
 */

import './helpers/messagePortPolyfill';

// info 隔离 workspaceSnapshot 的 electron-store 重依赖（与既有窗口根测试相同 mock 面）
jest.mock('../../../../aiRuntime/ide/chat/ideChatService', () => ({
  ATTACHMENT_RELPATH_PREFIX: '.yuna/attachments/',
  getAttachmentDir: jest.fn(() => '/tmp/ws-winroots-canonical-attachments'),
}));

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { StoreStorageKey } from '../../../../../consts';
import {
  readWorkspaceSnapshotV2,
  workspaceStore,
  writeWorkspaceSnapshotV2,
} from '../workspaceSnapshot';
import { buildFoldersForWindowRoot } from '../workspaceWindowRoots';
import {
  clearWindowRootsForTest,
  findWindowRootByPath,
  registerWindowRoot,
  registerWindowRootIfVacant,
} from '../workspaceWindowRoots';

/** 规范身份键（与快照同构） */
function folderIdentityOf(root: string): string {
  return `folder:${path.resolve(root).replace(/\\/g, '/').toLowerCase()}`;
}

afterEach(() => {
  clearWindowRootsForTest();
});

afterAll(() => {
  workspaceStore.delete(StoreStorageKey.IdeYunaWorkspaceStore);
});

describe('窗口根 realpath 去重', () => {
  it('尾分隔符/相对写法归一后仍视为同根（幂等）', () => {
    registerWindowRoot('win-a', 'D:/work/proj-a');
    expect(registerWindowRootIfVacant('win-a', 'D:\\work\\proj-a\\')).toBe('idempotent');
  });

  it('Windows 大小写别名视为同根（幂等）', () => {
    if (process.platform !== 'win32') {
      return;
    }
    registerWindowRoot('win-b', 'D:/Work/Proj-B');
    expect(registerWindowRootIfVacant('win-b', 'd:/work/proj-b')).toBe('idempotent');
  });

  it('联接别名按 realpath 命中持有窗口', () => {
    if (process.platform !== 'win32') {
      return;
    }
    const base = fs.mkdtempSync(path.join(os.tmpdir(), 'ws-winroots-canon-'));
    try {
      const real = path.join(base, 'real');
      const link = path.join(base, 'link');
      fs.mkdirSync(real);
      try {
        fs.symlinkSync(real, link, 'junction');
      } catch {
        return;
      }
      registerWindowRoot('win-link', real);
      expect(findWindowRootByPath(link)).toBe('win-link');
    } finally {
      fs.rmSync(base, { recursive: true, force: true });
    }
  });
});

describe('多根 folder 去重', () => {
  it('重复参考根（尾分隔/重复项）合并为一条', () => {
    const root = path.resolve('D:/work/proj-main');
    const ref = path.resolve('D:/work/proj-ref');
    writeWorkspaceSnapshotV2({
      root,
      recents: [],
      untitledConfigPath: null,
      refsByProject: { [folderIdentityOf(root)]: [ref, `${ref}${path.sep}`, ref] },
    });
    const folders = buildFoldersForWindowRoot(readWorkspaceSnapshotV2(), root);
    expect(folders.map((folder) => folder.kind)).toEqual(['main', 'reference']);
    expect(folders[1].absPath).toBe(path.normalize(ref));
  });

  it('参考根与主根为同一目录（大小写别名）时不重复挂载', () => {
    const root = path.resolve('D:/work/proj-same');
    writeWorkspaceSnapshotV2({
      root,
      recents: [],
      untitledConfigPath: null,
      refsByProject: { [folderIdentityOf(root)]: [root.toUpperCase()] },
    });
    const folders = buildFoldersForWindowRoot(readWorkspaceSnapshotV2(), root);
    if (process.platform === 'win32') {
      expect(folders).toHaveLength(1);
    } else {
      expect(folders.length).toBeGreaterThanOrEqual(1);
    }
  });
});
