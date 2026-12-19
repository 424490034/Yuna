/**
 * workspaceMediaRpc 测试 — 媒体预览 token 的路径解析口径。
 *
 * 覆盖：yuna 附件虚拟前缀（实体在 userData/yuna-ide-attachments）可直接签发 token、
 * 越界与缺失诚实失败、工作区普通图片仍按工作区根解析（回归）。
 */

import './helpers/messagePortPolyfill';

// info electron app.getPath 由测试持有可变 userData（附件目录解析走该值）
let mockUserData = '';
jest.mock('electron', () => ({
  app: { getPath: jest.fn(() => mockUserData) },
  dialog: { showOpenDialog: jest.fn() },
}));
// info 窗口查找与媒体签发无关：替身隔离原生窗口依赖
jest.mock('../../../../routerWin/ide/yunaAppWindow', () => ({
  getYunaWindowById: jest.fn(() => null),
  getYunaWindowSurfaceById: jest.fn(() => null),
}));

import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { mediaHandlers } from '../workspaceMediaRpc';
import {
  resolveChannelTarget,
  resolveWorkspaceOrAttachmentAbs,
  type WorkspaceRpcCtx,
} from '../workspaceRpcShared';
import { YUNA_IDE_ATTACHMENT_PREFIX } from '../yunaImageAttachmentCore';

/** 1x1 PNG（最小合法图片字节） */
const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);

/** 附件存储目录名（userData 下，与实现同口径语义） */
const ATTACHMENT_DIR_NAME = 'yuna-ide-attachments';

let userDataDir = '';
let workspaceDir = '';

/** 构造调用上下文（单参数对象，缺省主项目） */
function buildCtx(rel: string, rootKey = 'main'): WorkspaceRpcCtx {
  return {
    action: 'workspace:mediaToken',
    args: [{ rel, rootKey }],
    yunaWinId: 'win-test',
    root: workspaceDir,
    folders: [{ rootKey: 'main', absPath: workspaceDir, name: 'ws', kind: 'main' }],
    winRootEntry: undefined,
    snapshot: { root: workspaceDir } as never,
  };
}

/** 调用媒体 token 处理器 */
async function callMediaToken(rel: string) {
  const handler = mediaHandlers['workspace:mediaToken'];
  if (!handler) {
    throw new Error('handler missing');
  }
  return handler(buildCtx(rel)) as Promise<Record<string, unknown>>;
}

beforeEach(async () => {
  userDataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'yuna-media-rpc-user-'));
  workspaceDir = await fs.mkdtemp(path.join(os.tmpdir(), 'yuna-media-rpc-ws-'));
  mockUserData = userDataDir;
});

afterEach(async () => {
  await fs.rm(userDataDir, { recursive: true, force: true });
  await fs.rm(workspaceDir, { recursive: true, force: true });
});

describe('workspace:mediaToken', () => {
  it('yuna 附件虚拟路径签发 token（实体在 userData 附件目录）', async () => {
    const attachDir = path.join(userDataDir, ATTACHMENT_DIR_NAME);
    await fs.mkdir(attachDir, { recursive: true });
    await fs.writeFile(path.join(attachDir, '1-abc-shot.png'), TINY_PNG);

    const result = await callMediaToken(`${YUNA_IDE_ATTACHMENT_PREFIX}1-abc-shot.png`);

    expect(result.ok).toBe(true);
    expect(typeof result.token).toBe('string');
    expect(result.mime).toBe('image/png');
  });

  it('附件虚拟路径越界与缺失诚实失败', async () => {
    const traversal = await callMediaToken(`${YUNA_IDE_ATTACHMENT_PREFIX}../escape.png`);
    expect(traversal.ok).toBe(false);

    const missing = await callMediaToken(`${YUNA_IDE_ATTACHMENT_PREFIX}not-exist.png`);
    expect(missing.ok).toBe(false);
    expect(missing.error).toBe('not-found');
  });

  it('工作区普通图片仍按工作区根解析（回归）', async () => {
    await fs.writeFile(path.join(workspaceDir, 'photo.png'), TINY_PNG);

    const result = await callMediaToken('photo.png');

    expect(result.ok).toBe(true);
    expect(result.mime).toBe('image/png');
  });
});

describe('resolveChannelTarget 虚拟附件路径', () => {
  it('附件虚拟路径解析到 userData 附件目录（读取通道可读）', () => {
    const folders = [{ rootKey: 'main', absPath: workspaceDir, name: 'ws', kind: 'main' as const }];

    const target = resolveChannelTarget(folders, 'main', `${YUNA_IDE_ATTACHMENT_PREFIX}1-abc-shot.png`);

    expect(target?.abs).toBe(path.join(userDataDir, ATTACHMENT_DIR_NAME, '1-abc-shot.png'));
  });

  it('附件虚拟路径越界引用仍落在工作区内（不逃逸到附件目录之外）', () => {
    const folders = [{ rootKey: 'main', absPath: workspaceDir, name: 'ws', kind: 'main' as const }];

    const target = resolveChannelTarget(folders, 'main', `${YUNA_IDE_ATTACHMENT_PREFIX}../escape.png`);

    expect(target?.abs.startsWith(workspaceDir)).toBe(true);
  });
});

describe('resolveWorkspaceOrAttachmentAbs 系统级动作路径', () => {
  it('附件虚拟路径命中 userData 附件目录，普通相对路径回落工作区根', () => {
    expect(resolveWorkspaceOrAttachmentAbs(workspaceDir, `${YUNA_IDE_ATTACHMENT_PREFIX}a.png`)).toBe(
      path.join(userDataDir, ATTACHMENT_DIR_NAME, 'a.png'),
    );
    expect(resolveWorkspaceOrAttachmentAbs(workspaceDir, 'src/a.ts')).toBe(
      path.join(workspaceDir, 'src', 'a.ts'),
    );
  });

  it('越界相对路径被拒绝', () => {
    expect(resolveWorkspaceOrAttachmentAbs(workspaceDir, '../outside.txt')).toBeNull();
  });
});
