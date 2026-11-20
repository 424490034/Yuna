/**
 * @jest-environment node
 */
/**
 * 插件贡献端到端测试：五类贡献接线、项目域优先、未知贡献拒绝。
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

jest.mock('electron', () => ({
  app: {
    getPath: () => os.tmpdir(),
    getAppPath: () => process.cwd(),
  },
}));

import { getPluginRuntimeState, invalidatePluginRuntimeCache } from '../pluginRuntimeService';
import { writeJsonAtomic } from '../pluginFs';
import { validatePluginManifest } from '../pluginCatalog';

let root: string;
let userRoot: string;
let workspaceRoot: string;

/** 写插件内文件（自动建目录） */
function writePluginFile(pluginDir: string, rel: string, content: string): void {
  const abs = path.join(pluginDir, rel);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, content, 'utf8');
}

/** 创建用户域插件 */
function createUserPlugin(name: string): string {
  return path.join(userRoot, name);
}

/** 创建项目域插件 */
function createProjectPlugin(name: string): string {
  return path.join(workspaceRoot, '.yuna', 'plugins', name);
}

/** 写入自有格式清单（技能/命令/钩子） */
function writeLegacyPlugin(params: {
  dir: string;
  name: string;
  skillBody: string;
  hookCommand: string;
}): void {
  fs.mkdirSync(params.dir, { recursive: true });
  writeJsonAtomic(path.join(params.dir, 'async.plugin.json'), {
    name: params.name,
    version: '1.0.0',
    contribution: {
      commands: [{ name: 'share', body: `${params.name} command` }],
      hooks: [{ name: 'guard', kind: 'pre-tool', matcher: '*', command: params.hookCommand }],
    },
  });
  writePluginFile(params.dir, 'skills/alpha/SKILL.md', params.skillBody);
  writeJsonAtomic(path.join(params.dir, '.lsp.json'), {
    shared: { command: `${params.name}-lsp`, extensionToLanguage: { '.ts': 'typescript' } },
  });
}

/** 写入双生态清单（agents + MCP；MCP 命令由调用方指定以区分来源） */
function writeEcosystemPlugin(dir: string, name: string, mcpCommand: string): void {
  fs.mkdirSync(dir, { recursive: true });
  writeJsonAtomic(path.join(dir, '.claude-plugin', 'plugin.json'), {
    name,
    agents: ['agents/reviewer.md'],
  });
  writeJsonAtomic(path.join(dir, '.codex-plugin', 'plugin.json'), {
    name,
    mcpServers: 'mcp.json',
  });
  writePluginFile(dir, 'agents/reviewer.md', '---\nname: Reviewer\n---\nreview');
  writeJsonAtomic(path.join(dir, 'mcp.json'), {
    mcpServers: { fs: { command: mcpCommand } },
  });
}

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'yuna-contribution-'));
  userRoot = path.join(root, 'user-plugins');
  workspaceRoot = path.join(root, 'workspace');
  fs.mkdirSync(userRoot, { recursive: true });
  fs.mkdirSync(workspaceRoot, { recursive: true });
  invalidatePluginRuntimeCache();
});

afterEach(() => {
  fs.rmSync(root, { recursive: true, force: true });
});

describe('五类贡献端到端接线', () => {
  it('skills/commands/agents/MCP/LSP/hooks 全部进入运行态', async () => {
    const projectLegacy = createProjectPlugin('legacy');
    writeLegacyPlugin({
      dir: projectLegacy,
      name: 'legacy',
      skillBody: '---\nname: Alpha Project\n---\nproject body',
      hookCommand: 'project-hook',
    });
    const projectEco = createProjectPlugin('eco');
    writeEcosystemPlugin(projectEco, 'eco', 'project-eco-mcp');

    const runtime = await getPluginRuntimeState(workspaceRoot, {
      userPluginsRoot: userRoot,
      overrides: {},
    });

    expect(runtime.skills.some((skill) => skill.slug === 'alpha' && skill.origin === 'project')).toBe(true);
    expect(runtime.skills.some((skill) => skill.pluginSourceKind === 'agent' && skill.slug === 'reviewer')).toBe(true);
    expect(runtime.commands.some((command) => command.slash === 'share')).toBe(true);
    expect(runtime.mcpServers.some((server) => server.name === 'fs')).toBe(true);
    expect(runtime.lspServers.some((server) => server.name === 'shared' && server.command === 'legacy-lsp')).toBe(true);
    expect(runtime.hooks.some((hook) => hook.name === 'guard' && hook.command === 'project-hook')).toBe(true);
  });

  it('项目域同名贡献覆盖用户域并记录冲突', async () => {
    writeLegacyPlugin({
      dir: createUserPlugin('dup'),
      name: 'dup',
      skillBody: '---\nname: Alpha User\n---\nuser body',
      hookCommand: 'user-hook',
    });
    writeLegacyPlugin({
      dir: createProjectPlugin('dup'),
      name: 'dup',
      skillBody: '---\nname: Alpha Project\n---\nproject body',
      hookCommand: 'project-hook',
    });
    writeEcosystemPlugin(createUserPlugin('eco'), 'eco', 'user-eco-mcp');
    writeEcosystemPlugin(createProjectPlugin('eco'), 'eco', 'project-eco-mcp');

    const runtime = await getPluginRuntimeState(workspaceRoot, {
      userPluginsRoot: userRoot,
      overrides: {},
    });

    expect(runtime.skills.find((skill) => skill.slug === 'alpha')?.origin).toBe('project');
    expect(runtime.commands.find((command) => command.slash === 'share')?.pluginSourceName).toBe('dup');
    expect(runtime.commands.find((command) => command.slash === 'share')?.body).toContain('dup');
    expect(runtime.mcpServers.find((server) => server.name === 'fs')?.command).toBe('project-eco-mcp');
    expect(runtime.lspServers.find((server) => server.name === 'shared')?.command).toBe('dup-lsp');
    expect(runtime.hooks.find((hook) => hook.name === 'guard')?.command).toBe('project-hook');
    expect(runtime.contributionConflicts.map((conflict) => conflict.type).sort()).toEqual([
      'agent',
      'command',
      'hook',
      'lsp',
      'mcp',
      'skill',
    ]);
  });

  it('未知贡献类型在清单校验与运行时错误中拒绝', async () => {
    const pluginDir = createProjectPlugin('unknown');
    fs.mkdirSync(pluginDir, { recursive: true });
    writeJsonAtomic(path.join(pluginDir, 'async.plugin.json'), {
      name: 'unknown',
      contribution: { rules: [{ id: 'x' }] },
    });

    expect(validatePluginManifest({
      name: 'unknown',
      contribution: { rules: [{ id: 'x' }] },
    }).errors.some((error) => error.includes('未知贡献类型'))).toBe(true);

    const runtime = await getPluginRuntimeState(workspaceRoot, {
      userPluginsRoot: userRoot,
      overrides: {},
    });
    const plugin = runtime.plugins.find((item) => item.pluginName === 'unknown');
    expect(plugin?.contributionErrors?.some((error) => error.includes('未知贡献类型'))).toBe(true);
  });
});

