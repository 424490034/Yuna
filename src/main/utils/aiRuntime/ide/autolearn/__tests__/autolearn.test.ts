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
  resetAutolearnSkillRefreshThrottle,
  runAutolearnAfterStop,
} from '../autolearnService';
import { setSkillRediscoveryHook } from '../../chat/ideSkillRediscovery';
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
      path.join(root, '.yuna', 'managed-skills', result.skillSlug ?? '', 'SKILL.md'),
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

describe('runAutolearnAfterStop 技能刷新', () => {
  beforeEach(() => {
    clearAutolearnWarnings();
  });

  /** 构造达到阈值的停轮快照 */
  const makeSnapshot = (root: string, threadId: string, assistantText = '已完成'): {
    workspaceRoot: string;
    threadId: string;
    userText: string;
    assistantText: string;
    toolNames: string[];
    toolCallCount: number;
  } => ({
    workspaceRoot: root,
    threadId,
    userText: '实现导出功能',
    assistantText,
    toolNames: ['write_file'],
    toolCallCount: 1,
  });

  it('受管技能写入后触发会话技能刷新', async () => {
    const root = await makeWorkspace();
    const refresh = jest.fn(async () => undefined);
    const result = await runAutolearnAfterStop({
      snapshot: makeSnapshot(root, 'r1'),
      settings: { enabled: true, minToolCalls: 1 },
      refreshSkills: refresh,
      nowMs: 10_000,
    });
    expect(result.ok).toBe(true);
    expect(result.skillSlug).toBeTruthy();
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it('节流期内不重复刷新，超过间隔后再次刷新', async () => {
    const root = await makeWorkspace();
    const refresh = jest.fn(async () => undefined);
    const settings = { enabled: true, minToolCalls: 1 };
    await runAutolearnAfterStop({
      snapshot: makeSnapshot(root, 'r2', '已完成'),
      settings,
      refreshSkills: refresh,
      nowMs: 10_000,
    });
    await runAutolearnAfterStop({
      snapshot: makeSnapshot(root, 'r3', '已完成并通过测试'),
      settings,
      refreshSkills: refresh,
      nowMs: 12_000,
    });
    expect(refresh).toHaveBeenCalledTimes(1);
    await runAutolearnAfterStop({
      snapshot: makeSnapshot(root, 'r4', '已完成并通过全部测试'),
      settings,
      refreshSkills: refresh,
      nowMs: 20_000,
    });
    expect(refresh).toHaveBeenCalledTimes(2);
  });

  it('新技能刷新后下一轮技能清单可见', async () => {
    const root = await makeWorkspace();
    // info 刷新回调重读技能库，模拟会话在下一轮装配时拿到最新清单
    let visible: string[] = await listManagedSkillSlugs(root);
    const refresh = jest.fn(async () => {
      visible = await listManagedSkillSlugs(root);
    });
    const result = await runAutolearnAfterStop({
      snapshot: makeSnapshot(root, 'r6'),
      settings: { enabled: true, minToolCalls: 1 },
      refreshSkills: refresh,
      nowMs: 10_000,
    });
    expect(result.skillChanged).toBe(true);
    expect(visible).toContain(result.skillSlug);
    // info 下一轮即使不再学习，刷新后的清单仍然可用
    const next = await runAutolearnAfterStop({
      snapshot: makeSnapshot(root, 'r7'),
      settings: { enabled: false, minToolCalls: 1 },
      refreshSkills: refresh,
      nowMs: 20_000,
    });
    expect(next.skipped).toBe('disabled');
    expect(visible).toContain(result.skillSlug);
  });

  it('未注入刷新回调时使用进程重发现钩子，新技能下一轮可用', async () => {
    const root = await makeWorkspace();
    resetAutolearnSkillRefreshThrottle();
    let visible: string[] = await listManagedSkillSlugs(root);
    const hook = jest.fn(async () => {
      visible = await listManagedSkillSlugs(root);
      return [];
    });
    setSkillRediscoveryHook(hook);
    try {
      const result = await runAutolearnAfterStop({
        snapshot: makeSnapshot(root, 'r6-hook'),
        settings: { enabled: true, minToolCalls: 1 },
        nowMs: 50_000,
      });
      expect(result.skillSlug).toBeTruthy();
      expect(hook).toHaveBeenCalledTimes(1);
      expect(visible).toContain(result.skillSlug);
    } finally {
      setSkillRediscoveryHook(undefined);
      resetAutolearnSkillRefreshThrottle();
    }
  });

  it('受管技能内容无变化时不触发刷新', async () => {
    const root = await makeWorkspace();
    const refresh = jest.fn(async () => undefined);
    const settings = { enabled: true, minToolCalls: 1 };
    const first = await runAutolearnAfterStop({
      snapshot: makeSnapshot(root, 'r8', '已完成'),
      settings,
      refreshSkills: refresh,
      nowMs: 10_000,
    });
    // info 超出节流间隔但内容一致：仍视为无文件变化，不刷新
    const second = await runAutolearnAfterStop({
      snapshot: makeSnapshot(root, 'r9', '已完成'),
      settings,
      refreshSkills: refresh,
      nowMs: 30_000,
    });
    expect(first.skillChanged).toBe(true);
    expect(second.skillChanged).toBe(false);
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it('技能刷新失败保留写入结果并产生可见告警', async () => {
    const root = await makeWorkspace();
    const refresh = jest.fn(async () => {
      throw new Error('discovery failed');
    });
    const result = await runAutolearnAfterStop({
      snapshot: makeSnapshot(root, 'r5'),
      settings: { enabled: true, minToolCalls: 1 },
      refreshSkills: refresh,
      nowMs: 10_000,
    });
    expect(result.memoryWritten).toBe(true);
    expect(result.skillSlug).toBeTruthy();
    expect(result.ok).toBe(false);
    expect(result.warning).toContain('刷新失败');
    expect(getAutolearnWarnings().length).toBeGreaterThan(0);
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
    expect(first.changed).toBe(true);
    expect(second.changed).toBe(false);
  });

  it('内容变化时返回 changed，供上层刷新技能清单', async () => {
    const root = await makeWorkspace();
    const draft = {
      slug: 'auto-learn-demo',
      name: '演示',
      description: '演示技能',
      body: '## 步骤\n\n1. 打开',
    };
    await writeManagedSkill({ workspaceRoot: root, draft });
    const changed = await writeManagedSkill({
      workspaceRoot: root,
      draft: { ...draft, body: '## 步骤\n\n1. 打开\n2. 保存' },
    });
    expect(changed.changed).toBe(true);
  });
});
