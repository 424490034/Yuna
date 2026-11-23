/**
 * @jest-environment node
 */
// info 上传目标目录解析测试：当前子目录、根目录兼容、路径越界与目录缺失

import { mkdtemp, mkdir, realpath, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import {
  resolveUploadDestination,
  UploadDestinationError,
} from '../resolveUploadDestination';

describe('resolveUploadDestination', () => {
  let root = '';

  beforeEach(async () => {
    root = await mkdtemp(path.join(os.tmpdir(), 'yuna-upload-dest-'));
    await mkdir(path.join(root, 'sub'), { recursive: true });
    await mkdir(path.join(root, '子目录'), { recursive: true });
  });

  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  it('未传 baseUrl 时上传到共享根目录', () => {
    expect(
      resolveUploadDestination({
        rootDirectory: root,
        uploadRoutePrefix: '/abc-upload',
      }),
    ).toBe(path.resolve(root));
  });

  it('上传到当前子目录', async () => {
    const destination = resolveUploadDestination({
      rootDirectory: root,
      uploadRoutePrefix: '/abc-upload',
      baseUrl: '/abc/sub/',
    });

    expect(destination).toBe(path.join(path.resolve(root), 'sub'));
    expect(await realpath(destination)).toBe(await realpath(path.join(root, 'sub')));
  });

  it('支持 URL 编码的中文子目录', () => {
    const destination = resolveUploadDestination({
      rootDirectory: root,
      uploadRoutePrefix: '/abc-upload',
      baseUrl: `/abc/${encodeURIComponent('子目录')}`,
    });

    expect(destination).toBe(path.join(path.resolve(root), '子目录'));
  });

  it('baseUrl 为共享根目录时上传到根目录', () => {
    expect(
      resolveUploadDestination({
        rootDirectory: root,
        uploadRoutePrefix: '/abc-upload',
        baseUrl: '/abc/',
      }),
    ).toBe(path.resolve(root));
  });

  it('拒绝共享根目录之外的路径', () => {
    expect(() =>
      resolveUploadDestination({
        rootDirectory: root,
        uploadRoutePrefix: '/abc-upload',
        baseUrl: '/other/sub/',
      }),
    ).toThrow(UploadDestinationError);
    expect(() =>
      resolveUploadDestination({
        rootDirectory: root,
        uploadRoutePrefix: '/abc-upload',
        baseUrl: '/abc/../other/',
      }),
    ).toThrow(UploadDestinationError);
  });

  it('拒绝不存在的子目录', () => {
    expect(() =>
      resolveUploadDestination({
        rootDirectory: root,
        uploadRoutePrefix: '/abc-upload',
        baseUrl: '/abc/missing/',
      }),
    ).toThrow(UploadDestinationError);
  });
});
