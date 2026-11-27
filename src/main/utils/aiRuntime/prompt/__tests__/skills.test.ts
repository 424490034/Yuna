/**
 * skills 单测：技能生命周期（发现 → 碰撞 → 过滤 → 触发渲染）。
 * 覆盖：碰撞四象限（identical 合并 / authored 胜 installed / custom 胜 provider / 命名空间）与 ~N 后缀、
 * hide 语义、includeSkills 匹配最终名 / ignoredSkills 匹配 raw 名、managed 无条件可见、
 * inline_body 解析、parseSkillInvocation、user-invocation/autoload 模板渲染、契约索引。
 */
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import {
  loadSkills,
  resetActiveSkillsForTests,
  setActiveSkills,
  getActiveSkills,
  buildSkillSourceTable,
  collectSkillAncestorRoots,
  readClaudeMarketplaceSkillSources,
  type SkillSourceDir,
} from '../skills';
import {
  buildSkillPromptMessage,
  parseSkillInvocation,
  renderSkillPromptMessage,
} from '../skillRender';
import { compareSkillOrder, scanSkillsFromDir } from '../skillScan';
import type { Skill } from '../skillTypes';

/** 递归创建临时技能目录并写入 SKILL.md */
async function writeSkill(
  root: string,
  segments: string[],
  frontmatter: Record<string, string>,
  body: string,
): Promise<string> {
  const dir = path.join(root, ...segments);
  await fs.mkdir(dir, { recursive: true });
  const lines = Object.entries(frontmatter).map(([k, v]) => `${k}: ${v}`);
  const content = lines.length > 0 ? `---\n${lines.join('\n')}\n---\n${body}` : body;
  await fs.writeFile(path.join(dir, 'SKILL.md'), content, 'utf8');
  return dir;
}

/** 构造来源目录描述 */
function src(dir: string, provider: string, level: 'user' | 'project' = 'user'): SkillSourceDir {
  return { dir, provider, level };
}

describe('loadSkills 技能发现与碰撞', () => {
  let root: string;

  /** provider 技能根（路径含 `<label>/skills` 段，使命名空间确定为 label） */
  const pdir = (label: string): string => path.join(root, label, 'skills');

  beforeEach(async () => {
    root = await fs.mkdtemp(path.join(os.tmpdir(), 'prompt-skills-'));
    resetActiveSkillsForTests();
  });

  afterEach(async () => {
    await fs.rm(root, { recursive: true, force: true });
    resetActiveSkillsForTests();
  });

  it('enabled 总开关关闭时返回空集', async () => {
    await writeSkill(pdir('native'), ['a'], { name: 'a', description: 'A' }, '正文A');
    const out = await loadSkills({ enabled: false, sources: [src(pdir('native'), 'native')] });
    expect(out.skills).toEqual([]);
  });

  it('基本发现：目录名兜底 name、requireDescription、双目录合并', async () => {
    await writeSkill(pdir('native'), ['alpha'], { description: 'A 描述' }, '正文A');
    await writeSkill(pdir('other'), ['beta'], { name: 'beta', description: 'B 描述' }, '正文B');
    const out = await loadSkills({
      sources: [src(pdir('native'), 'native'), src(pdir('other'), 'native', 'project')],
    });
    // info frontmatter 缺 name 回退目录名；source 标签为 provider:level
    const alpha = out.skills.find((s) => s.name === 'alpha');
    expect(alpha?.source).toBe('native:user');
    expect(alpha?.description).toBe('A 描述');
    expect(out.skills.map((s) => s.name).sort()).toEqual(['alpha', 'beta']);
  });

  it('frontmatter enabled=false 的技能不发现', async () => {
    await writeSkill(pdir('native'), ['off'], { name: 'off', description: 'X', enabled: 'false' }, '正文');
    const out = await loadSkills({ sources: [src(pdir('native'), 'native')] });
    expect(out.skills).toHaveLength(0);
  });

  it('缺 description 且 requireDescription 时不发现', async () => {
    await writeSkill(pdir('native'), ['nodesc'], { name: 'nodesc' }, '正文');
    const out = await loadSkills({ sources: [src(pdir('native'), 'native')] });
    expect(out.skills).toHaveLength(0);
  });

  it('裸名含路径分隔符的技能拒收并出警告', async () => {
    await writeSkill(pdir('native'), ['bad'], { name: 'a/b', description: 'X' }, '正文');
    const out = await loadSkills({ sources: [src(pdir('native'), 'native')] });
    expect(out.skills).toHaveLength(0);
    expect(out.warnings.some((w) => w.message.includes('path separator'))).toBe(true);
  });

  it('碰撞四象限：内容完全一致时静默合并（无警告无别名）', async () => {
    await writeSkill(pdir('native'), ['same'], { name: 'same', description: 'D' }, '正文S');
    await writeSkill(pdir('other'), ['same'], { name: 'same', description: 'D' }, '正文S');
    const out = await loadSkills({
      sources: [src(pdir('native'), 'native'), src(pdir('other'), 'native', 'project')],
    });
    expect(out.skills.map((s) => s.name)).toEqual(['same']);
    expect(out.warnings).toHaveLength(0);
  });

  it('碰撞四象限：authored 胜 registry 安装（installed 让位并命名空间化 + 警告）', async () => {
    await writeSkill(pdir('p1'), ['tool'], { name: 'tool', description: 'installed 描述' }, 'installed 正文');
    await writeSkill(pdir('claude-dir'), ['tool'], { name: 'tool', description: 'authored 描述' }, 'authored 正文');
    const out = await loadSkills({
      // info skillshare（registry 安装）在前、authored 在后：authored 恒胜出；
      // info claude/skillshare 的 user 级默认关闭，测试显式 opt-in
      sources: [src(pdir('p1'), 'skillshare'), src(pdir('claude-dir'), 'claude')],
      userSourceOptIns: { skillshare: true, claude: true },
    });
    const bare = out.skills.find((s) => s.name === 'tool');
    expect(bare?.description).toBe('authored 描述');
    // info 被顶替的安装技能命名空间化为 <ns>/<name>（namespace 取 skills/ 段父目录）
    const ns = out.skills.find((s) => s.name.endsWith('/tool'));
    expect(ns?.name).toBe('p1/tool');
    expect(out.warnings.some((w) => w.message.includes('is overridden by'))).toBe(true);
  });

  it('碰撞四象限：custom 目录技能胜 provider 技能', async () => {
    await writeSkill(pdir('native'), ['mine'], { name: 'mine', description: 'provider 描述' }, 'provider 正文');
    await writeSkill(pdir('custom'), ['mine'], { name: 'mine', description: 'custom 描述' }, 'custom 正文');
    const out = await loadSkills({ sources: [src(pdir('native'), 'native')], customDirectories: [pdir('custom')] });
    const bare = out.skills.find((s) => s.name === 'mine');
    expect(bare?.description).toBe('custom 描述');
    // info 被顶替的 provider 技能命名空间化（namespace 取 skills/ 段父目录）
    expect(out.skills.some((s) => s.name === 'native/mine')).toBe(true);
  });

  it('碰撞四象限：先到者保留裸名，后来者命名空间化 + ~N 递增（同名命名空间占位）', async () => {
    // info 三个来源共享命名空间 label：首个占裸名，次个占 <ns>/<name>，第三个递增 ~2
    await writeSkill(pdir('shared'), ['dup'], { name: 'dup', description: '第一' }, '正文1');
    await writeSkill(path.join(root, 'one', 'shared', 'skills'), ['dup'], { name: 'dup', description: '第一改' }, '正文2');
    await writeSkill(path.join(root, 'two', 'shared', 'skills'), ['dup'], { name: 'dup', description: '第三' }, '正文3');
    const out = await loadSkills({
      sources: [
        src(pdir('shared'), 'native'),
        src(path.join(root, 'one', 'shared', 'skills'), 'native', 'project'),
        src(path.join(root, 'two', 'shared', 'skills'), 'native', 'project'),
      ],
    });
    expect(out.skills.find((s) => s.name === 'dup')?.description).toBe('第一');
    expect(out.skills.find((s) => s.name === 'shared/dup')?.description).toBe('第一改');
    expect(out.skills.some((s) => s.name === 'shared/dup~2')).toBe(true);
  });

  it('hide 语义：hide/disableModelInvocation 标记不进索引但仍可寻址', async () => {
    await writeSkill(pdir('native'), ['hid'], { name: 'hid', description: 'X', hide: 'true' }, '正文');
    await writeSkill(pdir('native'), ['noinv'], { name: 'noinv', description: 'Y', disableModelInvocation: 'true' }, '正文');
    const out = await loadSkills({ sources: [src(pdir('native'), 'native')] });
    const hid = out.skills.find((s) => s.name === 'hid');
    const noinv = out.skills.find((s) => s.name === 'noinv');
    // info 两开关各自独立生效：技能保留在清单中，仅 hide 标记为 true
    expect(hid?.hide).toBe(true);
    expect(noinv?.hide).toBe(true);
  });

  it('manualSkills glob 命中（raw 名或最终名）→ hide', async () => {
    await writeSkill(pdir('native'), ['auto'], { name: 'auto', description: 'A' }, '正文A');
    await writeSkill(pdir('second'), ['auto'], { name: 'auto', description: 'B' }, '正文B');
    const out = await loadSkills({
      sources: [src(pdir('native'), 'native'), src(pdir('second'), 'native', 'project')],
      manualSkills: ['auto'],
    });
    // info raw 名与命名空间化最终名均命中 manual 模式
    expect(out.skills.find((s) => s.name === 'auto')?.hide).toBe(true);
    expect(out.skills.find((s) => s.name === 'second/auto')?.hide).toBe(true);
  });

  it('ignoredSkills 按 raw 名匹配（命名空间化别名无法绕过排除）', async () => {
    await writeSkill(pdir('native'), ['gone'], { name: 'gone', description: 'A' }, '正文A');
    await writeSkill(pdir('second'), ['gone'], { name: 'gone', description: 'B' }, '正文B');
    const out = await loadSkills({
      sources: [src(pdir('native'), 'native'), src(pdir('second'), 'native', 'project')],
      ignoredSkills: ['gone'],
    });
    // info exclude 对 raw 名匹配：裸名与命名空间化别名一并排除
    expect(out.skills).toHaveLength(0);
  });

  it('includeSkills 缺省空集全通过；非空时按最终名匹配', async () => {
    // info 同名不同文：second 来源副本碰撞后命名空间化为 second/keep
    await writeSkill(pdir('native'), ['keep'], { name: 'keep', description: 'A' }, '正文A');
    await writeSkill(pdir('second'), ['keep'], { name: 'keep', description: 'B' }, '正文B');
    const all = await loadSkills({ sources: [src(pdir('native'), 'native'), src(pdir('second'), 'native', 'project')] });
    expect(all.skills.map((s) => s.name).sort()).toEqual(['keep', 'second/keep']);
    // info include 对最终名匹配：裸名模式不命中命名空间化名
    const filtered = await loadSkills({
      sources: [src(pdir('native'), 'native'), src(pdir('second'), 'native', 'project')],
      includeSkills: ['second/keep'],
    });
    expect(filtered.skills.map((s) => s.name)).toEqual(['second/keep']);
    // info include 对裸名模式仅命中裸名技能
    const bareOnly = await loadSkills({
      sources: [src(pdir('native'), 'native'), src(pdir('second'), 'native', 'project')],
      includeSkills: ['keep'],
    });
    expect(bareOnly.skills.map((s) => s.name)).toEqual(['keep']);
  });

  it('managed 技能不被禁用的高优先级同名副本遮蔽且 authored 同名仍胜出', async () => {
    await writeSkill(pdir('authored'), ['gen'], { name: 'gen', description: 'authored 描述' }, 'authored 正文');
    await writeSkill(pdir('managed'), ['gen'], { name: 'gen', description: 'managed 描述' }, 'managed 正文');
    // info authored 源禁用（claude user 级关闭）时 managed 仍无条件可见
    const disabledAuthored = await loadSkills({
      sources: [src(pdir('authored'), 'claude'), src(pdir('managed'), 'managed')],
    });
    expect(disabledAuthored.skills.map((s) => s.name)).toEqual(['gen']);
    expect(disabledAuthored.skills[0]?.description).toBe('managed 描述');
    // info authored 启用（opt-in）时同名 managed 让位
    const enabledAuthored = await loadSkills({
      sources: [src(pdir('authored'), 'claude'), src(pdir('managed'), 'managed')],
      userSourceOptIns: { claude: true },
    });
    expect(enabledAuthored.skills.map((s) => s.name)).toEqual(['gen']);
    expect(enabledAuthored.skills[0]?.description).toBe('authored 描述');
  });

  it('inline_body 兼容：frontmatter inline_body=true 解析为 inlineBody 扩展字段', async () => {
    await writeSkill(pdir('native'), ['dyn'], { name: 'dyn', description: 'X', inline_body: 'true' }, '契约正文');
    const out = await loadSkills({ sources: [src(pdir('native'), 'native')] });
    expect(out.skills[0]?.inlineBody).toBe(true);
  });

  it('disabledExtensions skill:<name> 禁用指定技能', async () => {
    await writeSkill(pdir('native'), ['offed'], { name: 'offed', description: 'X' }, '正文');
    const out = await loadSkills({ sources: [src(pdir('native'), 'native')], disabledExtensions: ['skill:offed'] });
    expect(out.skills).toHaveLength(0);
  });

  it('确定性排序：名称大小写不敏感 → 精确名（码点序）→ 路径', () => {
    expect(compareSkillOrder('Beta', 'p2', 'alpha', 'p1')).toBeGreaterThan(0);
    // info 精确名为码点序：大写先于小写
    expect(compareSkillOrder('alpha', 'p2', 'Alpha', 'p1')).toBeGreaterThan(0);
    expect(compareSkillOrder('same', 'p1', 'same', 'p2')).toBeLessThan(0);
  });
});

describe('scanSkillsFromDir 目录扫描', () => {
  let root: string;

  beforeEach(async () => {
    root = await fs.mkdtemp(path.join(os.tmpdir(), 'prompt-scan-'));
  });

  afterEach(async () => {
    await fs.rm(root, { recursive: true, force: true });
  });

  it('仅扫描一阶子目录的 SKILL.md；点开头目录跳过；目录缺失静默空集', async () => {
    await writeSkill(root, ['ok'], { name: 'ok', description: 'X' }, '正文');
    await writeSkill(root, ['.hidden'], { name: 'hid', description: 'X' }, '正文');
    await fs.writeFile(path.join(root, 'loose.md'), '非目录条目', 'utf8');
    const out = await scanSkillsFromDir({ dir: root, providerId: 'native', level: 'user', requireDescription: true });
    expect(out.items.map((s) => s.name)).toEqual(['ok']);
    const missing = await scanSkillsFromDir({
      dir: path.join(root, 'missing'),
      providerId: 'native',
      level: 'user',
    });
    expect(missing.items).toEqual([]);
    expect(missing.warnings).toEqual([]);
  });

  it('includeSelf 时目录根级 SKILL.md 也作为单技能收录', async () => {
    await writeSkill(root, [], { name: 'selfy', description: 'X' }, '正文');
    const out = await scanSkillsFromDir({
      dir: root,
      providerId: 'native',
      level: 'user',
      requireDescription: true,
      includeSelf: true,
    });
    expect(out.items.map((s) => s.name)).toEqual(['selfy']);
  });
});

describe('parseSkillInvocation 触发解析', () => {
  it('开头式 /skill:<name> 提取名称与参数', () => {
    const parsed = parseSkillInvocation('/skill:foo bar baz');
    expect(parsed?.name).toBe('foo');
    expect(parsed?.args).toBe('bar baz');
    expect(parsed?.prompt).toBe('/skill:foo bar baz');
  });

  it('嵌式 token 将前后文合并为 args', () => {
    const parsed = parseSkillInvocation('fix the bug /skill:foo focus on auth');
    expect(parsed?.name).toBe('foo');
    expect(parsed?.args).toBe('fix the bug focus on auth');
  });

  it('命名空间名（恰一段 /）可解析；深层路径仅嵌式不匹配', () => {
    // info 开头式接受任意非空白名（含命名空间与深层路径）
    expect(parseSkillInvocation('/skill:ns/foo')?.name).toBe('ns/foo');
    expect(parseSkillInvocation('/skill:a/b/c')?.name).toBe('a/b/c');
    // info 嵌式 token 恰一段 /：更深层路径永不匹配
    expect(parseSkillInvocation('x /skill:a/b/c')).toBeUndefined();
    expect(parseSkillInvocation('x /skill:ns/foo')?.name).toBe('ns/foo');
  });

  it('其他斜杠命令与本地执行前缀内不触发', () => {
    expect(parseSkillInvocation('/deploy /skill:foo')).toBeUndefined();
    expect(parseSkillInvocation('!ls /skill:foo')).toBeUndefined();
    expect(parseSkillInvocation('普通文本')).toBeUndefined();
  });
});

describe('renderSkillPromptMessage / buildSkillPromptMessage 模板渲染', () => {
  const skill = { name: 'foo', filePath: '/dir/foo/SKILL.md', baseDir: '/dir/foo' };

  it('user 触发模板逐字结构：IMPORTANT 头 + 正文 + 目录指引 + 可选 User 参数', () => {
    const built = renderSkillPromptMessage(skill, { args: '画对比图', prompt: './foo 画对比图' }, '契约正文');
    expect(built.message).toBe(
      [
        '[IMPORTANT: User invoked the "foo" skill; follow its instructions. Full skill below.]',
        '',
        '契约正文',
        '',
        '---',
        '',
        '[Skill directory: /dir/foo]',
        'Resolve relative paths in this skill (e.g. `scripts/foo.js`, `templates/config.yaml`) against this absolute directory; read referenced assets and templates; run scripts with the terminal tool when skill instructions call for it.',
        'User: 画对比图',
      ].join('\n'),
    );
    expect(built.details).toEqual({
      name: 'foo',
      path: '/dir/foo/SKILL.md',
      args: '画对比图',
      prompt: './foo 画对比图',
      lineCount: 1,
    });
  });

  it('无参数时不渲染 User 行', () => {
    const built = renderSkillPromptMessage(skill, { args: '' }, '正文');
    expect(built.message).not.toContain('User:');
    expect(built.details.args).toBeUndefined();
  });

  it('autoload 渲染保持最小溯源格式（不声明用户触发）', () => {
    const built = renderSkillPromptMessage(skill, { args: 'x' }, '正文', 'autoload');
    expect(built.message).toBe(['正文', '', '---', '', 'Skill: /dir/foo/SKILL.md', 'User: x'].join('\n'));
    expect(built.message).not.toContain('IMPORTANT');
  });

  it('buildSkillPromptMessage 读 SKILL.md 全文并渲染', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'prompt-render-'));
    try {
      const skillDir = path.join(dir, 'readme');
      await fs.mkdir(skillDir, { recursive: true });
      await fs.writeFile(path.join(skillDir, 'SKILL.md'), '---\nname: readme\n---\n正文正文', 'utf8');
      const built = await buildSkillPromptMessage(
        { name: 'readme', filePath: path.join(skillDir, 'SKILL.md'), baseDir: skillDir },
        { args: '' },
      );
      expect(built.message).toContain('正文正文');
      expect(built.details.lineCount).toBe(1);
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });
});

describe('进程级技能快照', () => {
  beforeEach(() => resetActiveSkillsForTests());
  afterEach(() => resetActiveSkillsForTests());

  it('set/get 往返与 reset 清空', () => {
    const skills: Skill[] = [{ name: 'x', description: '', filePath: '/x/SKILL.md', baseDir: '/x', source: 'native:user' }];
    setActiveSkills(skills);
    expect(getActiveSkills()).toBe(skills);
    resetActiveSkillsForTests();
    expect(getActiveSkills()).toEqual([]);
  });
});

describe('技能来源表（祖先 walk-up / 多生态 / marketplace）', () => {
  let repoRoot: string;
  let workspace: string;
  let home: string;

  beforeEach(async () => {
    repoRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'prompt-source-repo-'));
    workspace = path.join(repoRoot, 'packages', 'app');
    home = await fs.mkdtemp(path.join(os.tmpdir(), 'prompt-source-home-'));
    await fs.mkdir(workspace, { recursive: true });
    // info git 根作为祖先上溯止点
    await fs.mkdir(path.join(repoRoot, '.git'), { recursive: true });
  });

  afterEach(async () => {
    await fs.rm(repoRoot, { recursive: true, force: true });
    await fs.rm(home, { recursive: true, force: true });
  });

  it('祖先目录由近及远并在 git 根停止', async () => {
    const roots = await collectSkillAncestorRoots(workspace, home);
    expect(roots[0]).toBe(path.resolve(workspace));
    expect(roots).toContain(path.resolve(repoRoot));
    expect(roots[roots.length - 1]).toBe(path.resolve(repoRoot));
  });

  it('来源表覆盖 .agents/.codex/.github 与自定义目录', async () => {
    const custom = path.join(home, 'custom-skills');
    const table = await buildSkillSourceTable({
      root: workspace,
      home,
      customDirectories: [custom],
      managedSkillsDir: path.join(workspace, '.yuna', 'managed-skills'),
    });
    const providers = new Set(table.sources.map((source) => source.provider));
    expect(providers.has('workspace')).toBe(true);
    expect(providers.has('claude')).toBe(true);
    expect(providers.has('agents')).toBe(true);
    expect(providers.has('codex')).toBe(true);
    expect(providers.has('github')).toBe(true);
    expect(table.customDirectories).toEqual([custom]);
  });

  it('祖先 .yuna 技能与当前级技能同时发现', async () => {
    await writeSkill(path.join(repoRoot, '.yuna', 'skills'), ['ancestor'], { name: 'ancestor', description: '祖先技能' }, '祖先正文');
    await writeSkill(path.join(workspace, '.yuna', 'skills'), ['local'], { name: 'local', description: '本级技能' }, '本级正文');
    const table = await buildSkillSourceTable({ root: workspace, home });
    const out = await loadSkills({ sources: table.sources, customDirectories: table.customDirectories });
    expect(out.skills.map((skill) => skill.name).sort()).toEqual(['ancestor', 'local']);
  });

  it('Claude marketplace 注册表展开插件技能目录并保留包裹根', async () => {
    const pluginRoot = path.join(home, 'plugins', 'demo');
    await writeSkill(path.join(pluginRoot, 'skills'), ['alpha'], { name: 'alpha', description: '插件技能' }, '插件正文');
    await fs.mkdir(path.join(pluginRoot, '.claude-plugin'), { recursive: true });
    await fs.writeFile(
      path.join(pluginRoot, '.claude-plugin', 'plugin.json'),
      JSON.stringify({ skills: ['extra'] }),
      'utf8',
    );
    await writeSkill(pluginRoot, ['extra'], { name: 'extra', description: '额外技能' }, '额外正文');
    await fs.mkdir(path.join(home, '.claude', 'plugins'), { recursive: true });
    await fs.writeFile(
      path.join(home, '.claude', 'plugins', 'installed_plugins.json'),
      JSON.stringify({
        plugins: { 'demo@market': [{ installPath: pluginRoot, scope: 'user' }] },
      }),
      'utf8',
    );
    const sources = await readClaudeMarketplaceSkillSources(workspace, home);
    const dirs = sources.map((source) => path.basename(source.dir));
    expect(dirs).toEqual(expect.arrayContaining(['skills', 'extra']));
    expect(sources.every((source) => source.provider === 'claude-plugins')).toBe(true);
    expect(sources.every((source) => source.containRoot?.toLowerCase() === pluginRoot.toLowerCase())).toBe(true);
    const out = await loadSkills({ sources, userSourceOptIns: { claude: true } });
    expect(out.skills.map((skill) => skill.name).sort()).toEqual(['alpha', 'extra']);
  });
});


describe('skillshare 锁文件来源', () => {
  let root: string;
  let home: string;

  beforeEach(async () => {
    root = await fs.mkdtemp(path.join(os.tmpdir(), 'prompt-skillshare-root-'));
    home = await fs.mkdtemp(path.join(os.tmpdir(), 'prompt-skillshare-home-'));
  });

  afterEach(async () => {
    await fs.rm(root, { recursive: true, force: true });
    await fs.rm(home, { recursive: true, force: true });
  });

  it('锁定包从存储根展开为技能来源并可由 loadSkills 发现', async () => {
    const storeDir = path.join(home, '.yuna', 'skillshare', '@acme', 'demo', '1.2.3');
    await writeSkill(storeDir, [], { name: 'locked', description: '锁定技能' }, '锁定正文');
    await fs.mkdir(path.join(home, '.yuna'), { recursive: true });
    await fs.writeFile(
      path.join(home, '.yuna', 'skills.lock.json'),
      JSON.stringify({
        version: 1,
        skills: { '@acme/demo': { version: '1.2.3', integrity: 'sha512-x', resolved: '/demo' } },
      }),
      'utf8',
    );
    const table = await buildSkillSourceTable({ root, home });
    const skillshareSource = table.sources.find((source) => source.provider === 'skillshare');
    expect(skillshareSource?.dir).toBe(await fs.realpath(storeDir));
    const out = await loadSkills({ sources: table.sources, customDirectories: table.customDirectories });
    expect(out.skills.find((skill) => skill.name === 'locked')?.source).toBe('skillshare:user');
  });
});
