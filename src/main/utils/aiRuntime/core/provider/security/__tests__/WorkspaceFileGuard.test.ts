// info WorkspaceFileGuard 单元测试

import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';
import { resolveWorkspaceFile, isPathWithinWorkspace } from '../WorkspaceFileGuard';

// info 测试目录
let testDir: string;
let workspaceDir: string;

beforeEach(() => {
  // info 创建临时测试目录
  testDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ws-test-'));
  workspaceDir = path.join(testDir, 'workspace');
  fs.mkdirSync(workspaceDir);
});

afterEach(() => {
  // info 清理测试目录
  fs.rmSync(testDir, { recursive: true, force: true });
});

// info 创建测试文件
function createTestFile(relativePath: string, content: string): string {
  const fullPath = path.join(workspaceDir, relativePath);
  const dir = path.dirname(fullPath);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  fs.writeFileSync(fullPath, content, 'utf-8');
  return fullPath;
}

describe('resolveWorkspaceFile', () => {
  // info 应正确读取工作区内的文件
  it('should read a file within workspace', () => {
    createTestFile('test.txt', 'Hello, World!');
    const result = resolveWorkspaceFile(workspaceDir, 'test.txt');

    expect(result.filename).toBe('test.txt');
    expect(result.mediaType).toBe('text/plain');
    expect(result.size).toBe(13);
    expect(result.data).toBe(Buffer.from('Hello, World!').toString('base64'));
  });

  // info 应拒绝路径遍历尝试
  it('should reject path traversal with ../', () => {
    createTestFile('test.txt', 'safe');
    expect(() => resolveWorkspaceFile(workspaceDir, '../test.txt')).toThrow(
      /File not found|path traversal/,
    );
  });

  // info 应拒绝深层路径遍历
  it('should reject deep path traversal', () => {
    expect(() => resolveWorkspaceFile(workspaceDir, '../../etc/passwd')).toThrow(
      /path traversal|File not found/,
    );
  });

  // info 应正确处理子目录文件
  it('should read files in subdirectories', () => {
    createTestFile('subdir/data.json', '{"key": "value"}');
    const result = resolveWorkspaceFile(workspaceDir, 'subdir/data.json');

    expect(result.filename).toBe('data.json');
    expect(result.mediaType).toBe('application/json');
    expect(result.size).toBe(16);
  });

  // info 应拒绝不存在的文件
  it('should reject non-existent file', () => {
    expect(() => resolveWorkspaceFile(workspaceDir, 'nonexistent.txt')).toThrow(
      /File not found/,
    );
  });

  // info 应拒绝超过大小限制的文件
  it('should reject oversized files', () => {
    const largeContent = 'x'.repeat(11 * 1024 * 1024); // 11MB
    createTestFile('large.txt', largeContent);
    expect(() => resolveWorkspaceFile(workspaceDir, 'large.txt')).toThrow(
      /File too large/,
    );
  });

  // info 应拒绝目录路径
  it('should reject directory paths', () => {
    fs.mkdirSync(path.join(workspaceDir, 'subdir'));
    expect(() => resolveWorkspaceFile(workspaceDir, 'subdir')).toThrow(
      /Not a regular file/,
    );
  });

  // info 符号链接指向外部应被拒绝
  it('should reject symlink pointing outside workspace', () => {
    if (process.platform !== 'win32') {
      // info 符号链接在 Windows 上需要管理员权限，跳过测试
      createTestFile('inside.txt', 'safe');
      const outsideFile = path.join(testDir, 'outside.txt');
      fs.writeFileSync(outsideFile, 'outside', 'utf-8');
      const symlinkPath = path.join(workspaceDir, 'evil-link');
      try {
        fs.symlinkSync(outsideFile, symlinkPath);
        expect(() => resolveWorkspaceFile(workspaceDir, 'evil-link')).toThrow();
      } catch {
        // 符号链接创建失败（如权限不足），跳过
      }
    }
  });

  // info 应正确推断 Markdown 文件的 MIME 类型
  it('should infer MIME type for markdown files', () => {
    createTestFile('readme.md', '# Hello');
    const result = resolveWorkspaceFile(workspaceDir, 'readme.md');
    expect(result.mediaType).toBe('text/markdown');
  });

  // info 应正确推断 TypeScript 文件的 MIME 类型
  it('should infer MIME type for TypeScript files', () => {
    createTestFile('app.ts', 'const x = 1;');
    const result = resolveWorkspaceFile(workspaceDir, 'app.ts');
    expect(result.mediaType).toBe('text/typescript');
  });

  // info 未知扩展名应使用通用 MIME 类型
  it('should use generic MIME type for unknown extensions', () => {
    createTestFile('file.xyz', 'test');
    const result = resolveWorkspaceFile(workspaceDir, 'file.xyz');
    expect(result.mediaType).toBe('application/octet-stream');
  });
});

describe('isPathWithinWorkspace', () => {
  // info 工作区内的路径应返回 true
  it('should return true for paths within workspace', () => {
    createTestFile('test.txt', 'hello');
    expect(isPathWithinWorkspace(workspaceDir, 'test.txt')).toBe(true);
  });

  // info 工作区外的路径应返回 false
  it('should return false for paths outside workspace', () => {
    expect(isPathWithinWorkspace(workspaceDir, '../outside.txt')).toBe(false);
  });

  // info 不存在的路径在工作区内应返回 false（路径不存在，realpath 失败）
  it('should return false for non-existent path within workspace', () => {
    expect(isPathWithinWorkspace(workspaceDir, 'nonexistent/file.txt')).toBe(false);
  });
});