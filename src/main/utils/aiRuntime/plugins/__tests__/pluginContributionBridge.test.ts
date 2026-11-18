/**
 * @jest-environment node
 */
// info pluginContributionBridge 单元测试：目录扫描回退在新链路等价生效（7.4 保留清单）
// info P12：贡献优先级低于原生目录（extension root 贡献 provider 优先级 90 < native 100）
// info P13：无 manifest 目录插件仍按约定目录被收集（显式声明 → 约定目录回退）
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { getPluginSettings } from '../pluginContributionBridge';

// info 临时目录
let tmpRoot: string;

beforeEach(() => {
  tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'yuna-plugin-bridge-'));
});

afterEach(() => {
  fs.rmSync(tmpRoot, { recursive: true, force: true });
});

describe('贡献点优先级与扫描回退（P12/P13 等价判据）', () => {
  test('贡献优先级常量低于原生（extension 贡献 90 < native 100，不遮蔽原生配置）', async () => {
    const { PLUGIN_CONTRIBUTION_PRIORITY, NATIVE_CAPABILITY_PRIORITY } = await import('../pluginContributionBridge');
    expect(PLUGIN_CONTRIBUTION_PRIORITY).toBe(90);
    expect(NATIVE_CAPABILITY_PRIORITY).toBe(100);
    expect(PLUGIN_CONTRIBUTION_PRIORITY < NATIVE_CAPABILITY_PRIORITY).toBe(true);
  });

  test('无 manifest 目录插件按约定目录被扫描收集（回退语义保留）', async () => {
    const { collectDirectoryPluginContributions } = await import('../pluginContributionBridge');
    // info 无任何 manifest 声明的目录插件：skills/commands/agents 全靠约定目录
    const pluginDir = path.join(tmpRoot, 'plain-plugin');
    fs.mkdirSync(path.join(pluginDir, 'skills', 'my-skill'), { recursive: true });
    fs.writeFileSync(path.join(pluginDir, 'skills', 'my-skill', 'SKILL.md'), '---\nname: my-skill\n---\nbody', 'utf8');
    fs.mkdirSync(path.join(pluginDir, 'commands'), { recursive: true });
    fs.writeFileSync(path.join(pluginDir, 'commands', 'hello.md'), '---\ndescription: say hi\n---\nhi {{args}}', 'utf8');
    const contributions = collectDirectoryPluginContributions({ root: tmpRoot, scope: 'user' });
    expect(contributions).toHaveLength(1);
    expect(contributions[0].skills.map((s) => s.slug)).toEqual(['my-skill']);
    expect(contributions[0].commands.map((c) => c.slash)).toEqual(['hello']);
  });

  test('显式声明优先于约定目录（声明存在时不再回退）', async () => {
    const { collectDirectoryPluginContributions } = await import('../pluginContributionBridge');
    const pluginDir = path.join(tmpRoot, 'declared-plugin');
    fs.mkdirSync(path.join(pluginDir, 'custom-skills', 'alpha'), { recursive: true });
    fs.writeFileSync(path.join(pluginDir, 'custom-skills', 'alpha', 'SKILL.md'), '---\nname: alpha\n---\nbody', 'utf8');
    fs.mkdirSync(path.join(pluginDir, 'skills', 'beta'), { recursive: true });
    fs.writeFileSync(path.join(pluginDir, 'skills', 'beta', 'SKILL.md'), '---\nname: beta\n---\nbody', 'utf8');
    fs.writeFileSync(
      path.join(pluginDir, 'plugin.json'),
      JSON.stringify({ name: 'declared', skills: ['custom-skills'] }),
      'utf8',
    );
    const contributions = collectDirectoryPluginContributions({ root: tmpRoot, scope: 'user' });
    const slugs = contributions.flatMap((c) => c.skills.map((s) => s.slug));
    expect(slugs).toEqual(['alpha']);
  });

  test('单目录扫描失败不拖垮整体（损坏子目录降级跳过）', async () => {
    const { collectDirectoryPluginContributions } = await import('../pluginContributionBridge');
    const goodDir = path.join(tmpRoot, 'good-plugin');
    fs.mkdirSync(path.join(goodDir, 'skills', 'ok'), { recursive: true });
    fs.writeFileSync(path.join(goodDir, 'skills', 'ok', 'SKILL.md'), '---\nname: ok\n---\nbody', 'utf8');
    // info 损坏清单插件：解析失败降级为空集合
    const badDir = path.join(tmpRoot, 'bad-plugin');
    fs.mkdirSync(badDir, { recursive: true });
    fs.writeFileSync(path.join(badDir, 'plugin.json'), '{broken', 'utf8');
    const contributions = collectDirectoryPluginContributions({ root: tmpRoot, scope: 'user' });
    expect(contributions.map((c) => c.pluginName)).toEqual(['good-plugin']);
  });

  test('agents 约定目录回退收集（.md 文件逐个读取）', async () => {
    const { collectDirectoryPluginContributions } = await import('../pluginContributionBridge');
    const pluginDir = path.join(tmpRoot, 'agent-plugin');
    fs.mkdirSync(path.join(pluginDir, 'agents'), { recursive: true });
    fs.writeFileSync(path.join(pluginDir, 'agents', 'reviewer.md'), '---\nname: reviewer\n---\nreview body', 'utf8');
    const contributions = collectDirectoryPluginContributions({ root: tmpRoot, scope: 'project' });
    expect(contributions).toHaveLength(1);
    const agentSlugs = contributions[0].skills.filter((s) => s.pluginSourceKind === 'agent').map((s) => s.slug);
    expect(agentSlugs).toEqual(['reviewer']);
    expect(contributions[0].scope).toBe('project');
  });
});

describe('getPluginSettings 设置合并（global ∪ project，project 胜）', () => {
  test('全局 lockfile settings 与项目 overrides settings 合并且 project 优先', async () => {
    const { loadProjectOverrides, readPluginRuntimeConfig, writePluginRuntimeConfig } = await import(
      '../pluginContributionBridge'
    );
    const runtimeRoot = path.join(tmpRoot, 'runtime');
    fs.mkdirSync(runtimeRoot, { recursive: true });
    await writePluginRuntimeConfig(path.join(runtimeRoot, 'omp-plugins.lock.json'), {
      plugins: {},
      settings: { demo: { timeout: 30, token: 'global-secret' } },
    });
    const workspace = path.join(tmpRoot, 'ws');
    fs.mkdirSync(path.join(workspace, '.omp'), { recursive: true });
    fs.writeFileSync(
      path.join(workspace, '.omp', 'plugin-overrides.json'),
      JSON.stringify({ settings: { demo: { timeout: 60 } } }),
      'utf8',
    );
    const settings = await getPluginSettings({
      pluginName: 'demo',
      runtimeRoot,
      workspaceRoot: workspace,
    });
    expect(settings).toEqual({ timeout: 60, token: 'global-secret' });
    // info 底层读取入口导出等价（复用 pluginRegistry 归一化读取）
    const lock = await readPluginRuntimeConfig(runtimeRoot);
    expect(lock.settings.demo.token).toBe('global-secret');
    expect(await loadProjectOverrides(workspace)).toEqual({ settings: { demo: { timeout: 60 } } });
  });

  test('pi 旧布局目录覆盖兼容（.pi/plugin-overrides.json 可读）', async () => {
    const { loadProjectOverrides } = await import('../pluginContributionBridge');
    const workspace = path.join(tmpRoot, 'ws-pi');
    fs.mkdirSync(path.join(workspace, '.pi'), { recursive: true });
    fs.writeFileSync(
      path.join(workspace, '.pi', 'plugin-overrides.json'),
      JSON.stringify({ disabled: ['old-plugin'] }),
      'utf8',
    );
    expect(await loadProjectOverrides(workspace)).toEqual({ disabled: ['old-plugin'] });
  });

  test('损坏 overrides 文件按缺失降级且不抛错', async () => {
    const { loadProjectOverrides } = await import('../pluginContributionBridge');
    const workspace = path.join(tmpRoot, 'ws-broken');
    fs.mkdirSync(path.join(workspace, '.omp'), { recursive: true });
    fs.writeFileSync(path.join(workspace, '.omp', 'plugin-overrides.json'), '{broken', 'utf8');
    expect(await loadProjectOverrides(workspace)).toEqual({});
  });
});
