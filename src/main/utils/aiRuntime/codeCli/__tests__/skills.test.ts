// info 编程 CLI 内置技能同步测试（安装写入 / 内容未变跳过 / 归属校验 / 卸载 / 对账分支）

import { promises as fs } from 'node:fs';
import { join } from 'node:path';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';

import { CodeCli } from '../../../../../shared/types/codeCli';
import { CODE_CLI_TOOL_PRESET_MAP } from '../../../../../shared/data/presets/codeCliTools';
import { BinaryManager } from '../../../binary/BinaryManager';
import {
  installCliSkill,
  reconcileCliSkill,
  reconcileCliSkills,
  resolveCliSkillTargetDir,
  uninstallCliSkill,
} from '../skills';

// info 临时工作目录（模拟用户技能根目录与内置资源根目录）
let tempRoot = '';
// info 技能目录桩（覆盖 cliSkillDirs 解析结果）
let mockTargetRoot = '';

jest.mock('electron', () => ({
  app: {
    isPackaged: false,
    getAppPath: () => process.env.MOCK_APP_PATH ?? process.cwd(),
  },
}));

jest.mock('../cliSkillDirs', () => ({
  getCliSkillDir: (cli: string) =>
    cli === 'claude-code' ? process.env.MOCK_SKILL_ROOT ?? null : null,
  hasCliSkillDir: (cli: string) => cli === 'claude-code',
  listCliSkillDirs: () => [],
}));

jest.mock('../../../binary/BinaryManager', () => ({
  BinaryManager: { getToolSnapshots: jest.fn() },
}));

const mockGetToolSnapshots = BinaryManager.getToolSnapshots as jest.Mock;

// info claude-code 预设（带技能目录名）
const claudePreset = CODE_CLI_TOOL_PRESET_MAP[CodeCli.CLAUDE_CODE]!;

// info 写入内置技能资源桩
async function seedBuiltinSkill(appPath: string, folderName: string, content: string): Promise<void> {
  const dir = join(appPath, 'resources', 'code-cli-skills', folderName);
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(join(dir, 'SKILL.md'), content, 'utf8');
}

describe('CLI 内置技能同步', () => {
  beforeEach(async () => {
    jest.clearAllMocks();
    tempRoot = mkdtempSync(join(tmpdir(), 'yuan-cli-skill-'));
    mockTargetRoot = join(tempRoot, 'cli-skills');
    process.env.MOCK_APP_PATH = join(tempRoot, 'app');
    process.env.MOCK_SKILL_ROOT = mockTargetRoot;
    await seedBuiltinSkill(
      join(tempRoot, 'app'),
      'code-mate-claude-code',
      '---\nname: code-mate-claude-code\n---\nbody-v1\n',
    );
  });

  afterEach(async () => {
    delete process.env.MOCK_APP_PATH;
    delete process.env.MOCK_SKILL_ROOT;
    await fs.rm(tempRoot, { recursive: true, force: true });
  });

  it('安装写入 SKILL.md 与归属标记', async () => {
    const changed = await installCliSkill(claudePreset);
    expect(changed).toBe(true);
    const target = resolveCliSkillTargetDir(claudePreset)!;
    const md = await fs.readFile(join(target, 'SKILL.md'), 'utf8');
    expect(md).toContain('body-v1');
    const marker = JSON.parse(await fs.readFile(join(target, '.yuan-skill.json'), 'utf8'));
    expect(marker.namespace).toBe('code-cli:claude-code');
    expect(typeof marker.contentHash).toBe('string');
  });

  it('内容未变化时重复安装不写盘', async () => {
    await installCliSkill(claudePreset);
    const again = await installCliSkill(claudePreset);
    expect(again).toBe(false);
  });

  it('内容变化时刷新技能', async () => {
    await installCliSkill(claudePreset);
    await seedBuiltinSkill(
      join(tempRoot, 'app'),
      'code-mate-claude-code',
      '---\nname: code-mate-claude-code\n---\nbody-v2\n',
    );
    const changed = await installCliSkill(claudePreset);
    expect(changed).toBe(true);
    const target = resolveCliSkillTargetDir(claudePreset)!;
    expect(await fs.readFile(join(target, 'SKILL.md'), 'utf8')).toContain('body-v2');
  });

  it('目标目录属于用户自建（无归属标记）时拒绝覆盖', async () => {
    const target = resolveCliSkillTargetDir(claudePreset)!;
    await fs.mkdir(target, { recursive: true });
    await fs.writeFile(join(target, 'SKILL.md'), 'user-authored', 'utf8');

    const changed = await installCliSkill(claudePreset);
    expect(changed).toBe(false);
    expect(await fs.readFile(join(target, 'SKILL.md'), 'utf8')).toBe('user-authored');
  });

  it('归属标记不匹配时拒绝覆盖', async () => {
    const target = resolveCliSkillTargetDir(claudePreset)!;
    await fs.mkdir(target, { recursive: true });
    await fs.writeFile(join(target, 'SKILL.md'), 'other-tool', 'utf8');
    await fs.writeFile(
      join(target, '.yuan-skill.json'),
      JSON.stringify({ namespace: 'code-cli:other', contentHash: 'x' }),
      'utf8',
    );

    const changed = await installCliSkill(claudePreset);
    expect(changed).toBe(false);
    expect(await fs.readFile(join(target, 'SKILL.md'), 'utf8')).toBe('other-tool');
  });

  it('卸载移除归属匹配的技能目录', async () => {
    await installCliSkill(claudePreset);
    const target = resolveCliSkillTargetDir(claudePreset)!;
    const removed = await uninstallCliSkill(claudePreset);
    expect(removed).toBe(true);
    await expect(fs.stat(target)).rejects.toBeTruthy();
  });

  it('卸载不删除用户自建目录', async () => {
    const target = resolveCliSkillTargetDir(claudePreset)!;
    await fs.mkdir(target, { recursive: true });
    await fs.writeFile(join(target, 'SKILL.md'), 'user-authored', 'utf8');

    const removed = await uninstallCliSkill(claudePreset);
    expect(removed).toBe(false);
    expect(await fs.readFile(join(target, 'SKILL.md'), 'utf8')).toBe('user-authored');
  });

  it('未登记技能目录的工具不参与同步', async () => {
    const kimi = CODE_CLI_TOOL_PRESET_MAP[CodeCli.KIMI_CODE]!;
    expect(resolveCliSkillTargetDir(kimi)).toBeNull();
    expect(await installCliSkill(kimi)).toBe(false);
    expect(await uninstallCliSkill(kimi)).toBe(false);
  });
});

describe('reconcileCliSkill', () => {
  it('applied 时安装技能', async () => {
    tempRoot = mkdtempSync(join(tmpdir(), 'yuan-cli-skill-'));
    mockTargetRoot = join(tempRoot, 'cli-skills');
    process.env.MOCK_APP_PATH = join(tempRoot, 'app');
    process.env.MOCK_SKILL_ROOT = mockTargetRoot;
    await seedBuiltinSkill(
      join(tempRoot, 'app'),
      'code-mate-claude-code',
      '---\nname: code-mate-claude-code\n---\nbody\n',
    );
    await reconcileCliSkill(claudePreset, { status: 'applied' });
    const target = resolveCliSkillTargetDir(claudePreset)!;
    await expect(fs.stat(join(target, 'SKILL.md'))).resolves.toBeTruthy();
    await fs.rm(tempRoot, { recursive: true, force: true });
    delete process.env.MOCK_APP_PATH;
    delete process.env.MOCK_SKILL_ROOT;
  });

  it('absent 时移除技能', async () => {
    tempRoot = mkdtempSync(join(tmpdir(), 'yuan-cli-skill-'));
    mockTargetRoot = join(tempRoot, 'cli-skills');
    process.env.MOCK_APP_PATH = join(tempRoot, 'app');
    process.env.MOCK_SKILL_ROOT = mockTargetRoot;
    await seedBuiltinSkill(
      join(tempRoot, 'app'),
      'code-mate-claude-code',
      '---\nname: code-mate-claude-code\n---\nbody\n',
    );
    await installCliSkill(claudePreset);
    const target = resolveCliSkillTargetDir(claudePreset)!;
    await reconcileCliSkill(claudePreset, { status: 'absent' });
    await expect(fs.stat(target)).rejects.toBeTruthy();
    await fs.rm(tempRoot, { recursive: true, force: true });
    delete process.env.MOCK_APP_PATH;
    delete process.env.MOCK_SKILL_ROOT;
  });

  it('broken 时保持不动', async () => {
    tempRoot = mkdtempSync(join(tmpdir(), 'yuan-cli-skill-'));
    mockTargetRoot = join(tempRoot, 'cli-skills');
    process.env.MOCK_APP_PATH = join(tempRoot, 'app');
    process.env.MOCK_SKILL_ROOT = mockTargetRoot;
    await seedBuiltinSkill(
      join(tempRoot, 'app'),
      'code-mate-claude-code',
      '---\nname: code-mate-claude-code\n---\nbody\n',
    );
    await installCliSkill(claudePreset);
    const target = resolveCliSkillTargetDir(claudePreset)!;
    await reconcileCliSkill(claudePreset, { status: 'broken' });
    await expect(fs.stat(join(target, 'SKILL.md'))).resolves.toBeTruthy();
    await fs.rm(tempRoot, { recursive: true, force: true });
    delete process.env.MOCK_APP_PATH;
    delete process.env.MOCK_SKILL_ROOT;
  });
});

describe('reconcileCliSkills', () => {
  it('事实快照不可用时不抛错且不做改动', async () => {
    mockGetToolSnapshots.mockRejectedValue(new Error('query failed'));
    await expect(reconcileCliSkills()).resolves.toBeUndefined();
  });

  it('按快照逐工具对账', async () => {
    mockGetToolSnapshots.mockResolvedValue({
      [CodeCli.CLAUDE_CODE]: { fact: { status: 'absent' } },
    });
    await expect(reconcileCliSkills()).resolves.toBeUndefined();
  });
});
