/**
 * autolearn 单测：设置解析、阈值判定、记忆写入、受管技能生成与来源隔离。
 */
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  buildManagedSkillSlug,
  isManagedSkillContent,
  resolveAutolearnSettings,
  shouldRunAutolearn,
} from '../autolearnCore';
import { listManagedSkillSlugs, writeManagedSkill } from '../managedSkills';
import {
  clearAutolearnWarnings,
  getAutolearnWarnings,
  runAutolearnAfterStop,
} from '../autolearnService';
import { MEMORY_DIR } from '../../memory/memdir';

/** 创建临时工作区 */
async function makeWorkspace(): Promise<string> {
  return fs.mkdtemp(path.join(os.tmpdir(), 'yuna-autolearn-'));
}

describe('autolearnCore 设置与阈值', () => {
  it('缺省关闭且阈值回退默认', () => {
    expect(resolveAutolearnSettings(undefined)).toEqual({ enabled: false, minToolCalls: 5 });
    expect(resolveAutolearnSettings({ enabled: 'yes' })).toEqual({ enabled: false, minToolCalls: 5 });
  });

  it('显式开启并夹取非法阈值', () => {
    expect(resolveAutolearnSettings({ enabled: true, minToolCalls: -3 })).toEqual({
      enabled: true,
      minToolCalls: 5,
    });
  });

  it('阈值判定', () => {
    const settings = { enabled: true, minToolCalls: 3 };
    expect(shouldRunAutolearn({ settings, toolCallCount: 2 })).toBe(false);
    expect(shouldRunAutolearn({ settings, toolCallCount: 3 })).toBe(true);
    expect(shouldRunAutolearn({ settings: { ...settings, enabled: false }, toolCallCount: 9 })).toBe(false);
  });

  it('中文标题仍产出安全 slug', () => {
    expect(buildManagedSkillSlug('修复登录流程')).toMatch(/^auto-learn-[a-z0-9]+$/);
  });
});

describe('runAutolearnAfterStop', () => {
  beforeEach(() => {
    clearAutolearnWarnings();
  });

  it('关闭时零副作用', async () => {
    const root = await makeWorkspace();
    const result = await runAutolearnAfterStop({
      snapshot: {
        workspaceRoot: root,
        threadId: 't1',
        userText: '实现导出功能',
        assistantText: '已完成',
        toolNames: ['read_file', 'write_file'],
        toolCallCount: 4,
      },
      settings: { enabled: false, minToolCalls: 1 },
    });
    expect(result.skipped).toBe('disabled');
    await expect(fs.readdir(path.join(root, MEMORY_DIR))).rejects.toBeTruthy();
  });

  it('达到阈值时写入记忆并生成受管技能', async () => {
    const root = await makeWorkspace();
    const result = await runAutolearnAfterStop({
      snapshot: {
        workspaceRoot: root,
        threadId: 't2',
        userText: '实现导出功能',
        assistantText: '已新增导出命令并通过测试',
        toolNames: ['read_file', 'write_file', 'run_command'],
        toolCallCount: 3,
      },
      settings: { enabled: true, minToolCalls: 3 },
    });
    expect(result.ok).toBe(true);
    expect(result.memoryWritten).toBe(true);
    expect(result.skillSlug).toBeTruthy();
    const memoryEntry = await fs.readFile(path.join(root, MEMORY_DIR, 'MEMORY.md'), 'utf8');
    expect(memoryEntry).toContain('会话经验');
    const managed = await listManagedSkillSlugs(root);
    expect(managed).toContain(result.skillSlug);
    const raw = await fs.readFile(
      path.join(root, '.yuna', 'skills', result.skillSlug ?? '', 'SKILL.md'),
      'utf8',
    );
    expect(isManagedSkillContent(raw)).toBe(true);
    expect(raw).toContain('managed: true');
  });

  it('低于阈值跳过且不写盘', async () => {
    const root = await makeWorkspace();
    const result = await runAutolearnAfterStop({
      snapshot: {
        workspaceRoot: root,
        threadId: 't3',
        userText: '问候',
        assistantText: '你好',
        toolNames: [],
        toolCallCount: 1,
      },
      settings: { enabled: true, minToolCalls: 5 },
    });
    expect(result.skipped).toBe('below-threshold');
    expect(await listManagedSkillSlugs(root)).toEqual([]);
  });

  it('受管技能拒绝覆盖用户手写技能并产生可见告警', async () => {
    const root = await makeWorkspace();
    await fs.mkdir(path.join(root, '.yuna', 'skills', 'auto-learn-manual'), { recursive: true });
    await fs.writeFile(
      path.join(root, '.yuna', 'skills', 'auto-learn-manual', 'SKILL.md'),
      '---\nname: 手写\n---\n\n用户内容\n',
      'utf8',
    );
    const slug = buildManagedSkillSlug('手动主题');
    await fs.mkdir(path.join(root, '.yuna', 'skills', slug), { recursive: true });
    await fs.writeFile(
      path.join(root, '.yuna', 'skills', slug, 'SKILL.md'),
      '---\nname: 手写同名\n---\n\n用户内容\n',
      'utf8',
    );
    const result = await runAutolearnAfterStop({
      snapshot: {
        workspaceRoot: root,
        threadId: 't4',
        userText: '手动主题',
        assistantText: '完成',
        toolNames: ['read_file'],
        toolCallCount: 1,
      },
      settings: { enabled: true, minToolCalls: 1 },
    });
    expect(result.ok).toBe(false);
    expect(result.warning).toContain('拒绝覆盖');
    expect(getAutolearnWarnings().length).toBeGreaterThan(0);
    const raw = await fs.readFile(
      path.join(root, '.yuna', 'skills', slug, 'SKILL.md'),
      'utf8',
    );
    expect(raw).toContain('用户内容');
  });
});

describe('writeManagedSkill', () => {
  it('重复写入受管技能为更新而非报错', async () => {
    const root = await makeWorkspace();
    const draft = {
      slug: 'auto-learn-demo',
      name: '演示',
      description: '演示技能',
      body: '## 步骤\n\n1. 打开',
    };
    const first = await writeManagedSkill({ workspaceRoot: root, draft });
    const second = await writeManagedSkill({ workspaceRoot: root, draft });
    expect(first.updated).toBe(false);
    expect(second.updated).toBe(true);
  });
});
