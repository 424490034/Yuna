/**
 * agentMemoryCore.test — 子代理 memoryScope 记忆测试
 * 覆盖：三级目录解析、none 返回 null、IO 建目录与 MEMORY.md 读取追加
 */

import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import {
  resolveAgentMemoryDir,
  buildAgentMemoryPrompt,
  ensureAgentMemoryReady,
} from './agentMemoryCore';

describe('resolveAgentMemoryDir', () => {
  const base = { workspaceRoot: '/ws', homeDir: '/home/u', agentName: 'reviewer' };

  it('user 作用域 → 用户级 agent-memory 目录', () => {
    expect(resolveAgentMemoryDir({ ...base, scope: 'user' })).toBe(
      path.join('/home/u', '.yuna', 'agent-memory', 'reviewer'),
    );
  });

  it('project 作用域 → 工作区 agent-memory 目录', () => {
    expect(resolveAgentMemoryDir({ ...base, scope: 'project' })).toBe(
      path.join('/ws', '.yuna', 'agent-memory', 'reviewer'),
    );
  });

  it('local 作用域 → 工作区 agent-memory-local 目录', () => {
    expect(resolveAgentMemoryDir({ ...base, scope: 'local' })).toBe(
      path.join('/ws', '.yuna', 'agent-memory-local', 'reviewer'),
    );
  });

  it('none 作用域 → null', () => {
    expect(resolveAgentMemoryDir({ ...base, scope: 'none' })).toBeNull();
  });
});

describe('buildAgentMemoryPrompt', () => {
  it('空内容返回空串', () => {
    expect(buildAgentMemoryPrompt('', 'reviewer')).toBe('');
    expect(buildAgentMemoryPrompt('   ', 'reviewer')).toBe('');
  });

  it('有内容时构造记忆段落', () => {
    const prompt = buildAgentMemoryPrompt('- 记忆条目', 'reviewer');
    expect(prompt).toContain('reviewer');
    expect(prompt).toContain('记忆条目');
  });
});

describe('ensureAgentMemoryReady（IO）', () => {
  it('建目录并读取既有 MEMORY.md', async () => {
    const ws = await fs.mkdtemp(path.join(os.tmpdir(), 'yuna-agent-mem-'));
    const dir = path.join(ws, '.yuna', 'agent-memory', 'alpha');
    await fs.mkdir(dir, { recursive: true });
    await fs.writeFile(path.join(dir, 'MEMORY.md'), '已有记忆', 'utf8');

    const content = await ensureAgentMemoryReady(dir);
    expect(content).toBe('已有记忆');
  });

  it('无 MEMORY.md 时建目录返回空串', async () => {
    const ws = await fs.mkdtemp(path.join(os.tmpdir(), 'yuna-agent-mem-'));
    const dir = path.join(ws, '.yuna', 'agent-memory', 'beta');

    const content = await ensureAgentMemoryReady(dir);
    expect(content).toBe('');
    // 目录已建立
    const stat = await fs.stat(dir);
    expect(stat.isDirectory()).toBe(true);
  });
});
