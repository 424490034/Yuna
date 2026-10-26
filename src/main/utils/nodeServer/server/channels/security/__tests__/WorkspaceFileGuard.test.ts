/**
 * @jest-environment node
 */
// info WorkspaceFileGuard 测试 — 验证工作区文件访问守卫

import * as fs from 'fs/promises';
import * as path from 'path';
import * as os from 'os';
import {
  guardChannelToolFileAccess,
  isWorkspaceFileTool,
  resolveWorkspaceFile,
  resolveWorkspaceToolRoots,
} from '../WorkspaceFileGuard';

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

// info 渠道文件工具读写边界守卫
describe('WorkspaceFileGuard 渠道工具路径守卫', () => {
  let tmpDir: string;

  beforeEach(async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ws-guard-'));
  });

  afterEach(async () => {
    await fs.rm(tmpDir, { recursive: true, force: true });
  });

  test('识别文件访问类工具', () => {
    expect(isWorkspaceFileTool('read_file')).toBe(true);
    expect(isWorkspaceFileTool('listDirectory')).toBe(true);
    expect(isWorkspaceFileTool('Bash')).toBe(false);
  });

  test('工作区根归一化用于边界比较', async () => {
    const roots = await resolveWorkspaceToolRoots([tmpDir]);
    expect(roots).toHaveLength(1);
    expect(path.resolve(roots[0])).toBe(path.resolve(tmpDir));
  });

  test('允许读取工作区内文件', async () => {
    const decision = await guardChannelToolFileAccess({
      toolName: 'read_file',
      input: { path: path.join(tmpDir, 'a.txt') },
      workspaceRoots: [tmpDir],
    });
    expect(decision).toEqual({ proceed: true });
  });

  test('拒绝读取工作区外文件', async () => {
    const outsidePath = path.join(tmpDir, '..', 'outside.txt');
    const decision = await guardChannelToolFileAccess({
      toolName: 'read_file',
      input: { path: outsidePath },
      workspaceRoots: [tmpDir],
    });
    expect(decision.proceed).toBe(false);
    if (!decision.proceed) {
      expect(decision.rejectionMessage).toContain('路径越界');
    }
  });

  test('允许写入工作区内尚不存在的文件', async () => {
    const decision = await guardChannelToolFileAccess({
      toolName: 'write_file',
      input: { path: path.join(tmpDir, 'new', 'a.txt') },
      workspaceRoots: [tmpDir],
    });
    expect(decision).toEqual({ proceed: true });
  });

  test('拒绝写盘绝对路径逃逸', async () => {
    const outsidePath = path.join(tmpDir, '..', 'escape.txt');
    const decision = await guardChannelToolFileAccess({
      toolName: 'write_file',
      input: { path: outsidePath },
      workspaceRoots: [tmpDir],
    });
    expect(decision.proceed).toBe(false);
  });

  test('允许列工作区内目录', async () => {
    const decision = await guardChannelToolFileAccess({
      toolName: 'listDirectory',
      input: { path: tmpDir },
      workspaceRoots: [tmpDir],
    });
    expect(decision).toEqual({ proceed: true });
  });

  test('拒绝移动操作的越界目标', async () => {
    const decision = await guardChannelToolFileAccess({
      toolName: 'movePath',
      input: {
        source: path.join(tmpDir, 'a.txt'),
        destination: path.join(tmpDir, '..', 'b.txt'),
      },
      workspaceRoots: [tmpDir],
    });
    expect(decision.proceed).toBe(false);
  });

  test('非文件工具直接放行', async () => {
    const decision = await guardChannelToolFileAccess({
      toolName: 'WebSearch',
      input: { query: 'test' },
      workspaceRoots: [tmpDir],
    });
    expect(decision).toEqual({ proceed: true });
  });

  test('文件工具未提供路径时放行', async () => {
    const decision = await guardChannelToolFileAccess({
      toolName: 'Glob',
      input: { pattern: '**/*.ts' },
      workspaceRoots: [tmpDir],
    });
    expect(decision).toEqual({ proceed: true });
  });
});
describe('WorkspaceFileGuard · shell 与空根目录', () => {
  let tmpDir: string;

  beforeEach(async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ws-shell-'));
  });

  afterEach(async () => {
    await fs.rm(tmpDir, { recursive: true, force: true });
  });

  test('未配置工作目录时拒绝文件访问', async () => {
    const decision = await guardChannelToolFileAccess({
      toolName: 'read_file',
      input: { path: 'a.txt' },
      workspaceRoots: [],
    });
    expect(decision.proceed).toBe(false);
  });

  test('Bash 越界绝对路径被拦截', async () => {
    const decision = await guardChannelToolFileAccess({
      toolName: 'Bash',
      input: { command: 'cat /etc/passwd' },
      workspaceRoots: [tmpDir],
    });
    expect(decision.proceed).toBe(false);
  });

  test('Bash 工作区内路径放行', async () => {
    const decision = await guardChannelToolFileAccess({
      toolName: 'Bash',
      input: { command: `cat ${path.join(tmpDir, 'a.txt')}` },
      workspaceRoots: [tmpDir],
    });
    expect(decision).toEqual({ proceed: true });
  });
});
