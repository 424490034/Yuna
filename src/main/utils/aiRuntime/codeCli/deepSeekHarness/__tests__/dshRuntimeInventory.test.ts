// info DSH 运行时资产反向盘点单元测试（方案3）
// info 覆盖 profile bundle 扫描、技能两层发现、.system 跳过与 patch customSkillDirs 提取

import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { collectDshRuntimeInventory } from '../dshRuntimeInventory';

describe('collectDshRuntimeInventory', () => {
  let dshHome: string;

  beforeEach(async () => {
    dshHome = await mkdtemp(path.join(tmpdir(), 'dsh-inventory-'));
  });

  afterEach(async () => {
    await rm(dshHome, { recursive: true, force: true });
  });

  it('扫描 profile package.json 的 dependencies 与 bundles 激活表', async () => {
    const profileDir = path.join(dshHome, 'profiles', 'web');
    await mkdir(path.join(profileDir, 'node_modules', '@deepseek-ai', 'dsh-base'), { recursive: true });
    await writeFile(
      path.join(profileDir, 'package.json'),
      JSON.stringify({
        dependencies: { '@deepseek-ai/dsh-base': '0.2.0-rc.2', 'third-party-plugin': '1.0.0' },
        dsh: { profile: { bundles: ['@deepseek-ai/dsh-base'] } },
      }),
      'utf8',
    );
    await writeFile(
      path.join(profileDir, 'node_modules', '@deepseek-ai', 'dsh-base', 'package.json'),
      JSON.stringify({ version: '0.2.0-rc.2' }),
      'utf8',
    );

    const inventory = await collectDshRuntimeInventory(dshHome);

    expect(inventory.plugins).toEqual([
      { name: '@deepseek-ai/dsh-base', version: '0.2.0-rc.2', active: true, profile: 'web' },
      { name: 'third-party-plugin', version: 'unknown', active: false, profile: 'web' },
    ]);
  });

  it('扫描 $DSH_HOME/skills 用户技能根（目录式与平铺式），跳过 .system', async () => {
    const skillsRoot = path.join(dshHome, 'skills');
    await mkdir(path.join(skillsRoot, '.system', 'builtin'), { recursive: true });
    await mkdir(path.join(skillsRoot, 'my-skill'), { recursive: true });
    await writeFile(
      path.join(skillsRoot, 'my-skill', 'SKILL.md'),
      '---\nname: my-skill\ndescription: My custom skill\n---\nbody',
      'utf8',
    );
    await writeFile(
      path.join(skillsRoot, 'flat-skill.md'),
      '---\nname: flat-skill\ndescription: Flat style skill\n---\nbody',
      'utf8',
    );

    const inventory = await collectDshRuntimeInventory(dshHome);

    expect(inventory.skills.map((s) => s.name).sort()).toEqual(['flat-skill', 'my-skill']);
    expect(inventory.skills.every((s) => s.source === 'user-dsh')).toBe(true);
    // info .system 内置技能不进用户资产清单
    expect(inventory.skills.some((s) => s.dir.includes('.system'))).toBe(false);
  });

  it('提取本应用注入 patch 行的 customSkillDirs 并扫描 custom 技能', async () => {
    const customRoot = path.join(dshHome, 'mirror');
    await mkdir(path.join(customRoot, 'contrib-skill'), { recursive: true });
    await writeFile(
      path.join(customRoot, 'contrib-skill', 'SKILL.md'),
      '---\nname: contrib-skill\ndescription: From yuna mirror\n---\nbody',
      'utf8',
    );
    const profileDir = path.join(dshHome, 'profiles', 'web');
    await mkdir(profileDir, { recursive: true });
    await writeFile(
      path.join(profileDir, 'cordis.patch.yml'),
      [
        '- id: llm-pi-ai',
        "  name: '@deepseek-ai/dsh-llm-pi-ai'",
        '- insert:',
        '    - id: skill-filesystem-yuna',
        "      name: '@deepseek-ai/dsh-skill-filesystem'",
        '      config:',
        '        providerName: filesystem-yuna',
        '        customSkillDirs:',
        `          - ${customRoot.replace(/\\/g, '\\\\')}`,
        '- insert:',
        '    - id: other-instance',
        "      name: '@deepseek-ai/dsh-skill-filesystem'",
        '      config:',
        '        customSkillDirs:',
        '          - D:\\\\not-scanned',
      ].join('\n'),
      'utf8',
    );

    const inventory = await collectDshRuntimeInventory(dshHome);

    // info 仅识别本应用固定 id 的实例行；用户自有 other-instance 不纳入
    expect(inventory.skills).toHaveLength(1);
    expect(inventory.skills[0]?.name).toBe('contrib-skill');
    expect(inventory.skills[0]?.source).toBe('custom');
  });

  it('空 home / 缺失 profile 返回空清单不抛错', async () => {
    const inventory = await collectDshRuntimeInventory(dshHome);
    expect(inventory).toEqual({ plugins: [], skills: [] });
  });
});
