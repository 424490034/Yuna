/**
 * @jest-environment node
 */
// info pluginRuntimeService / pluginContribution / pluginMarkdown 单元测试
// info 覆盖：frontmatter 解析、120KB 截断、skills/commands/MCP 收集、overrides 门控、mergeAgentWithPluginRuntime
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  applyPluginMcpOverrides,
  getEffectiveMcpServerConfigs,
  getPluginRuntimeState,
  mergeAgentWithPluginRuntime,
  pluginMcpOverridesCacheKey,
} from '../pluginRuntimeService';
import { broadcastToYunaWindows } from '../../../../routerWin/ide/yunaAppWindow';
import { collectAgentItemsFromPaths, collectCommandItems, collectMcpServers, collectSkillItemsFromDir, mergeSkillsBySlug, resolveAgentPaths, resolveContributionPaths } from '../pluginContribution';
import { firstMarkdownHeading, readTextFileSafe, resolvePathWithinRoot, stripSimpleFrontmatter } from '../pluginMarkdown';
import { writeJsonAtomic } from '../pluginFs';
import { disposeCordisContributions, registerCordisSkill } from '../cordis/cordisContributionRegistry';
import { runInPluginScope } from '../cordis/services/cordisServiceHost';
import { activateWorkflow, resetWorkflowActivations } from '../workflow/workflowActivationRegistry';

import {
  invalidateCordisLlmModels,
  setCordisLlmRuntimeSource,
  resetCordisLlmRuntimeSource,
} from '../cordis/cordisLlmModelsRegistry';

// info 仅模拟 IDE 投影来源判定：本文件验证运行态模型聚合过滤内部投影模型
jest.mock('../cordis/services/cordisLlmPiAiBridge', () => ({
  isIdeProjectedProviderId: (providerId: string) => providerId === 'ide-account',
}));

// info mock electron logger 链（app.getPath 由 electron mock 提供）
jest.mock('electron', () => ({
  app: {
    getPath: () => os.tmpdir(),
    getAppPath: () => process.cwd(),
  },
}));

// info 插件运行态广播目标桩：验证 LLM 目录失效时通知 IDE 窗口后台刷新
jest.mock('../../../../routerWin/ide/yunaAppWindow', () => ({
  broadcastToYunaWindows: jest.fn(),
}));

// info 临时目录（每用例独立，规避运行态缓存键冲突）
let tmpRoot: string;
let pluginRoot: string;
let userPluginsRoot: string;

beforeEach(() => {
  tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'yuna-runtime-'));
  userPluginsRoot = path.join(tmpRoot, 'plugins');
  pluginRoot = path.join(userPluginsRoot, 'demo');
  fs.mkdirSync(pluginRoot, { recursive: true });
});

describe('插件运行态事件广播', () => {
  test('LLM 适配器/模型目录失效时通知 IDE 窗口后台刷新', async () => {
    (broadcastToYunaWindows as jest.Mock).mockClear();
    invalidateCordisLlmModels();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(broadcastToYunaWindows).toHaveBeenCalledWith('yuna-shell:pluginRuntimeChanged');
  });
});

afterEach(() => {
  fs.rmSync(tmpRoot, { recursive: true, force: true });
  // info cordis 注册表与激活注册表为进程级单例：逐用例清理防串扰
  disposeCordisContributions();
  resetWorkflowActivations();
});

/** 写插件内文件（自动建目录） */
function writeFile(rel: string, content: string): void {
  const abs = path.join(pluginRoot, rel);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, content, 'utf8');
}

describe('frontmatter 解析与文本工具', () => {
  test('解析 name/description 并剥离引号', () => {
    const md = '---\nname: "My Skill"\ndescription: A test\n---\n\n# Body\n';
    const { body, meta } = stripSimpleFrontmatter(md);
    expect(meta.name).toBe('My Skill');
    expect(meta.description).toBe('A test');
    expect(body).toContain('# Body');
  });

  test('无 frontmatter 原样返回', () => {
    const { body, meta } = stripSimpleFrontmatter('# only body');
    expect(body).toBe('# only body');
    expect(meta).toEqual({});
  });

  test('首个一级标题提取', () => {
    expect(firstMarkdownHeading('\n\n# Hello\nworld')).toBe('Hello');
    expect(firstMarkdownHeading('no heading')).toBeNull();
  });

  test('120KB 截断保护', () => {
    const big = path.join(tmpRoot, 'big.md');
    fs.writeFileSync(big, 'x'.repeat(130_000), 'utf8');
    const content = readTextFileSafe(big);
    expect(content.length).toBeLessThan(130_000);
    expect(content).toContain('(truncated)');
  });

  test('resolvePathWithinRoot 防路径穿越', () => {
    expect(resolvePathWithinRoot(pluginRoot, 'skills')).toBe(path.join(pluginRoot, 'skills'));
    expect(resolvePathWithinRoot(pluginRoot, '../outside')).toBeNull();
  });
});

describe('collectSkillItemsFromDir（skills 贡献 + frontmatter 元数据）', () => {
  test('一级子目录扫描 + name/description 来自 frontmatter', () => {
    writeFile('skills/alpha/SKILL.md', '---\nname: Alpha Skill\ndescription: First\n---\nbody-a');
    writeFile('skills/beta/SKILL.md', 'plain body');
    const skills = collectSkillItemsFromDir({
      dirPath: path.join(pluginRoot, 'skills'),
      pluginRoot,
      scope: 'user',
      pluginName: 'demo',
      contributionKey: `user:${pluginRoot}`,
    });
    const alpha = skills.find((s) => s.slug === 'alpha');
    const beta = skills.find((s) => s.slug === 'beta');
    expect(alpha).toMatchObject({ name: 'Alpha Skill', description: 'First', pluginSourceName: 'demo', pluginSourceKind: 'skill' });
    expect(alpha?.id).toBe(`plugin-skill:user:${pluginRoot}:alpha`);
    expect(beta?.name).toBe('beta');
    expect(beta?.description).toContain('Plugin skill from');
  });

  test('空目录返回空数组', () => {
    const skills = collectSkillItemsFromDir({
      dirPath: path.join(pluginRoot, 'nope'),
      pluginRoot,
      scope: 'user',
      pluginName: 'demo',
      contributionKey: 'k',
    });
    expect(skills).toEqual([]);
  });
});

describe('collectAgentItemsFromPaths（agents 贡献）', () => {
  test('声明路径生成 agent 贡献项（frontmatter name 优先）', () => {
    writeFile('agents/reviewer.md', '---\nname: Reviewer\n---\nReview code carefully');
    const agents = collectAgentItemsFromPaths({
      declaredPaths: ['agents/reviewer.md'],
      pluginRoot,
      scope: 'user',
      pluginName: 'demo',
      contributionKey: 'k',
    });
    expect(agents).toHaveLength(1);
    expect(agents[0]).toMatchObject({ slug: 'reviewer', name: 'Reviewer', pluginSourceKind: 'agent' });
    expect(agents[0].id).toContain(':agent:reviewer');
  });

  test('越界声明路径被拒绝', () => {
    const agents = collectAgentItemsFromPaths({
      declaredPaths: ['../evil.md'],
      pluginRoot,
      scope: 'user',
      pluginName: 'demo',
      contributionKey: 'k',
    });
    expect(agents).toEqual([]);
  });
});

describe('collectCommandItems（commands 目录扫描 + 递归 .md/.mdc）', () => {
  test('清单声明目录递归收集 + frontmatter/标题兜底 + slash 去重', () => {
    writeFile('commands/deploy.md', '---\nname: Deploy\ndescription: Deploy app\n---\ndo deploy');
    writeFile('commands/sub/nested.mdc', '# Nested\ncontent');
    writeFile('commands/ignored.txt', 'skip');
    const commands = collectCommandItems({
      declaredPaths: ['commands'],
      pluginRoot,
      scope: 'project',
      pluginName: 'demo',
      contributionKey: 'k',
    });
    const slashes = commands.map((c) => c.slash);
    expect(slashes).toContain('deploy');
    expect(slashes).toContain('nested');
    expect(slashes).not.toContain('ignored');
    const deploy = commands.find((c) => c.slash === 'deploy')!;
    expect(deploy.name).toBe('Deploy');
    expect(deploy.description).toBe('Deploy app');
    expect(deploy.invocation).toBe('prompt');
    expect(deploy.origin).toBe('project');
  });

  test('声明单个文件路径', () => {
    writeFile('commands/single.md', 'body');
    const commands = collectCommandItems({
      declaredPaths: ['commands/single.md'],
      pluginRoot,
      scope: 'user',
      pluginName: 'demo',
      contributionKey: 'k',
    });
    expect(commands.map((c) => c.slash)).toEqual(['single']);
  });

  test('同名 slash 去重（先到先得）', () => {
    writeFile('commands/dupe.md', 'first');
    writeFile('other/dupe.md', 'second');
    const commands = collectCommandItems({
      declaredPaths: ['commands', 'other'],
      pluginRoot,
      scope: 'user',
      pluginName: 'demo',
      contributionKey: 'k',
    });
    expect(commands.filter((c) => c.slash === 'dupe')).toHaveLength(1);
  });
});

describe('collectMcpServers（插件 MCP server 贡献）', () => {
  test('解析 mcpServers JSON（顶层与包裹形态）', () => {
    writeFile('mcp.json', JSON.stringify({
      mcpServers: {
        fs: { command: 'npx', args: ['-y', 'server-fs'], env: { A: '1' }, autoStart: false },
        web: { type: 'http', url: 'https://mcp.example.com' },
      },
    }));
    const servers = collectMcpServers({
      declaredPath: 'mcp.json',
      pluginRoot,
      scope: 'user',
      pluginName: 'demo',
      contributionKey: 'k',
    });
    expect(servers.map((s) => s.name).sort()).toEqual(['fs', 'web']);
    const fsServer = servers.find((s) => s.name === 'fs')!;
    expect(fsServer).toMatchObject({ transport: 'stdio', command: 'npx', autoStart: false, pluginManaged: true });
    const web = servers.find((s) => s.name === 'web')!;
    expect(web).toMatchObject({ transport: 'http', url: 'https://mcp.example.com' });
  });

  test('stdio 缺 command / http 缺 url 的条目被丢弃', () => {
    writeFile('bad.json', JSON.stringify({ bad1: { args: [] }, bad2: { type: 'sse' } }));
    const servers = collectMcpServers({
      declaredPath: 'bad.json',
      pluginRoot,
      scope: 'user',
      pluginName: 'demo',
      contributionKey: 'k',
    });
    expect(servers).toEqual([]);
  });
});

describe('overrides 门控与缓存键', () => {
  test('applyPluginMcpOverrides 覆盖 enabled/autoStart', () => {
    const servers = [
      { id: 'plugin-mcp:k:a', name: 'a', enabled: true, transport: 'stdio' as const, autoStart: true },
    ];
    const applied = applyPluginMcpOverrides(servers, { 'plugin-mcp:k:a': { enabled: false, autoStart: false } });
    expect(applied[0]).toMatchObject({ enabled: false, autoStart: false });
  });

  test('overrides 缓存键对字段变化敏感', () => {
    const base = pluginMcpOverridesCacheKey({ a: { enabled: true } });
    expect(pluginMcpOverridesCacheKey({ a: { enabled: true } })).toBe(base);
    expect(pluginMcpOverridesCacheKey({ a: { enabled: false } })).not.toBe(base);
    expect(pluginMcpOverridesCacheKey({})).toBe('');
  });
});

describe('getPluginRuntimeState / mergeAgentWithPluginRuntime（缺口 8）', () => {
  test('claude/codex 清单插件贡献聚合（skills+commands+agents）', async () => {
    fs.mkdirSync(path.join(pluginRoot, '.claude-plugin'), { recursive: true });
    writeJsonAtomic(path.join(pluginRoot, '.claude-plugin', 'plugin.json'), {
      name: 'demo',
      skills: ['skills'],
      commands: ['commands'],
      agents: ['agents/helper.md'],
    });
    writeFile('skills/alpha/SKILL.md', '---\nname: Alpha\n---\nbody');
    writeFile('commands/deploy.md', 'Deploy it');
    writeFile('agents/helper.md', '---\nname: Helper\n---\nhelp');

    const runtime = await getPluginRuntimeState(tmpRoot, { userPluginsRoot, overrides: {} });
    expect(runtime.plugins).toHaveLength(1);
    expect(runtime.plugins[0]).toMatchObject({ pluginName: 'demo', scope: 'user' });
    expect(runtime.skills.map((s) => s.slug)).toContain('alpha');
    expect(runtime.commands.map((c) => c.slash)).toContain('deploy');
    // info agents 混入 skills 数组（pluginSourceKind: agent）
    expect(runtime.skills.some((s) => s.pluginSourceKind === 'agent' && s.slug === 'helper')).toBe(true);
  });

  test('停用插件（meta.disabled）不产生贡献', async () => {
    writeJsonAtomic(path.join(pluginRoot, 'plugin.json'), { name: 'demo' });
    writeJsonAtomic(path.join(pluginRoot, '.yuna-plugin.json'), { pluginName: 'demo', disabled: true });
    writeFile('skills/alpha/SKILL.md', 'body');
    const runtime = await getPluginRuntimeState(tmpRoot, { userPluginsRoot, overrides: {} });
    expect(runtime.plugins).toHaveLength(0);
    expect(runtime.skills).toHaveLength(0);
  });

  test('自有 async.plugin.json 格式兼容（skillsDir + 内联命令 + 目录命令）', async () => {
    const legacyRoot = path.join(userPluginsRoot, 'legacy');
    fs.mkdirSync(legacyRoot, { recursive: true });
    writeJsonAtomic(path.join(legacyRoot, 'async.plugin.json'), {
      name: 'legacy',
      contribution: { skillsDir: 'my-skills', commands: [{ name: 'inline', slash: 'inline', body: 'run inline' }] },
    });
    fs.mkdirSync(path.join(legacyRoot, 'my-skills', 's1'), { recursive: true });
    fs.writeFileSync(path.join(legacyRoot, 'my-skills', 's1', 'SKILL.md'), 'skill content', 'utf8');
    fs.mkdirSync(path.join(legacyRoot, 'commands'), { recursive: true });
    fs.writeFileSync(path.join(legacyRoot, 'commands', 'dircmd.md'), 'dir command', 'utf8');

    const runtime = await getPluginRuntimeState(tmpRoot, { userPluginsRoot, overrides: {} });
    const legacy = runtime.plugins.find((p) => p.pluginName === 'legacy');
    expect(legacy).toBeDefined();
    expect(runtime.skills.some((s) => s.slug === 's1' && s.pluginSourceName === 'legacy')).toBe(true);
    expect(runtime.commands.map((c) => c.slash).sort()).toEqual(['dircmd', 'inline']);
  });

  test('运行态三键缓存：同键不重扫（安装后 bump 使缓存失效）', async () => {
    writeJsonAtomic(path.join(pluginRoot, 'plugin.json'), { name: 'demo' });
    const first = await getPluginRuntimeState(tmpRoot, { userPluginsRoot, overrides: {} });
    // info 写入新插件但不 bump：缓存命中，结果不变
    const secondRoot = path.join(userPluginsRoot, 'second');
    fs.mkdirSync(secondRoot, { recursive: true });
    writeJsonAtomic(path.join(secondRoot, 'plugin.json'), { name: 'second' });
    const second = await getPluginRuntimeState(tmpRoot, { userPluginsRoot, overrides: {} });
    expect(second.plugins).toHaveLength(first.plugins.length);
  });

  test('mergeAgentWithPluginRuntime：skills 按 slug 合并（用户同名覆盖插件）、commands 追加', async () => {
    writeJsonAtomic(path.join(pluginRoot, 'plugin.json'), { name: 'demo', skills: ['skills'], commands: ['commands'] });
    writeFile('skills/alpha/SKILL.md', '---\nname: Alpha From Plugin\n---\nplugin body');
    writeFile('skills/beta/SKILL.md', '---\nname: Beta From Plugin\n---\nplugin beta');
    writeFile('commands/deploy.md', 'plugin deploy');

    const base = {
      skills: [{ id: 'user-skill', name: 'Alpha From User', description: '', slug: 'alpha', content: 'user body', enabled: true, origin: 'user' as const }],
      commands: [{ id: 'user-cmd', name: 'User Cmd', slash: 'usercmd', body: 'x', origin: 'user' as const }],
    };
    const merged = await mergeAgentWithPluginRuntime(base, tmpRoot, { userPluginsRoot, overrides: {} });
    // info 用户自定义同名 skill 覆盖插件贡献（base 后插入覆盖语义）
    const alpha = merged.skills.find((s) => s.slug === 'alpha');
    expect(alpha?.name).toBe('Alpha From User');
    // info 插件独有 skill 保留
    const beta = merged.skills.find((s) => s.slug === 'beta');
    expect(beta?.name).toBe('Beta From Plugin');
    expect(merged.skills).toHaveLength(2);
    expect(merged.commands.map((c) => c.slash).sort()).toEqual(['deploy', 'usercmd']);
  });

  test('mergeAgentWithPluginRuntime：RD9 门控——workflow 类贡献仅激活会话放行', async () => {
    // info 门控条目经 cordis 注册表进入聚合口（gate 全量透传）
    registerCordisSkill({
      pluginId: 'flow',
      slug: 'flow-skill',
      name: '流程技能',
      description: 'gated',
      content: '# gated',
      gate: { kind: 'workflow', id: 'idea' },
    });
    const options = { userPluginsRoot, overrides: {} };
    // info 未提供 threadId：不过滤（管理面全量）
    const noThread = await mergeAgentWithPluginRuntime(undefined, tmpRoot, options);
    expect(noThread.skills.some((s) => s.slug === 'flow-skill')).toBe(true);
    // info 会话未激活工作流：门控条目隐藏（非默认注入）
    const inactive = await mergeAgentWithPluginRuntime(undefined, tmpRoot, { ...options, threadId: 't1' });
    expect(inactive.skills.some((s) => s.slug === 'flow-skill')).toBe(false);
    // info 会话激活 idea 工作流：门控条目放行
    activateWorkflow({
      threadId: 't1',
      workflow: {
        id: 'idea',
        name: 'Idea',
        description: null,
        trigger: 'idea',
        phases: ['open'],
        statusInjection: null,
        activationPrompt: null,
        skillsDir: null,
        hooksFile: null,
        setup: null,
        pluginId: 'flow',
        installDir: pluginRoot,
      },
    });
    const active = await mergeAgentWithPluginRuntime(undefined, tmpRoot, { ...options, threadId: 't1' });
    expect(active.skills.some((s) => s.slug === 'flow-skill')).toBe(true);
    // info 其他会话（未激活）：门控条目仍隐藏（per-thread 门控互不影响）
    const otherThread = await mergeAgentWithPluginRuntime(undefined, tmpRoot, { ...options, threadId: 't2' });
    expect(otherThread.skills.some((s) => s.slug === 'flow-skill')).toBe(false);
  });

  test('getEffectiveMcpServerConfigs：用户配置在前 + 插件贡献在后', async () => {
    writeJsonAtomic(path.join(pluginRoot, '.claude-plugin', 'plugin.json'), { name: 'demo' });
    writeJsonAtomic(path.join(pluginRoot, '.codex-plugin', 'plugin.json'), { name: 'demo', mcpServers: 'mcp.json' });
    writeFile('mcp.json', JSON.stringify({ fs: { command: 'npx' } }));

    const effective = await getEffectiveMcpServerConfigs([{ id: 'user-1', name: 'user', enabled: true, transport: 'stdio' }], tmpRoot, {
      userPluginsRoot,
      overrides: {},
    });
    expect(effective[0]?.id).toBe('user-1');
    const pluginServer = effective.find((s) => s.pluginManaged === true);
    expect(pluginServer).toMatchObject({ name: 'fs', command: 'npx' });
  });

  test('mergeSkillsBySlug 后者覆盖前者', () => {
    const merged = mergeSkillsBySlug(
      [{ id: '1', name: 'a', description: '', slug: 'x', content: '', enabled: true, origin: 'user' }],
      [{ id: '2', name: 'b', description: '', slug: 'x', content: '', enabled: true, origin: 'user' }],
    );
    expect(merged).toHaveLength(1);
    expect(merged[0].id).toBe('2');
  });
});

describe('贡献路径声明回退（Claude 官方规范约定目录）', () => {
  test('resolveContributionPaths：显式声明优先，缺失/空回退约定目录；字符串按宽松解析为单路径', () => {
    expect(resolveContributionPaths(['custom/dir'], 'skills')).toEqual(['custom/dir']);
    expect(resolveContributionPaths(undefined, 'skills')).toEqual(['skills']);
    expect(resolveContributionPaths([], 'commands')).toEqual(['commands']);
    expect(resolveContributionPaths('custom/file.md', 'skills')).toEqual(['custom/file.md']);
  });

  test('resolveAgentPaths：缺失时回退约定目录展开 .md 文件，目录缺失返回空', () => {
    writeFile('agents/a.md', 'x');
    writeFile('agents/b.txt', 'x');
    expect(resolveAgentPaths(undefined, pluginRoot)).toEqual(['agents/a.md']);
    expect(resolveAgentPaths(['agents/custom.md'], pluginRoot)).toEqual(['agents/custom.md']);
    expect(resolveAgentPaths(undefined, path.join(pluginRoot, 'nope'))).toEqual([]);
  });

  test('双生态清单未声明 skills/commands/agents 时回退约定目录收集（官方市场插件缺省形态）', async () => {
    writeJsonAtomic(path.join(pluginRoot, '.claude-plugin', 'plugin.json'), { name: 'official' });
    writeFile('skills/alpha/SKILL.md', '---\nname: Alpha\n---\nbody');
    writeFile('commands/deploy.md', 'deploy body');
    writeFile('agents/reviewer.md', '---\nname: Reviewer\n---\nreview');

    const runtime = await getPluginRuntimeState(tmpRoot, { userPluginsRoot, overrides: {} });
    const p = runtime.plugins.find((x) => x.pluginName === 'official');
    expect(p).toBeDefined();
    expect(runtime.skills.some((s) => s.slug === 'alpha' && s.pluginSourceName === 'official')).toBe(true);
    expect(runtime.commands.map((c) => c.slash)).toContain('deploy');
    expect(runtime.skills.some((s) => s.slug === 'reviewer' && s.pluginSourceKind === 'agent')).toBe(true);
  });

  test('模型聚合过滤 IDE 账号投影模型，保留 cordis 内置与第三方插件模型', async () => {
    const modelsByProvider: Record<string, Array<{ id: string; name: string }>> = {
      'ide-account': [{ id: 'mock-chat', name: 'Mock Chat' }],
      'deepseek-official': [{ id: 'deepseek-chat', name: 'DeepSeek Chat' }],
      'third-party': [{ id: 'ext-model', name: 'Ext Model' }],
    };
    setCordisLlmRuntimeSource({
      llm: {
        listProviders: () => [
          { id: 'ide-account', name: 'IDE Account' },
          { id: 'deepseek-official', name: 'DeepSeek Official' },
          { id: 'third-party', name: 'Third Party' },
        ],
        listModels: async (provider: string) => modelsByProvider[provider] ?? [],
      },
    });
    try {
      const runtime = await getPluginRuntimeState(tmpRoot, { userPluginsRoot, overrides: {} });
      const providers = runtime.models.map((model) => model.provider);
      expect(providers).not.toContain('ide-account');
      expect(providers).toEqual(expect.arrayContaining(['deepseek-official', 'third-party']));
      expect(runtime.models.some((model) => model.id === 'plm-ide-account:mock-chat')).toBe(false);
    } finally {
      resetCordisLlmRuntimeSource();
    }
  });

  test('工作区作用域过滤外来 project 插件贡献与模型，保留全局与内置贡献', async () => {
    registerCordisSkill({
      slug: 'flow-global',
      name: 'flow-global',
      description: 'global',
      content: 'global content',
      pluginId: 'flow',
    });
    registerCordisSkill({
      slug: 'foreign-project',
      name: 'foreign-project',
      description: 'foreign',
      content: 'foreign content',
      pluginId: 'dsh-connect-trae#project',
    });
    /** provider 目录（registerAdapter 记录归属） */
    const providers: Record<string, { id: string; name: string }> = {
      builtin: { id: 'builtin', name: 'Builtin' },
    };
    const fakeLlm = {
      listProviders: () => Object.values(providers),
      listModels: async (provider: string) => [{ id: `${provider}-model`, name: `${provider} model` }],
      registerAdapter: (routes: string[]) => {
        for (const route of routes) {
          providers[route] = { id: route, name: route };
        }
        const handle = (() => {
          for (const route of routes) {
            delete providers[route];
          }
        }) as ((...args: unknown[]) => unknown) & { replace?: (next: string[]) => void };
        handle.replace = (next: string[]) => {
          for (const route of next) {
            providers[route] = { id: route, name: route };
          }
        };
        return handle;
      },
    };
    setCordisLlmRuntimeSource({ llm: fakeLlm });
    try {
      runInPluginScope('dsh-connect-trae#project', () => {
        fakeLlm.registerAdapter(['trae']);
      });
      const runtime = await getPluginRuntimeState(tmpRoot, { userPluginsRoot, overrides: {} });
      const skillSlugs = runtime.skills.map((skill) => skill.slug);
      expect(skillSlugs).toContain('flow-global');
      expect(skillSlugs).not.toContain('foreign-project');
      const modelProviders = runtime.models.map((model) => model.provider);
      expect(modelProviders).toContain('builtin');
      expect(modelProviders).not.toContain('trae');
    } finally {
      resetCordisLlmRuntimeSource();
    }
  });
});
