/**
 * @jest-environment node
 */
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { NasFiles } from '../platform/nas/files';
import { isTrustedNasListener } from '../platform/nas/listener';
import type { NasFileAccess, NasIdentity } from '../platform/nas/types';

/** 测试身份 */
const user: NasIdentity = {
  platform: 'fnos',
  userId: '1001',
  username: 'alice',
  administrator: false,
};

describe('NAS 文件访问安全边界', () => {
  let base = '';
  let root = '';
  let outside = '';
  let files: NasFiles;

  beforeEach(async () => {
    base = await mkdtemp(path.join(os.tmpdir(), 'yuna-nas-files-'));
    root = path.join(base, 'downloads');
    outside = path.join(base, 'outside');
    await mkdir(root, { recursive: true });
    await mkdir(outside, { recursive: true });
    const access: NasFileAccess = {
      platform: 'fnos',
      async authorizedRoots() {
        return [root];
      },
      async checkAccess() {
        return true;
      },
    };
    files = new NasFiles(access);
  });

  afterEach(async () => {
    await rm(base, { recursive: true, force: true });
  });

  it('拒绝包含相对片段的路径', async () => {
    await expect(
      files.authorizeExisting(user, `${root}${path.sep}..`, 'readable'),
    ).rejects.toMatchObject({ code: 'INVALID_NAS_PATH' });
  });

  it('拒绝授权根目录之外的路径', async () => {
    await writeFile(path.join(outside, 'secret.txt'), 'secret');
    await expect(
      files.authorizeExisting(
        user,
        path.join(outside, 'secret.txt'),
        'readable',
      ),
    ).rejects.toMatchObject({ code: 'NAS_PATH_OUTSIDE_ROOTS' });
  });

  it('拒绝符号链接目录穿越', async () => {
    await symlink(outside, path.join(root, 'jump'), 'junction');
    await expect(
      files.authorizeExisting(user, path.join(root, 'jump'), 'readable'),
    ).rejects.toMatchObject({ code: 'NAS_SYMLINK_NOT_ALLOWED' });
  });

  it('浏览目录时跳过符号链接', async () => {
    await writeFile(path.join(root, 'ok.txt'), 'ok');
    await mkdir(path.join(root, 'sub'));
    await symlink(outside, path.join(root, 'jump'), 'junction');
    const entries = await files.browse(user, root);
    expect(entries.map((entry) => entry.name)).toEqual(['ok.txt', 'sub']);
    expect(entries.find((entry) => entry.name === 'sub')?.directory).toBe(true);
  });

  it('目录创建限制在授权根目录内', async () => {
    await expect(
      files.prepareDirectory(user, path.join(root, '..', 'escape')),
    ).rejects.toMatchObject({ code: 'NAS_PATH_OUTSIDE_ROOTS' });
    await expect(
      files.prepareDirectory(user, path.join(root, 'nested', 'target')),
    ).resolves.toBe(path.join(root, 'nested', 'target'));
  });

  it('删除拒绝符号链接并允许普通文件与空目录', async () => {
    await writeFile(path.join(root, 'ok.txt'), 'ok');
    await mkdir(path.join(root, 'empty'));
    await symlink(outside, path.join(root, 'jump'), 'junction');
    await expect(
      files.remove(user, path.join(root, 'jump')),
    ).rejects.toMatchObject({ code: 'NAS_SYMLINK_NOT_ALLOWED' });
    await expect(files.remove(user, path.join(root, 'ok.txt'))).resolves.toBe(
      undefined,
    );
    await expect(files.remove(user, path.join(root, 'empty'))).resolves.toBe(
      undefined,
    );
  });

  it('任务输出校验区分存在与缺失文件', async () => {
    const existing = path.join(root, 'done.bin');
    await writeFile(existing, 'data');
    const report = await files.authorizeTaskOutputs(
      user,
      {
        gid: '0123456789abcdef',
        dir: root,
        files: [existing, path.join(root, 'missing.bin')],
      },
      'readable',
    );
    expect(report.authorized).toEqual([root, existing]);
    expect(report.missing).toEqual([path.join(root, 'missing.bin')]);
  });

  it('受信监听要求 Unix 套接字且无 TCP 对端', () => {
    const socketPath = path.join(base, 'app.sock');
    expect(
      isTrustedNasListener(
        { method: 'GET', headers: {}, serverAddress: socketPath },
        socketPath,
      ),
    ).toBe(true);
    expect(
      isTrustedNasListener(
        {
          method: 'GET',
          headers: {},
          serverAddress: socketPath,
          remoteAddress: '127.0.0.1',
        },
        socketPath,
      ),
    ).toBe(false);
    expect(
      isTrustedNasListener(
        { method: 'GET', headers: {}, serverAddress: socketPath },
        path.join(base, 'other.sock'),
      ),
    ).toBe(false);
  });
});
