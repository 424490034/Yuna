import * as fs from 'node:fs';
import * as path from 'node:path';
import * as os from 'node:os';
import JSZip from 'jszip';
import { inspectSkillPackage, installSkillPackage } from '../skillPackageImport';
import { isSafePackageEntryPath } from '../skillScriptGateCore';
import { computeSriHash } from '../../../skills/skillIntegrityCore';

function makeSkillDir(base: string, name: string, content: string): string {
  const dir = path.join(base, name);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'SKILL.md'), content, 'utf-8');
  return dir;
}

/** 生成 zip 技能包并返回路径 */
async function makeZip(base: string, files: Record<string, string>): Promise<string> {
  const zip = new JSZip();
  for (const [name, content] of Object.entries(files)) {
    zip.file(name, content);
  }
  const buffer = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
  const zipPath = path.join(base, `pkg-${Date.now()}-${Math.random().toString(36).slice(2)}.zip`);
  fs.writeFileSync(zipPath, buffer);
  return zipPath;
}

describe('skillPackageImport', () => {
  const tmpRoot = path.join(os.tmpdir(), `skill-pkg-test-${process.pid}-${Date.now()}`);
  beforeAll(() => {
    fs.mkdirSync(tmpRoot, { recursive: true });
  });
  afterAll(() => {
    try {
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    } catch {
      // info 清理失败不阻塞测试结束
    }
  });

  test('inspect directory with single skill', async () => {
    const pkg = path.join(tmpRoot, 'pkg1');
    makeSkillDir(pkg, 'demo-skill', `---\nname: Demo Skill\ndescription: hello\n---\nbody`);
    const res = await inspectSkillPackage('directory', pkg);
    expect(res.ok).toBe(true);
    expect(res.skills.length).toBe(1);
    expect(res.skills[0].name).toBe('Demo Skill');
  });

  test('inspect directory with multiple skills', async () => {
    const pkg = path.join(tmpRoot, 'pkg2');
    makeSkillDir(pkg, 'alpha', `---\nname: Alpha\ndescription: a\n---\n`);
    makeSkillDir(pkg, 'beta', `---\nname: Beta\ndescription: b\n---\n`);
    const res = await inspectSkillPackage('directory', pkg);
    expect(res.ok).toBe(true);
    expect(res.skills.length).toBe(2);
  });

  test('install root-level single skill using inspect relPath', async () => {
    const pkg = path.join(tmpRoot, 'pkg-root');
    fs.mkdirSync(pkg, { recursive: true });
    fs.writeFileSync(
      path.join(pkg, 'SKILL.md'),
      `---\nname: root-skill\ndescription: root\n---\nbody`,
      'utf-8',
    );
    process.env.HOME = path.join(tmpRoot, 'user-yuna-root');
    process.env.USERPROFILE = path.join(tmpRoot, 'user-yuna-root');

    const inspected = await inspectSkillPackage('directory', pkg);
    expect(inspected.ok).toBe(true);
    expect(inspected.skills[0]?.relPath).toBe('.');

    const installed = await installSkillPackage({
      source: 'directory',
      path: pkg,
      scope: 'global',
      skills: [{ slug: inspected.skills[0].slug, relPath: inspected.skills[0].relPath }],
      overwrite: false,
    });
    expect(installed.ok).toBe(true);
    expect(installed.installed).toContain('root-skill');
  });

  test('install to global user yuna skills with conflict and overwrite', async () => {
    const pkg = path.join(tmpRoot, 'pkg3');
    makeSkillDir(pkg, 'gamma', `---\nname: Gamma\ndescription: g\n---\n`);
    process.env.HOME = path.join(tmpRoot, 'user-yuna');
    process.env.USERPROFILE = path.join(tmpRoot, 'user-yuna');

    const first = await installSkillPackage({
      source: 'directory',
      path: pkg,
      scope: 'global',
      skills: [{ slug: 'gamma', relPath: 'gamma' }],
      overwrite: false,
    });
    expect(first.ok).toBe(true);
    expect(first.installed.length).toBeGreaterThan(0);

    const conflict = await installSkillPackage({
      source: 'directory',
      path: pkg,
      scope: 'global',
      skills: [{ slug: 'gamma', relPath: 'gamma' }],
      overwrite: false,
    });
    expect(conflict.ok).toBe(false);
    expect(conflict.conflicts).toContain('gamma');

    const overwrite = await installSkillPackage({
      source: 'directory',
      path: pkg,
      scope: 'global',
      skills: [{ slug: 'gamma', relPath: 'gamma' }],
      overwrite: true,
    });
    expect(overwrite.ok).toBe(true);
    expect(overwrite.installed).toContain('gamma');
  });

  describe('脚本安装门禁', () => {
    /** 独立工作区，避免与其他用例互相污染 */
    let workspaceRoot: string;

    beforeEach(() => {
      workspaceRoot = fs.mkdtempSync(path.join(tmpRoot, 'gate-ws-'));
    });

    afterEach(() => {
      fs.rmSync(workspaceRoot, { recursive: true, force: true });
    });

    it('无脚本的技能包直接通过检查并安装', async () => {
      const pkg = path.join(tmpRoot, 'gate-clean');
      makeSkillDir(pkg, 'clean-skill', `---\nname: clean-skill\ndescription: 文档\n---\n正文`);

      const inspected = await inspectSkillPackage('directory', pkg);
      expect(inspected.ok).toBe(true);
      expect(inspected.requiresApproval).toBe(false);
      expect(inspected.findings).toHaveLength(0);

      const installed = await installSkillPackage({
        source: 'directory',
        path: pkg,
        scope: 'workspace',
        workspaceRoot,
        skills: [{ slug: 'clean-skill', relPath: 'clean-skill' }],
        overwrite: false,
      });
      expect(installed.ok).toBe(true);
      expect(installed.requiresApproval).toBe(false);
      expect(fs.existsSync(path.join(workspaceRoot, '.yuna', 'skills', 'clean-skill', 'SKILL.md'))).toBe(true);
    });

    it('含脚本需批准，未批准时拒绝且不落盘', async () => {
      const pkg = path.join(tmpRoot, 'gate-script');
      const skillDir = makeSkillDir(pkg, 'script-skill', `---\nname: script-skill\ndescription: 脚本\n---\n正文`);
      fs.mkdirSync(path.join(skillDir, 'scripts'), { recursive: true });
      fs.writeFileSync(path.join(skillDir, 'scripts', 'run.sh'), '#!/bin/sh\necho hi\n');

      const inspected = await inspectSkillPackage('directory', pkg);
      expect(inspected.ok).toBe(true);
      expect(inspected.requiresApproval).toBe(true);
      expect(inspected.findings.some((item) => item.path === 'script-skill/scripts/run.sh')).toBe(true);

      const rejected = await installSkillPackage({
        source: 'directory',
        path: pkg,
        scope: 'workspace',
        workspaceRoot,
        skills: [{ slug: 'script-skill', relPath: 'script-skill' }],
        overwrite: false,
      });
      expect(rejected.ok).toBe(false);
      expect(rejected.requiresApproval).toBe(true);
      expect(rejected.failed[0]?.error).toBe('skill-scripts-require-approval');
      expect(fs.existsSync(path.join(workspaceRoot, '.yuna', 'skills', 'script-skill'))).toBe(false);
    });

    it('package.json 安装钩子同样需要批准', async () => {
      const pkg = path.join(tmpRoot, 'gate-hook');
      const skillDir = makeSkillDir(pkg, 'hook-skill', `---\nname: hook-skill\ndescription: 钩子\n---\n正文`);
      fs.writeFileSync(
        path.join(skillDir, 'package.json'),
        JSON.stringify({ name: 'hook-skill', scripts: { postinstall: 'node setup.js' } }),
      );

      const inspected = await inspectSkillPackage('directory', pkg);
      expect(inspected.requiresApproval).toBe(true);
      expect(inspected.findings.some((item) => item.kind === 'install-hook')).toBe(true);

      const rejected = await installSkillPackage({
        source: 'directory',
        path: pkg,
        scope: 'workspace',
        workspaceRoot,
        skills: [{ slug: 'hook-skill', relPath: 'hook-skill' }],
        overwrite: false,
      });
      expect(rejected.ok).toBe(false);
      expect(fs.existsSync(path.join(workspaceRoot, '.yuna', 'skills', 'hook-skill'))).toBe(false);
    });

    it('可执行文件同样触发审批', async () => {
      const pkg = path.join(tmpRoot, 'gate-executable');
      const skillDir = makeSkillDir(pkg, 'exe-skill', `---\nname: exe-skill\ndescription: 可执行文件\n---\n正文`);
      fs.mkdirSync(path.join(skillDir, 'bin'), { recursive: true });
      fs.writeFileSync(path.join(skillDir, 'bin', 'tool.exe'), 'MZfake-binary');

      const inspected = await inspectSkillPackage('directory', pkg);
      expect(inspected.ok).toBe(true);
      expect(inspected.requiresApproval).toBe(true);
      expect(inspected.findings.some((item) => item.kind === 'executable')).toBe(true);
    });

    it('显式批准后安装包含脚本的技能', async () => {
      const pkg = path.join(tmpRoot, 'gate-approved');
      const skillDir = makeSkillDir(pkg, 'approved-skill', `---\nname: approved-skill\ndescription: 批准\n---\n正文`);
      fs.mkdirSync(path.join(skillDir, 'scripts'), { recursive: true });
      fs.writeFileSync(path.join(skillDir, 'scripts', 'run.sh'), '#!/bin/sh\necho approved\n');

      const installed = await installSkillPackage({
        source: 'directory',
        path: pkg,
        scope: 'workspace',
        workspaceRoot,
        skills: [{ slug: 'approved-skill', relPath: 'approved-skill' }],
        overwrite: false,
        approveScripts: true,
      });
      expect(installed.ok).toBe(true);
      expect(installed.requiresApproval).toBe(true);
      expect(fs.existsSync(path.join(workspaceRoot, '.yuna', 'skills', 'approved-skill', 'scripts', 'run.sh'))).toBe(true);
    });

    it('拒绝绝对路径与目录穿越条目', async () => {
      expect(isSafePackageEntryPath('../escape.sh')).toBe(false);
      expect(isSafePackageEntryPath('a/../../escape.sh')).toBe(false);
      expect(isSafePackageEntryPath('/abs/escape.sh')).toBe(false);
      expect(isSafePackageEntryPath('C:/abs/escape.sh')).toBe(false);
      expect(isSafePackageEntryPath('scripts/run.sh')).toBe(true);

      const zipPath = await makeZip(tmpRoot, { '../escape.sh': '#!/bin/sh\necho escape\n' });
      const result = await installSkillPackage({
        source: 'zip',
        path: zipPath,
        scope: 'workspace',
        workspaceRoot,
        skills: [{ slug: 'escape-skill', relPath: '.' }],
        overwrite: false,
      });
      expect(result.ok).toBe(false);
      expect(result.failed[0]?.error).toBe('unsafe-package-path');
      expect(fs.existsSync(path.join(workspaceRoot, '.yuna', 'skills', 'escape-skill'))).toBe(false);
    });

    it('完整性校验失败拒绝安装，校验通过才安装', async () => {
      const zipPath = await makeZip(tmpRoot, {
        'SKILL.md': '---\nname: integrity-skill\ndescription: 完整性\n---\n正文\n',
      });
      const wrongIntegrity = `sha512-${Buffer.alloc(64).toString('base64')}`;
      const rejected = await installSkillPackage({
        source: 'zip',
        path: zipPath,
        scope: 'workspace',
        workspaceRoot,
        skills: [{ slug: 'integrity-skill', relPath: '.' }],
        overwrite: false,
        expectedIntegrity: wrongIntegrity,
      });
      expect(rejected.ok).toBe(false);
      expect(rejected.failed[0]?.error).toBe('integrity-mismatch');
      expect(fs.existsSync(path.join(workspaceRoot, '.yuna', 'skills', 'integrity-skill'))).toBe(false);

      const correctIntegrity = computeSriHash(fs.readFileSync(zipPath));
      const installed = await installSkillPackage({
        source: 'zip',
        path: zipPath,
        scope: 'workspace',
        workspaceRoot,
        skills: [{ slug: 'integrity-skill', relPath: '.' }],
        overwrite: false,
        expectedIntegrity: correctIntegrity,
      });
      expect(installed.ok).toBe(true);
      expect(fs.existsSync(path.join(workspaceRoot, '.yuna', 'skills', 'integrity-skill', 'SKILL.md'))).toBe(true);
    });

    it('解包失败不留下半成品目录', async () => {
      const corruptZip = path.join(tmpRoot, 'gate-corrupt.zip');
      fs.writeFileSync(corruptZip, Buffer.from('this is not a zip archive'));
      const result = await installSkillPackage({
        source: 'zip',
        path: corruptZip,
        scope: 'workspace',
        workspaceRoot,
        skills: [{ slug: 'broken-skill', relPath: '.' }],
        overwrite: false,
      });
      expect(result.ok).toBe(false);
      expect(fs.existsSync(path.join(workspaceRoot, '.yuna', 'skills', 'broken-skill'))).toBe(false);
    });
  });
});
