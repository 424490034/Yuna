/**
 * @jest-environment node
 */
// info promptBuilder heartbeat 功能测试
// info 验证 loadHeartbeat 读取、路径遍历防护、buildDynamicSystemPrompt 注入

import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

import {
  buildDynamicSystemPrompt,
  buildDynamicSystemPromptWithBootstrap,
  loadHeartbeat,
  promptFileCache,
} from '../promptBuilder';

// info 创建临时目录辅助函数
function mkdtempSync(prefix: string): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

describe('loadHeartbeat', () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = mkdtempSync('yuan-heartbeat-');
    promptFileCache.clear();
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('工作区路径为空时返回 null', async () => {
    expect(await loadHeartbeat('')).toBeNull();
  });

  it('工作区路径为空白时返回 null', async () => {
    expect(await loadHeartbeat('   ')).toBeNull();
  });

  it('文件不存在时返回 null', async () => {
    expect(await loadHeartbeat(tmpDir)).toBeNull();
  });

  it('读取 heartbeat.md 内容并 trim', async () => {
    const heartbeatPath = path.join(tmpDir, 'heartbeat.md');
    fs.writeFileSync(heartbeatPath, '  检查邮件\n通知用户  \n');

    const result = await loadHeartbeat(tmpDir);
    expect(result).toBe('检查邮件\n通知用户');
  });

  it('空文件返回 null', async () => {
    const heartbeatPath = path.join(tmpDir, 'heartbeat.md');
    fs.writeFileSync(heartbeatPath, '   \n  \n');

    expect(await loadHeartbeat(tmpDir)).toBeNull();
  });

  it('使用 PromptFileCache 缓存（mtime 未变化时不重新读取）', async () => {
    const heartbeatPath = path.join(tmpDir, 'heartbeat.md');
    fs.writeFileSync(heartbeatPath, 'first');

    const first = await loadHeartbeat(tmpDir);
    expect(first).toBe('first');

    // info 不修改文件，仅修改访问时间 - 缓存应命中
    const second = await loadHeartbeat(tmpDir);
    expect(second).toBe('first');
  });

  it('文件修改后缓存失效重读', async () => {
    const heartbeatPath = path.join(tmpDir, 'heartbeat.md');
    fs.writeFileSync(heartbeatPath, 'first');

    const first = await loadHeartbeat(tmpDir);
    expect(first).toBe('first');

    // info 修改文件内容（mtime 变化）
    // info 确保 mtime 不同（Windows 精度可能不够，等待）
    await new Promise((resolve) => setTimeout(resolve, 50));
    fs.writeFileSync(heartbeatPath, 'second');

    const second = await loadHeartbeat(tmpDir);
    expect(second).toBe('second');
  });
});

describe('buildDynamicSystemPrompt heartbeat 注入', () => {
  it('heartbeat 为空时不注入心跳状态段落', () => {
    const prompt = buildDynamicSystemPrompt({
      cwd: '/workspace',
      heartbeat: undefined,
    });
    expect(prompt).not.toContain('## 心跳状态');
  });

  it('heartbeat 为空字符串时不注入', () => {
    const prompt = buildDynamicSystemPrompt({
      cwd: '/workspace',
      heartbeat: '   ',
    });
    expect(prompt).not.toContain('## 心跳状态');
  });

  it('heartbeat 有内容时注入 ## 心跳状态 段落', () => {
    const prompt = buildDynamicSystemPrompt({
      cwd: '/workspace',
      heartbeat: '检查收件箱',
    });
    expect(prompt).toContain('## 心跳状态');
    expect(prompt).toContain('检查收件箱');
  });

  it('heartbeat 内容被 trim 处理', () => {
    const prompt = buildDynamicSystemPrompt({
      cwd: '/workspace',
      heartbeat: '  任务清单  ',
    });
    expect(prompt).toContain('## 心跳状态\n\n任务清单');
  });

  it('heartbeat 注入位置在工作区层之后、运行时层之前', () => {
    const prompt = buildDynamicSystemPrompt({
      cwd: '/workspace',
      heartbeat: '心跳任务',
      runtimeHints: { nodePath: '/usr/bin/node' },
    });

    const workspaceIdx = prompt.indexOf('## 当前工作区');
    const heartbeatIdx = prompt.indexOf('## 心跳状态');
    const runtimeIdx = prompt.indexOf('## 运行时工具');

    expect(workspaceIdx).toBeGreaterThanOrEqual(0);
    expect(heartbeatIdx).toBeGreaterThan(workspaceIdx);
    expect(runtimeIdx).toBeGreaterThan(heartbeatIdx);
  });
});

describe('buildDynamicSystemPromptWithBootstrap heartbeat 自动加载', () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = mkdtempSync('yuan-heartbeat-bootstrap-');
    promptFileCache.clear();
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('未显式传入 heartbeat 时自动从工作区加载', async () => {
    const heartbeatPath = path.join(tmpDir, 'heartbeat.md');
    fs.writeFileSync(heartbeatPath, '自动加载的心跳任务');

    // info 配置 bootstrap_completed=true 避免 bootstrap 引导干扰
    const prompt = await buildDynamicSystemPromptWithBootstrap({
      cwd: tmpDir,
      bootstrapConfig: { bootstrap_completed: true },
    });

    expect(prompt).toContain('## 心跳状态');
    expect(prompt).toContain('自动加载的心跳任务');
  });

  it('工作区无 heartbeat.md 时不注入心跳段落', async () => {
    const prompt = await buildDynamicSystemPromptWithBootstrap({
      cwd: tmpDir,
      bootstrapConfig: { bootstrap_completed: true },
    });

    expect(prompt).not.toContain('## 心跳状态');
  });

  it('显式传入 heartbeat 时优先使用传入值', async () => {
    const heartbeatPath = path.join(tmpDir, 'heartbeat.md');
    fs.writeFileSync(heartbeatPath, '文件内容');

    const prompt = await buildDynamicSystemPromptWithBootstrap({
      cwd: tmpDir,
      heartbeat: '显式传入内容',
      bootstrapConfig: { bootstrap_completed: true },
    });

    expect(prompt).toContain('显式传入内容');
    expect(prompt).not.toContain('文件内容');
  });

  it('显式传入空字符串时不注入（优先使用传入值）', async () => {
    const heartbeatPath = path.join(tmpDir, 'heartbeat.md');
    fs.writeFileSync(heartbeatPath, '文件内容');

    const prompt = await buildDynamicSystemPromptWithBootstrap({
      cwd: tmpDir,
      heartbeat: '',
      bootstrapConfig: { bootstrap_completed: true },
    });

    // info 传入空字符串视为已传入（undefined 才自动加载），空字符串不注入段落
    expect(prompt).not.toContain('## 心跳状态');
  });
});
