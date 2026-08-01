/**
 * @jest-environment node
 */
// info agentDataDirectory 单元测试
// info 覆盖 agentDataDirectoryPath、ensureAgentDataDirectory、createAgentDataDirectory、
// info removeAgentDataDirectory、assertAgentStoragePath、assertAgentDataDirectory

import * as fs from 'node:fs';
import * as fsp from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';

import {
  agentDataDirectoryPath,
  ensureAgentDataDirectory,
  createAgentDataDirectory,
  removeAgentDataDirectory,
  assertAgentStoragePath,
  assertAgentDataDirectory,
} from '../agentDataDirectory';

// info 测试用 Agent ID
const AGENT_ID = '11111111-1111-4111-8111-111111111111';

// info 创建临时目录
function mkdtempSync(prefix: string): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

// info 测试组：agentDataDirectoryPath
describe('agentDataDirectory', () => {
  // info 测试用例：agentDataDirectoryPath 返回正确路径
  describe('agentDataDirectoryPath', () => {
    // info 测试用例：合法 agentId 返回正确路径
    it('合法 agentId 返回正确路径', () => {
      // info 断言路径拼接正确
      const root = '/test/root';
      const result = agentDataDirectoryPath(root, AGENT_ID);
      expect(result).toBe(path.join(root, AGENT_ID));
    });

    // info 测试用例：空字符串 agentId 抛出异常
    it('空字符串 agentId 抛出异常', () => {
      // info 断言空字符串拒绝
      const root = '/test/root';
      expect(() => agentDataDirectoryPath(root, '')).toThrow(/Invalid agent id/);
    });

    // info 测试用例：'.' agentId 抛出异常
    it('「.」agentId 抛出异常', () => {
      // info 断言当前目录拒绝
      const root = '/test/root';
      expect(() => agentDataDirectoryPath(root, '.')).toThrow(/Invalid agent id/);
    });

    // info 测试用例：'..' agentId 抛出异常
    it('「..」agentId 抛出异常', () => {
      // info 断言父目录拒绝
      const root = '/test/root';
      expect(() => agentDataDirectoryPath(root, '..')).toThrow(/Invalid agent id/);
    });

    // info 测试用例：'system' agentId 抛出异常（大小写不敏感）
    it('「system」agentId 抛出异常', () => {
      // info 断言系统保留名拒绝
      const root = '/test/root';
      expect(() => agentDataDirectoryPath(root, 'system')).toThrow(/Invalid agent id/);
      expect(() => agentDataDirectoryPath(root, 'SYSTEM')).toThrow(/Invalid agent id/);
      expect(() => agentDataDirectoryPath(root, 'System')).toThrow(/Invalid agent id/);
    });

    // info 测试用例：包含路径分隔符的 agentId 抛出异常
    it('包含路径分隔符的 agentId 抛出异常', () => {
      // info 断言路径分隔符拒绝
      const root = '/test/root';
      expect(() => agentDataDirectoryPath(root, 'a/b')).toThrow(/Invalid agent id/);
      expect(() => agentDataDirectoryPath(root, 'a\\b')).toThrow(/Invalid agent id/);
    });
  });

  // info 测试组：ensureAgentDataDirectory
  describe('ensureAgentDataDirectory', () => {
    let agentsDataRoot: string;

    // info 每个测试用例前创建临时目录
    beforeEach(() => {
      agentsDataRoot = mkdtempSync('agent-ensure-');
    });

    // info 每个测试用例后清理临时目录
    afterEach(async () => {
      await fsp.rm(agentsDataRoot, { recursive: true, force: true });
    });

    // info 测试用例：创建 SOUL.md 和 USER.md 文件
    it('创建 SOUL.md 和 USER.md 文件', async () => {
      // info 断言确保目录后生成两个文件
      const agentPath = await ensureAgentDataDirectory(agentsDataRoot, AGENT_ID);
      const expectedPath = path.join(agentsDataRoot, AGENT_ID);

      // info 断言返回路径正确
      expect(agentPath).toBe(expectedPath);

      // info 断言 SOUL.md 存在且为空文件
      const soulPath = path.join(agentPath, 'SOUL.md');
      expect(fs.lstatSync(soulPath).isFile()).toBe(true);
      expect(await fsp.readFile(soulPath, 'utf-8')).toBe('');

      // info 断言 USER.md 存在且为空文件
      const userPath = path.join(agentPath, 'USER.md');
      expect(fs.lstatSync(userPath).isFile()).toBe(true);
      expect(await fsp.readFile(userPath, 'utf-8')).toBe('');
    });

    // info 测试用例：创建 memory 子目录
    it('创建 memory 子目录', async () => {
      // info 断言确保目录后生成 memory 子目录
      const agentPath = await ensureAgentDataDirectory(agentsDataRoot, AGENT_ID);
      const memoryPath = path.join(agentPath, 'memory');

      // info 断言 memory 目录存在
      const memoryStat = fs.lstatSync(memoryPath);
      expect(memoryStat.isDirectory()).toBe(true);
    });

    // info 测试用例：createFiles=false 时不创建 SOUL.md 和 USER.md
    it('createFiles=false 时不创建 SOUL.md 和 USER.md', async () => {
      // info 断言不创建文件但仍创建目录和 memory 子目录
      const agentPath = await ensureAgentDataDirectory(agentsDataRoot, AGENT_ID, { createFiles: false });
      const soulPath = path.join(agentPath, 'SOUL.md');
      const userPath = path.join(agentPath, 'USER.md');

      // info 断言 SOUL.md 不存在
      expect(fs.existsSync(soulPath)).toBe(false);
      // info 断言 USER.md 不存在
      expect(fs.existsSync(userPath)).toBe(false);
      // info 断言 memory 仍存在
      expect(fs.existsSync(path.join(agentPath, 'memory'))).toBe(true);
    });

    // info 测试用例：并发创建同一 identity 文件时收敛
    it('并发创建同一 identity 文件时收敛', async () => {
      // info 先创建目录和 memory 子目录模拟部分初始化
      const agentPath = path.join(agentsDataRoot, AGENT_ID);
      await fsp.mkdir(path.join(agentPath, 'memory'), { recursive: true });

      // info 并发调用 ensureAgentDataDirectory
      const results = await Promise.all([
        ensureAgentDataDirectory(agentsDataRoot, AGENT_ID),
        ensureAgentDataDirectory(agentsDataRoot, AGENT_ID),
      ]);

      // info 断言两次调用返回相同路径
      expect(results).toEqual([agentPath, agentPath]);

      // info 断言 SOUL.md 和 USER.md 存在
      expect(fs.lstatSync(path.join(agentPath, 'SOUL.md')).isFile()).toBe(true);
      expect(fs.lstatSync(path.join(agentPath, 'USER.md')).isFile()).toBe(true);
    });
  });

  // info 测试组：createAgentDataDirectory
  describe('createAgentDataDirectory', () => {
    let agentsDataRoot: string;

    // info 每个测试用例前创建临时目录
    beforeEach(() => {
      agentsDataRoot = mkdtempSync('agent-create-');
    });

    // info 每个测试用例后清理临时目录
    afterEach(async () => {
      await fsp.rm(agentsDataRoot, { recursive: true, force: true });
    });

    // info 测试用例：创建新 agent 目录并返回正确路径
    it('创建新 agent 目录并返回正确路径', async () => {
      // info 断言创建成功
      const result = await createAgentDataDirectory(agentsDataRoot, AGENT_ID);
      const agentPath = path.join(agentsDataRoot, AGENT_ID);

      // info 断言返回路径正确
      expect(result).toBe(agentPath);

      // info 断言目录结构完整
      expect(fs.lstatSync(path.join(agentPath, 'SOUL.md')).isFile()).toBe(true);
      expect(fs.lstatSync(path.join(agentPath, 'USER.md')).isFile()).toBe(true);
      expect(fs.lstatSync(path.join(agentPath, 'memory')).isDirectory()).toBe(true);
      expect(await fsp.readFile(path.join(agentPath, 'SOUL.md'), 'utf-8')).toBe('');
    });

    // info 测试用例：重复创建抛出异常
    it('重复创建抛出异常', async () => {
      // info 先创建一次
      await createAgentDataDirectory(agentsDataRoot, AGENT_ID);

      // info 断言第二次创建抛出异常
      await expect(createAgentDataDirectory(agentsDataRoot, AGENT_ID)).rejects.toThrow(/already exists/);
    });

    // info 测试用例：无效 agentId 抛出异常
    it('无效 agentId 抛出异常', async () => {
      // info 断言空字符串 agentId 抛出异常
      await expect(createAgentDataDirectory(agentsDataRoot, '')).rejects.toThrow(/Invalid agent id/);
    });
  });

  // info 测试组：removeAgentDataDirectory
  describe('removeAgentDataDirectory', () => {
    let agentsDataRoot: string;

    // info 每个测试用例前创建临时目录
    beforeEach(() => {
      agentsDataRoot = mkdtempSync('agent-remove-');
    });

    // info 每个测试用例后清理临时目录
    afterEach(async () => {
      await fsp.rm(agentsDataRoot, { recursive: true, force: true });
    });

    // info 测试用例：删除已存在的 agent 目录
    it('删除已存在的 agent 目录', async () => {
      // info 先创建 agent 目录
      await createAgentDataDirectory(agentsDataRoot, AGENT_ID);
      const agentPath = path.join(agentsDataRoot, AGENT_ID);

      // info 断言目录存在
      expect(fs.existsSync(agentPath)).toBe(true);

      // info 删除目录
      await removeAgentDataDirectory(agentsDataRoot, AGENT_ID);

      // info 断言目录已删除
      expect(fs.existsSync(agentPath)).toBe(false);
    });

    // info 测试用例：删除不存在的 agent 目录不报错
    it('删除不存在的 agent 目录不报错', async () => {
      // info 断言删除不存在的目录不会抛出异常
      await expect(removeAgentDataDirectory(agentsDataRoot, 'non-existent')).resolves.toBeUndefined();
    });

    // info 测试用例：无效 agentId 抛出异常
    it('无效 agentId 抛出异常', async () => {
      // info 断言空字符串 agentId 抛出异常
      await expect(removeAgentDataDirectory(agentsDataRoot, '')).rejects.toThrow(/Invalid agent id/);
    });
  });

  // info 测试组：assertAgentStoragePath
  describe('assertAgentStoragePath', () => {
    let agentsDataRoot: string;

    // info 每个测试用例前创建临时目录
    beforeEach(() => {
      agentsDataRoot = mkdtempSync('agent-assert-');
    });

    // info 每个测试用例后清理临时目录
    afterEach(async () => {
      await fsp.rm(agentsDataRoot, { recursive: true, force: true });
    });

    // info 测试用例：合法路径验证通过
    it('根目录内的合法路径验证通过', async () => {
      // info 断言根目录自身验证通过
      await expect(assertAgentStoragePath(agentsDataRoot, agentsDataRoot)).resolves.toBeUndefined();

      // info 在根目录下创建子目录
      const childPath = path.join(agentsDataRoot, 'child');
      await fsp.mkdir(childPath);

      // info 断言子目录路径验证通过
      await expect(assertAgentStoragePath(agentsDataRoot, childPath)).resolves.toBeUndefined();
    });

    // info 测试用例：根目录外的路径抛出异常
    it('根目录外的路径抛出异常', async () => {
      // info 创建外部目录
      const outsideRoot = mkdtempSync('agent-outside-');
      try {
        // info 断言外部路径抛出异常
        await expect(assertAgentStoragePath(agentsDataRoot, outsideRoot)).rejects.toThrow(/escapes/);
      } finally {
        await fsp.rm(outsideRoot, { recursive: true, force: true });
      }
    });

    // info 测试用例：不存在的根目录抛出异常
    it('不存在的根目录抛出异常', async () => {
      // info 创建不存在的路径
      const nonExistentRoot = path.join(agentsDataRoot, 'non-existent');
      // info 断言不存在的根目录抛出异常
      await expect(assertAgentStoragePath(nonExistentRoot, nonExistentRoot)).rejects.toThrow(/storage root/);
    });

    // info 测试用例：路径中包含符号链接抛出异常
    // info Windows 上创建符号链接需要管理员权限，跳过
    const symlinkTest = process.platform === 'win32' ? it.skip : it;
    symlinkTest('路径中包含符号链接抛出异常', async () => {
      // info 创建外部目录
      const outsideRoot = mkdtempSync('agent-link-outside-');
      // info 创建符号链接目标
      const linkTarget = path.join(outsideRoot, 'target');
      await fsp.mkdir(linkTarget);
      // info 创建符号链接
      const linkPath = path.join(agentsDataRoot, 'link');
      await fsp.symlink(linkTarget, linkPath, 'dir');

      try {
        // info 断言符号链接路径抛出异常
        await expect(assertAgentStoragePath(agentsDataRoot, linkPath)).rejects.toThrow(/symbolic link/);
      } finally {
        await fsp.rm(outsideRoot, { recursive: true, force: true });
      }
    });
  });

  // info 测试组：assertAgentDataDirectory
  describe('assertAgentDataDirectory', () => {
    let agentsDataRoot: string;

    // info 每个测试用例前创建临时目录
    beforeEach(() => {
      agentsDataRoot = mkdtempSync('agent-assert-data-');
    });

    // info 每个测试用例后清理临时目录
    afterEach(async () => {
      await fsp.rm(agentsDataRoot, { recursive: true, force: true });
    });

    // info 测试用例：完整目录结构验证通过
    it('完整目录结构验证通过', async () => {
      // info 先创建 agent 目录
      const agentPath = await createAgentDataDirectory(agentsDataRoot, AGENT_ID);

      // info 断言验证通过并返回正确路径
      const result = await assertAgentDataDirectory(agentsDataRoot, AGENT_ID);
      expect(result).toBe(agentPath);
    });

    // info 测试用例：缺少 memory 目录时抛出异常
    it('缺少 memory 目录时抛出异常', async () => {
      // info 先创建 agent 目录但不创建 memory
      const agentPath = path.join(agentsDataRoot, AGENT_ID);
      await fsp.mkdir(agentPath, { recursive: true });
      // info 创建 SOUL.md 和 USER.md
      await fsp.writeFile(path.join(agentPath, 'SOUL.md'), '');
      await fsp.writeFile(path.join(agentPath, 'USER.md'), '');

      // info 断言缺少 memory 时抛出异常
      await expect(assertAgentDataDirectory(agentsDataRoot, AGENT_ID)).rejects.toThrow(/memory/);
    });

    // info 测试用例：不存在的 agent 目录抛出异常
    it('不存在的 agent 目录抛出异常', async () => {
      // info 断言不存在的目录抛出异常
      await expect(assertAgentDataDirectory(agentsDataRoot, 'non-existent')).rejects.toThrow(/must be a real directory/);
    });
  });
});