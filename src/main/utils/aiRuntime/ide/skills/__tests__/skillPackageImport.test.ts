import * as fs from 'node:fs';
import * as path from 'node:path';
import * as os from 'node:os';
import { inspectSkillPackage, installSkillPackage } from '../skillPackageImport';

function makeSkillDir(base: string, name: string, content: string): string {
  const dir = path.join(base, name);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'SKILL.md'), content, 'utf-8');
  return dir;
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
});
