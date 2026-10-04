/**
 * @jest-environment node
 */
// info pluginDshProjection（镜像投影层）单元测试
// info 对照 dsh skill-filesystem 契约：根语义（root/<child>/SKILL.md）+ frontmatter 合规（小写连字符 name）
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  collectDshSkillDirs,
  planDshSkillMirrorEntries,
  sanitizeDshSkillSlug,
} from '../pluginDshProjection';
import type { PluginRuntimeState } from '../pluginRuntimeService';
import type { PluginSkillItem } from '../pluginContribution';

// info mock electron（app.getPath 指向临时目录，镜像写入隔离）
let electronTmp: string;

jest.mock('electron', () => ({
  app: {
    getPath: () => electronTmp,
    getAppPath: () => process.cwd(),
  },
}));

// info 临时目录
let tmpRoot: string;

beforeEach(() => {
  electronTmp = fs.mkdtempSync(path.join(os.tmpdir(), 'yuna-dsh-mirror-electron-'));
  tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'yuna-dsh-mirror-'));
});

afterEach(() => {
  fs.rmSync(tmpRoot, { recursive: true, force: true });
  fs.rmSync(electronTmp, { recursive: true, force: true });
});

// info 构造技能项
function makeSkill(overrides: Partial<PluginSkillItem>): PluginSkillItem {
  return {
    id: 'plugin-skill:test:demo',
    name: 'Demo',
    description: '',
    slug: 'demo',
    content: '',
    enabled: true,
    origin: 'user',
    ...overrides,
  };
}

// info 构造空运行态
function makeState(skills: PluginSkillItem[]): PluginRuntimeState {
  return { plugins: [], skills, commands: [], mcpServers: [], dshPlugins: [] };
}

// info 在磁盘上落一个真实技能目录（SKILL.md + 附属资源）
function seedSkillDir(baseDir: string, frontmatter: string, body: string, extraFiles?: Record<string, string>): string {
  fs.mkdirSync(baseDir, { recursive: true });
  fs.writeFileSync(path.join(baseDir, 'SKILL.md'), `---\n${frontmatter}\n---\n\n${body}\n`, 'utf8');
  for (const [rel, content] of Object.entries(extraFiles ?? {})) {
    const abs = path.join(baseDir, rel);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, content, 'utf8');
  }
  return baseDir;
}

describe('sanitizeDshSkillSlug', () => {
  test('归一化为小写连字符分段（对照 dsh SKILL_NAME 正则）', () => {
    expect(sanitizeDshSkillSlug('My Cool Skill')).toBe('my-cool-skill');
    expect(sanitizeDshSkillSlug('PDF_Reader v2')).toBe('pdf-reader-v2');
    expect(sanitizeDshSkillSlug('already-ok-1')).toBe('already-ok-1');
  });

  test('全非法字符返回 null', () => {
    expect(sanitizeDshSkillSlug('---')).toBeNull();
    expect(sanitizeDshSkillSlug('  ')).toBeNull();
  });
});

describe('planDshSkillMirrorEntries', () => {
  test('跳过 agents 贡献与缺失目录条目，slug 归一化', () => {
    const state = makeState([
      makeSkill({ id: '1', slug: 'normal-skill', skillBaseDirAbs: 'D:\\x\\normal', pluginSourceName: 'p1', pluginRootAbs: 'D:\\p1' }),
      makeSkill({ id: '2', slug: 'helper', pluginSourceKind: 'agent', skillBaseDirAbs: 'D:\\x\\agent' }),
      makeSkill({ id: '3', slug: 'nodir' }),
    ]);
    const plan = planDshSkillMirrorEntries(state);
    expect(plan).toHaveLength(1);
    expect(plan[0]?.slug).toBe('normal-skill');
  });

  test('同贡献键同 slug 去重', () => {
    const dir = 'D:\\x\\shared';
    const state = makeState([
      makeSkill({ id: '1', slug: 'dup', skillBaseDirAbs: dir, pluginSourceName: 'p1', pluginRootAbs: 'D:\\p1' }),
      makeSkill({ id: '2', slug: 'dup', skillBaseDirAbs: dir, pluginSourceName: 'p1', pluginRootAbs: 'D:\\p1' }),
    ]);
    expect(planDshSkillMirrorEntries(state)).toHaveLength(1);
  });
});

describe('collectDshSkillDirs（镜像物化）', () => {
  test('镜像目录满足 dsh 根语义：root/<slug>/SKILL.md', async () => {
    const src = seedSkillDir(
      path.join(tmpRoot, 'plugin', 'skills', 'alpha'),
      'name: Alpha Skill\ndescription: Read documents',
      '# Body',
      { 'scripts/run.py': 'print(1)' },
    );
    const state = makeState([
      makeSkill({ id: '1', slug: 'alpha', skillBaseDirAbs: src, pluginSourceName: 'demo-plugin', pluginRootAbs: path.join(tmpRoot, 'plugin') }),
    ]);
    const roots = await collectDshSkillDirs(state);
    expect(roots).toHaveLength(1);
    // info 镜像根下直接子目录即技能（dsh discoverRoot 扫描形状）
    const root = roots[0]!;
    const children = fs.readdirSync(root);
    expect(children).toEqual(['alpha']);
    const mirrorMd = path.join(root, 'alpha', 'SKILL.md');
    expect(fs.existsSync(mirrorMd)).toBe(true);
    // info 附属资源随镜像复制
    expect(fs.existsSync(path.join(root, 'alpha', 'scripts', 'run.py'))).toBe(true);
  });

  test('frontmatter 重写为 dsh 合规：name 小写连字符 + description 必备', async () => {
    const src = seedSkillDir(
      path.join(tmpRoot, 'p', 'skills', 'beta'),
      'name: "My Beta Skill"\ntitle: Beta\ndescription: "Does things: with colon"\ndisable-model-invocation: false',
      'Body here',
    );
    const state = makeState([
      makeSkill({ id: '1', slug: 'beta', skillBaseDirAbs: src, pluginSourceName: 'p', pluginRootAbs: path.join(tmpRoot, 'p') }),
    ]);
    const roots = await collectDshSkillDirs(state);
    const md = fs.readFileSync(path.join(roots[0]!, 'beta', 'SKILL.md'), 'utf8');
    // info dsh 严格 YAML：name 严格小写连字符、description JSON 引号安全
    expect(md).toMatch(/^---\nname: beta\ndescription: "Does things: with colon"\n---/);
    expect(md).not.toContain('title:');
    expect(md).toContain('Body here');
  });

  test('whenToUse 透传、无 description 时合成兜底', async () => {
    const src = seedSkillDir(path.join(tmpRoot, 'p2', 'skills', 'gamma'), 'name: Gamma', 'g body');
    const state = makeState([
      makeSkill({ id: '1', slug: 'gamma', skillBaseDirAbs: src, pluginSourceName: 'p2', pluginRootAbs: path.join(tmpRoot, 'p2') }),
    ]);
    const roots = await collectDshSkillDirs(state);
    const md = fs.readFileSync(path.join(roots[0]!, 'gamma', 'SKILL.md'), 'utf8');
    expect(md).toMatch(/name: gamma/);
    expect(md).toMatch(/description: "yuna plugin skill gamma"/);
  });

  test('源目录缺失跳过，其余技能不受影响', async () => {
    const src = seedSkillDir(path.join(tmpRoot, 'p3', 'skills', 'ok'), 'name: Ok', 'ok body');
    const state = makeState([
      makeSkill({ id: '1', slug: 'gone', skillBaseDirAbs: path.join(tmpRoot, 'missing'), pluginSourceName: 'p3', pluginRootAbs: path.join(tmpRoot, 'p3') }),
      makeSkill({ id: '2', slug: 'ok', skillBaseDirAbs: src, pluginSourceName: 'p3', pluginRootAbs: path.join(tmpRoot, 'p3') }),
    ]);
    const roots = await collectDshSkillDirs(state);
    expect(roots).toHaveLength(1);
    expect(fs.readdirSync(roots[0]!)).toEqual(['ok']);
  });

  test('空运行态返回空列表', async () => {
    expect(await collectDshSkillDirs(makeState([]))).toEqual([]);
  });
});
