/**
 * @jest-environment node
 */
// info WorkspaceFileGuard 测试 — 验证工作区文件访问守卫

import * as fs from 'fs/promises';
import * as path from 'path';
import * as os from 'os';
import { resolveWorkspaceFile } from '../WorkspaceFileGuard';

describe('WorkspaceFileGuard', () => {
  let tmpDir: string;

  beforeEach(async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ws-test-'));
  });

  afterEach(async () => {
    await fs.rm(tmpDir, { recursive: true, force: true });
  });

  test('读取工作区内的文件', async () => {
    const filePath = path.join(tmpDir, 'test.txt');
    await fs.writeFile(filePath, 'hello world');
    const result = await resolveWorkspaceFile(tmpDir, 'test.txt');
    expect(result.filename).toBe('test.txt');
    expect(result.size).toBe(11);
  });

  test('返回 base64 编码的数据', async () => {
    const filePath = path.join(tmpDir, 'data.bin');
    const content = Buffer.from([0x00, 0x01, 0x02, 0x03]);
    await fs.writeFile(filePath, content);
    const result = await resolveWorkspaceFile(tmpDir, 'data.bin');
    expect(result.data).toBe(content.toString('base64'));
    expect(result.media_type).toBe('application/octet-stream');
  });

  test('拒绝路径穿越', async () => {
    await expect(
      resolveWorkspaceFile(tmpDir, '../etc/passwd'),
    ).rejects.toThrow('文件访问被拒绝');
  });

  test('拒绝不存在的文件', async () => {
    await expect(
      resolveWorkspaceFile(tmpDir, 'nonexistent.txt'),
    ).rejects.toThrow('文件不存在');
  });

  test('正确推断 MIME 类型', async () => {
    const filePath = path.join(tmpDir, 'photo.png');
    await fs.writeFile(filePath, 'fake png');
    const result = await resolveWorkspaceFile(tmpDir, 'photo.png');
    expect(result.media_type).toBe('image/png');
  });

  test('未知扩展名使用默认 MIME 类型', async () => {
    const filePath = path.join(tmpDir, 'file.xyz');
    await fs.writeFile(filePath, 'unknown type');
    const result = await resolveWorkspaceFile(tmpDir, 'file.xyz');
    expect(result.media_type).toBe('application/octet-stream');
  });
});