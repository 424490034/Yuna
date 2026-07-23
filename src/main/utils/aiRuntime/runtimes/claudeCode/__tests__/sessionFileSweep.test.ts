/**
 * @jest-environment node
 */
// info 会话文件清理模块单元测试
// info 验证孤儿 session 文件的扫描与清理逻辑
// info 使用 os.tmpdir() 创建临时目录，测试文件年龄过滤与 dryRun 模式

// info Mock 外部依赖（logger 在主进程中依赖 electron，需隔离）
jest.mock('../../../../logger', () => ({
  aiLogger: {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
  },
}));

// info 引入文件系统与路径工具
import { mkdir, writeFile, rm } from 'fs/promises';
import { existsSync } from 'fs';
import os from 'os';
import path from 'path';

// info 引入被测模块
import {
  encodeProjectDirName,
  sweepClaudeSessionFiles,
} from '../sessionFileSweep';

// info 25 小时对应的毫秒数（超过默认 24 小时最小年龄保护）
const TWENTY_FIVE_HOURS_MS = 25 * 60 * 60 * 1000;

// info 测试组：encodeProjectDirName 工作目录编码
describe('sessionFileSweep - encodeProjectDirName 工作目录编码', () => {
  // info 测试用例：非字母数字字符替换为 '-'
  it('将路径分隔符等非字母数字字符替换为 -', () => {
    // info 执行编码
    const result = encodeProjectDirName('/home/user/project');
    // info 断言所有斜杠替换为 -
    expect(result).toBe('-home-user-project');
  });

  // info 测试用例：Windows 路径编码
  it('Windows 风格路径编码正确', () => {
    // info 执行编码
    const result = encodeProjectDirName('C:\\Users\\test\\project');
    // info 断言冒号和反斜杠均替换为 -
    expect(result).toBe('C--Users-test-project');
  });

  // info 测试用例：纯字母数字路径保持不变
  it('纯字母数字路径保持不变', () => {
    // info 执行编码
    const result = encodeProjectDirName('abc123');
    // info 断言结果与输入一致
    expect(result).toBe('abc123');
  });
});

// info 测试组：sweepClaudeSessionFiles 清理逻辑
describe('sessionFileSweep - sweepClaudeSessionFiles 清理逻辑', () => {
  // info 测试根目录（每个用例独立创建与清理）
  let testRoot: string;

  // info 每个测试用例前创建临时目录
  beforeEach(async () => {
    // info 在系统临时目录下创建唯一子目录
    testRoot = path.join(os.tmpdir(), `sweep-test-${Date.now()}-${Math.random().toString(36).slice(2)}`);
    await mkdir(testRoot, { recursive: true });
  });

  // info 每个测试用例后清理临时目录
  afterEach(async () => {
    // info 递归删除测试根目录
    await rm(testRoot, { recursive: true, force: true });
  });

  // info 测试用例：旧文件被清理、新文件保留
  it('超过最小年龄的文件被清理，新文件保留', async () => {
    // info 创建 projects 子目录
    const projectsDir = path.join(testRoot, 'projects');
    await mkdir(projectsDir, { recursive: true });

    // info 创建 session-env 子目录
    const sessionEnvDir = path.join(testRoot, 'session-env');
    await mkdir(sessionEnvDir, { recursive: true });

    // info 写入旧文件（mtime 设为 25 小时前）
    const oldFile = path.join(projectsDir, 'old-session.json');
    const twentyFiveHoursAgo = Date.now() - TWENTY_FIVE_HOURS_MS;
    await writeFile(oldFile, 'old');
    // info 通过 utimes 设置旧文件的访问与修改时间
    const { utimes } = await import('fs/promises');
    const oldTimeSec = twentyFiveHoursAgo / 1000;
    await utimes(oldFile, oldTimeSec, oldTimeSec);

    // info 写入新文件（mtime 为当前时间）
    const newFile = path.join(sessionEnvDir, 'new-session.json');
    await writeFile(newFile, 'new');

    // info 执行清理（minAgeMs 使用默认值 24 小时）
    const sweptCount = await sweepClaudeSessionFiles(testRoot);

    // info 断言清理了 1 个文件
    expect(sweptCount).toBe(1);
    // info 断言旧文件已被删除
    expect(existsSync(oldFile)).toBe(false);
    // info 断言新文件保留
    expect(existsSync(newFile)).toBe(true);
  });

  // info 测试用例：dryRun 模式不实际删除文件
  it('dryRun 模式不实际删除文件', async () => {
    // info 创建 projects 子目录
    const projectsDir = path.join(testRoot, 'projects');
    await mkdir(projectsDir, { recursive: true });

    // info 写入旧文件（mtime 设为 25 小时前）
    const oldFile = path.join(projectsDir, 'old-session.json');
    const twentyFiveHoursAgo = Date.now() - TWENTY_FIVE_HOURS_MS;
    await writeFile(oldFile, 'old');
    const { utimes } = await import('fs/promises');
    const oldTimeSec = twentyFiveHoursAgo / 1000;
    await utimes(oldFile, oldTimeSec, oldTimeSec);

    // info 执行清理（dryRun 模式）
    const sweptCount = await sweepClaudeSessionFiles(testRoot, { dryRun: true });

    // info 断言计数仍为 1（试运行记录了将清理的文件）
    expect(sweptCount).toBe(1);
    // info 断言旧文件仍然存在（dryRun 不实际删除）
    expect(existsSync(oldFile)).toBe(true);
  });

  // info 测试用例：不存在的目录返回 0
  it('configRoot 不存在时返回 0 且不抛出异常', async () => {
    // info 执行清理（指向不存在的路径）
    const sweptCount = await sweepClaudeSessionFiles(path.join(testRoot, 'non-existent'));

    // info 断言返回 0
    expect(sweptCount).toBe(0);
  });

  // info 测试用例：使用 now 参数控制时间判定
  it('通过 now 参数注入时间戳控制年龄判定', async () => {
    // info 创建 projects 子目录
    const projectsDir = path.join(testRoot, 'projects');
    await mkdir(projectsDir, { recursive: true });

    // info 写入一个"当前"文件
    const file = path.join(projectsDir, 'session.json');
    await writeFile(file, 'data');

    // info 将 now 设置为 25 小时后，使当前文件相对变成"旧文件"
    const futureNow = Date.now() + TWENTY_FIVE_HOURS_MS;

    // info 执行清理（now 推到未来）
    const sweptCount = await sweepClaudeSessionFiles(testRoot, { now: futureNow });

    // info 断言清理了 1 个文件
    expect(sweptCount).toBe(1);
    // info 断言文件已被删除
    expect(existsSync(file)).toBe(false);
  });
});
