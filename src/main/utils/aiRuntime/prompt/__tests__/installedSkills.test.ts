/**
 * installedSkills 单测：项目技能装载器（skill:// 数据源落地面）。
 * 覆盖：双源合并（用户优先）、偏好链（SQLite > openclaw.json > 默认）、
 * 继承开关强制禁用、.yuanx-preinstalled 来源标记、inline_body 解析、缺 name 回退目录名。
 */
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';

/** 可变 mock 状态（mock 工厂延迟读取） */
const mockState = {
  bundledRoot: '',
  configs: {} as Record<string, { enabled?: boolean }>,
  prefs: [] as Array<{ slug: string; enabled: boolean }>,
  inherit: true,
};

jest.mock('../../../openclaw/utils/skill-config', () => ({
  getAllSkillConfigs: jest.fn(async () => mockState.configs),
}));

jest.mock('../../../openclaw/utils/paths', () => ({
  getOpenClawResolvedDir: jest.fn(() => mockState.bundledRoot),
}));

jest.mock('../../../nodeServer/store/ai/skillManager', () => ({
  SkillManagerStore: {
    getAllPreferences: jest.fn(async () => mockState.prefs),
    getInherit: jest.fn(async () => mockState.inherit),
  },
}));

jest.mock('../../../logger', () => ({
  aiLogger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() },
}));

/** 写入技能目录（SKILL.md + 可选预装标记） */
async function writeSkill(
  root: string,
  slug: string,
  frontmatter: Record<string, string>,
  body: string,
  preinstalled = false,
): Promise<void> {
  const dir = path.join(root, slug);
  await fs.mkdir(dir, { recursive: true });
  const lines = Object.entries(frontmatter).map(([k, v]) => `${k}: ${v}`);
  const content = lines.length > 0 ? `---\n${lines.join('\n')}\n---\n${body}` : body;
  await fs.writeFile(path.join(dir, 'SKILL.md'), content, 'utf8');
  if (preinstalled) {
    await fs.writeFile(path.join(dir, '.yuanx-preinstalled.json'), '{}', 'utf8');
  }
}

/** 动态装载被测模块（SKILLS_DIR 常量在模块加载时由 env 推导，需先置 env 再导入） */
async function loadModule(): Promise<typeof import('../installedSkills')> {
  jest.resetModules();
  return (await import('../installedSkills')) as typeof import('../installedSkills');
}

describe('loadInstalledSkills 项目技能装载器', () => {
  let userHome: string;
  let tmpRoot: string;

  beforeEach(async () => {
    tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'prompt-installed-'));
    userHome = await fs.mkdtemp(path.join(os.tmpdir(), 'prompt-home-'));
    // info 用户技能根 ~/.openclaw/skills 由 env 推导（模块常量在导入时冻结）
    process.env.HOME = userHome;
    process.env.USERPROFILE = userHome;
    mockState.bundledRoot = tmpRoot;
    mockState.configs = {};
    mockState.prefs = [];
    mockState.inherit = true;
  });

  afterEach(async () => {
    await fs.rm(tmpRoot, { recursive: true, force: true });
    await fs.rm(userHome, { recursive: true, force: true });
  });

  it('双源合并：用户目录优先，内置目录补充且不覆盖同名', async () => {
    const userSkills = path.join(userHome, '.openclaw', 'skills');
    await writeSkill(userSkills, 'x', { name: 'x', description: '用户版' }, '用户正文');
    await writeSkill(path.join(mockState.bundledRoot, 'skills'), 'x', { name: 'x', description: '内置版' }, '内置正文');
    await writeSkill(path.join(mockState.bundledRoot, 'skills'), 'b', { name: 'b', description: '内置独有' }, '内置正文');
    const { loadInstalledSkills } = await loadModule();
    const skills = await loadInstalledSkills();
    const x = skills.find((s) => s.slug === 'x');
    expect(x?.description).toBe('用户版');
    expect(x?.source).toBe('installed');
    const b = skills.find((s) => s.slug === 'b');
    expect(b?.source).toBe('bundled');
    expect(skills).toHaveLength(2);
  });

  it('偏好链：SQLite 偏好 > openclaw.json > 默认启用', async () => {
    const userSkills = path.join(userHome, '.openclaw', 'skills');
    await writeSkill(userSkills, 'a', { name: 'a', description: 'A' }, '正文');
    await writeSkill(userSkills, 'b', { name: 'b', description: 'B' }, '正文');
    await writeSkill(userSkills, 'c', { name: 'c', description: 'C' }, '正文');
    mockState.prefs = [{ slug: 'a', enabled: false }];
    mockState.configs = { b: { enabled: false }, a: { enabled: true } };
    const { loadInstalledSkills } = await loadModule();
    const skills = await loadInstalledSkills();
    // info SQLite 偏好压过 openclaw.json
    expect(skills.find((s) => s.slug === 'a')?.enabled).toBe(false);
    expect(skills.find((s) => s.slug === 'b')?.enabled).toBe(false);
    expect(skills.find((s) => s.slug === 'c')?.enabled).toBe(true);
  });

  it('inheritOpenclaw=false 时内置技能强制禁用（用户技能不受影响）', async () => {
    const userSkills = path.join(userHome, '.openclaw', 'skills');
    await writeSkill(userSkills, 'u', { name: 'u', description: 'U' }, '正文');
    await writeSkill(path.join(mockState.bundledRoot, 'skills'), 'b', { name: 'b', description: 'B' }, '正文');
    mockState.inherit = false;
    mockState.prefs = [{ slug: 'b', enabled: true }];
    const { loadInstalledSkills } = await loadModule();
    const skills = await loadInstalledSkills();
    expect(skills.find((s) => s.slug === 'b')?.enabled).toBe(false);
    expect(skills.find((s) => s.slug === 'u')?.enabled).toBe(true);
  });

  it('.yuanx-preinstalled.json 标记目录来源为 managed', async () => {
    const userSkills = path.join(userHome, '.openclaw', 'skills');
    await writeSkill(userSkills, 'pre', { name: 'pre', description: 'P' }, '正文', true);
    await writeSkill(userSkills, 'own', { name: 'own', description: 'O' }, '正文');
    const { loadInstalledSkills } = await loadModule();
    const skills = await loadInstalledSkills();
    expect(skills.find((s) => s.slug === 'pre')?.source).toBe('managed');
    expect(skills.find((s) => s.slug === 'own')?.source).toBe('installed');
  });

  it('只解析技能根 SKILL.md：子目录中的技能不会覆盖根技能', async () => {
    const userSkills = path.join(userHome, '.openclaw', 'skills');
    await writeSkill(userSkills, 'root', { name: 'root', description: '根技能' }, '根正文');
    // info 子目录里再放一个名字排序更靠前的技能：旧实现会把它当成根技能返回
    await writeSkill(path.join(userSkills, 'root'), 'aaa', { name: 'aaa', description: '嵌套技能' }, '嵌套正文');
    const { loadInstalledSkills } = await loadModule();
    const skills = await loadInstalledSkills();
    const root = skills.find((s) => s.slug === 'root');
    expect(root?.name).toBe('root');
    expect(root?.systemPromptFragment).toBe('根正文');
    expect(skills.some((s) => s.slug === 'aaa')).toBe(false);
  });

  it('inline_body=true 解析为 inlineBody；缺 name 回退目录名；checksum 为 8 位 hex', async () => {
    const userSkills = path.join(userHome, '.openclaw', 'skills');
    await writeSkill(userSkills, 'dyn', { name: 'dyn', description: 'D', inline_body: 'true' }, '契约正文');
    await writeSkill(userSkills, 'noname', { description: 'N' }, '正文');
    const { loadInstalledSkills } = await loadModule();
    const skills = await loadInstalledSkills();
    const dyn = skills.find((s) => s.slug === 'dyn');
    expect(dyn?.inlineBody).toBe(true);
    expect(dyn?.systemPromptFragment).toBe('契约正文');
    const noname = skills.find((s) => s.slug === 'noname');
    // info frontmatter 缺 name 回退目录名
    expect(noname?.name).toBe('noname');
    expect(skills.every((s) => /^[0-9a-f]{8}$/.test(s.checksum))).toBe(true);
  });

  it('loadEnabledInstalledSkills 仅返回启用技能', async () => {
    const userSkills = path.join(userHome, '.openclaw', 'skills');
    await writeSkill(userSkills, 'on', { name: 'on', description: 'A' }, '正文');
    await writeSkill(userSkills, 'off', { name: 'off', description: 'B' }, '正文');
    mockState.prefs = [{ slug: 'off', enabled: false }];
    const { loadEnabledInstalledSkills } = await loadModule();
    const skills = await loadEnabledInstalledSkills();
    expect(skills.map((s) => s.slug)).toEqual(['on']);
  });
});
