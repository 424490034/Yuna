/**
 * @jest-environment node
 */
// info E12 扩展包验收：技能安装/升级（真实文件链）与钩子前置阻断
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { installSkillPackage } from '../skills/skillPackageImport';
import { createToolHookRuntime, type WrappableTool } from '../hooks/toolHooksCore';
import type { HooksConfig } from '../hooks/hooksConfigCore';
import type { HookExecutor } from '../hooks/hooksRunCore';
import { materializeLocalPluginInstall } from '../plugins/pluginInstallReplaceCore';

/** 写一个技能包目录（SKILL.md frontmatter + 正文） */
function writeSkillPackage(root: string, slug: string, body: string): string {
  const dir = path.join(root, slug);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(
    path.join(dir, 'SKILL.md'),
    `---\nname: ${slug}\ndescription: e12\n---\n${body}`,
    'utf-8',
  );
  return dir;
}

describe('E12 技能安装/升级验收', () => {
  /** 临时工作区 */
  let workspaceRoot = '';
  /** 临时包根 */
  let packageRoot = '';

  beforeEach(() => {
    workspaceRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'e12-skill-ws-'));
    packageRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'e12-skill-pkg-'));
  });

  afterEach(() => {
    fs.rmSync(workspaceRoot, { recursive: true, force: true });
    fs.rmSync(packageRoot, { recursive: true, force: true });
  });

  it('安装后落盘，覆盖安装升级为最新内容', async () => {
    const v1 = writeSkillPackage(path.join(packageRoot, 'v1'), 'demo-skill', '版本一');
    const first = await installSkillPackage({
      source: 'directory',
      path: path.dirname(v1),
      scope: 'workspace',
      workspaceRoot,
      skills: [{ slug: 'demo-skill', relPath: 'demo-skill' }],
      overwrite: false,
    });
    expect(first.ok).toBe(true);
    expect(first.installed).toContain('demo-skill');

    const installedFile = path.join(workspaceRoot, '.yuna', 'skills', 'demo-skill', 'SKILL.md');
    expect(fs.readFileSync(installedFile, 'utf-8')).toContain('版本一');

    const v2 = writeSkillPackage(path.join(packageRoot, 'v2'), 'demo-skill', '版本二');
    const upgraded = await installSkillPackage({
      source: 'directory',
      path: path.dirname(v2),
      scope: 'workspace',
      workspaceRoot,
      skills: [{ slug: 'demo-skill', relPath: 'demo-skill' }],
      overwrite: true,
    });
    expect(upgraded.ok).toBe(true);
    expect(fs.readFileSync(installedFile, 'utf-8')).toContain('版本二');
  });
});

describe('E12 插件安装/升级验收', () => {
  /** 临时目录 */
  let root = '';

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'e12-plugin-'));
  });

  afterEach(() => {
    fs.rmSync(root, { recursive: true, force: true });
  });

  it('首次安装后升级为原子替换，旧版本遗留文件不残留', () => {
    const source = path.join(root, 'source');
    const target = path.join(root, 'plugins', 'demo');
    fs.mkdirSync(source, { recursive: true });
    fs.writeFileSync(path.join(source, 'plugin.json'), JSON.stringify({ version: '1.0.0' }), 'utf-8');
    fs.writeFileSync(path.join(source, 'legacy.txt'), '旧版本文件', 'utf-8');

    materializeLocalPluginInstall(source, target);
    expect(fs.existsSync(path.join(target, 'plugin.json'))).toBe(true);
    expect(fs.existsSync(path.join(target, 'legacy.txt'))).toBe(true);

    fs.rmSync(source, { recursive: true, force: true });
    fs.mkdirSync(source, { recursive: true });
    fs.writeFileSync(path.join(source, 'plugin.json'), JSON.stringify({ version: '2.0.0' }), 'utf-8');
    materializeLocalPluginInstall(source, target);

    expect(fs.readFileSync(path.join(target, 'plugin.json'), 'utf-8')).toContain('2.0.0');
    expect(fs.existsSync(path.join(target, 'legacy.txt'))).toBe(false);
  });
});

describe('E12 钩子阻断验收', () => {
  /** 阻断 write 的 pre-tool 钩子配置 */
  const config: HooksConfig = {
    version: 1,
    hooks: [
      {
        name: 'block-write',
        kind: 'pre-tool',
        matcher: 'write',
        command: 'policy',
        timeoutMs: 5_000,
        enabled: true,
      },
    ],
  };

  /** 返回阻断结论的假执行器（仅传输面替身，链路为真实钩子内核） */
  const executor: HookExecutor = async () => ({
    stdout: JSON.stringify({ block: true, reason: '禁止写入' }),
    stderr: '',
    exitCode: 0,
    timedOut: false,
  });

  it('前置钩子阻断时工具不执行且错误带原因', async () => {
    const runtime = createToolHookRuntime({
      config,
      workspaceRoot: '/tmp/e12',
      sessionId: 'session-e12',
      ensureApproved: async () => true,
      executor,
    });
    expect(runtime).not.toBeNull();
    const execute = jest.fn(async () => ({ content: 'written' }));
    const tools = runtime!.wrap({ write: { execute } as WrappableTool });
    const wrapped = tools.write as WrappableTool;
    await expect(wrapped.execute?.({ path: 'a.ts' })).rejects.toThrow(/禁止写入/);
    expect(execute).not.toHaveBeenCalled();
  });
});
