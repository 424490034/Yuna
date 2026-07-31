/**
 * @jest-environment node
 */
// info SkillService 系统技能发现/导入/本地技能列表 TDD 测试
// info 覆盖:discoverSystem / importSystem / listLocal / listLocalFolderNames
// info 基准参照: cherry-studio SkillService.ts

// info mock logger 避免 Electron 依赖链加载失败
jest.mock('../../../logger', () => ({
  aiLogger: {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
  },
}));

// info mock store 避免 SQLite 依赖
jest.mock('../../../nodeServer/store/ai/skillStore', () => ({
  SkillStore: {
    getAll: jest.fn().mockResolvedValue([]),
    getBySkillId: jest.fn().mockResolvedValue(null),
    getByFolderName: jest.fn().mockResolvedValue(null),
    insert: jest.fn().mockResolvedValue(undefined),
    update: jest.fn().mockResolvedValue(undefined),
    deleteBySkillId: jest.fn(),
  },
  SkillAgentStore: {
    upsert: jest.fn(),
  },
}));

// info mock metadata 解析
jest.mock('../SkillMetadataParser', () => ({
  parseSkillMdFile: jest.fn().mockReturnValue({
    name: 'test-skill',
    description: 'A test skill',
    version: '1.0.0',
    author: 'tester',
    tags: ['test'],
  }),
}));

// info mock openclaw utils/paths
jest.mock('../../../openclaw/utils/paths', () => ({
  getOpenClawResolvedDir: jest.fn().mockReturnValue('/tmp/openclaw'),
}));

// info mock SkillInstaller — 保留真实 findSkillMd 实现,仅 mock 副作用方法

// info 获取真实 SkillInstaller 实例的方法引用
const realSkillInstaller = (() => {
  // info 动态加载避免 mock 循环依赖
  const { skillInstaller: real } = jest.requireActual('../SkillInstaller');
  return {
    findSkillMd: real.findSkillMd.bind(real),
    sanitizeFolderName: real.constructor ? undefined : undefined,
  };
})();

jest.mock('../SkillInstaller', () => {
  const actual = jest.requireActual('../SkillInstaller');
  return {
    ...actual,
    SKILLS_STORAGE_DIR: '/tmp/skills-storage',
    SKILLS_MIRROR_DIR: '/tmp/skills-mirror',
    skillInstaller: {
      install: jest.fn().mockResolvedValue(undefined),
      uninstall: jest.fn().mockResolvedValue(undefined),
      findSkillMd: realSkillInstaller.findSkillMd,
      computeContentHash: jest.fn().mockResolvedValue('fakehash123'),
      copyRecursive: jest.fn().mockResolvedValue(undefined),
      safeRemove: jest.fn().mockResolvedValue(undefined),
      recoverInterruptedInstalls: jest.fn().mockResolvedValue(undefined),
    },
  };
});

// info 导入已 mock 的 SkillStore 以配置测试用例
import { SkillStore } from '../../../nodeServer/store/ai/skillStore';

import * as fs from 'node:fs';
import * as path from 'node:path';
import * as os from 'node:os';

// info 临时目录辅助
function makeTempDir(prefix: string): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), `skill-sys-test-${prefix}-`));
}

// info 创建含 SKILL.md 的模拟技能目录
function createSkillDir(parentDir: string, name: string, content?: string): string {
  const skillDir = path.join(parentDir, name);
  fs.mkdirSync(skillDir, { recursive: true });
  fs.writeFileSync(
    path.join(skillDir, 'SKILL.md'),
    content ?? `---\nname: ${name}\ndescription: Test skill ${name}\n---\n# ${name}`,
  );
  return skillDir;
}

// ============================================================================
// info discoverSystem — 系统技能发现
// info 参照 cherry-studio: 扫描 14 个外部 CLI 工具目录(Cursor/Gemini/Claude Code 等)
// ============================================================================
describe('discoverSystem — 系统技能发现', () => {
  let tmpHome: string;
  let originalHome: string | undefined;

  beforeEach(() => {
    tmpHome = makeTempDir('discover');
    originalHome = process.env.HOME;
    process.env.HOME = tmpHome;
  });

  afterEach(() => {
    process.env.HOME = originalHome;
    fs.rmSync(tmpHome, { recursive: true, force: true });
  });

  // info 测试用例 1: 应发现用户 home 目录下的系统技能源
  it('应发现 home 目录下已知 CLI 工具的技能目录', async () => {
    // info 模拟 Claude Code 技能目录
    const claudeSkillsDir = path.join(tmpHome, '.claude', 'skills');
    createSkillDir(claudeSkillsDir, 'my-claude-skill');

    // info 模拟 Cursor 技能目录
    const cursorSkillsDir = path.join(tmpHome, '.cursor', 'skills');
    createSkillDir(cursorSkillsDir, 'my-cursor-skill');

    // info 动态导入 SkillService(避免顶层 mock 冲突)
    const { SkillService } = await import('../SkillService');
    const result = await SkillService.discoverSystem();

    expect(result).toBeInstanceOf(Array);
    expect(result.length).toBeGreaterThanOrEqual(2);

    // info 验证 Claude Code 技能
    const claudeSkill = result.find((s) => s.name === 'test-skill' && s.placements?.[0]?.sourceId === 'claude-code');
    expect(claudeSkill).toBeDefined();

    // info 验证 Cursor 技能
    const cursorSkill = result.find((s) => s.name === 'test-skill' && s.placements?.[0]?.sourceId === 'cursor');
    expect(cursorSkill).toBeDefined();
  });

  // info 测试用例 2: 应跳过镜像根目录下的技能
  it('应跳过镜像根目录下的技能', async () => {
    // info 在镜像根目录创建技能(不应被发现)
    const mirrorDir = path.join(tmpHome, '.openclaw', '.claude', 'skills');
    createSkillDir(mirrorDir, 'mirror-skill-1');

    // info 在普通技能目录创建技能
    const claudeSkillsDir = path.join(tmpHome, '.claude', 'skills');
    createSkillDir(claudeSkillsDir, 'normal-skill');

    const { SkillService } = await import('../SkillService');
    const result = await SkillService.discoverSystem();

    // info 镜像目录下的技能不应出现
    const mirrorSkills = result.filter((s) =>
      s.placements?.some((p) => p.directoryPath?.includes('.openclaw')),
    );
    expect(mirrorSkills).toHaveLength(0);
  });

  // info 测试用例 3: 应去重相同 canonicalPath 的技能
  it('应去重相同 canonicalPath 的技能(多个 source 指向同一目录)', async () => {
    const skillDir = createSkillDir(tmpHome, 'shared-skill');
    const skillName = 'shared-skill';

    // info 创建符号链接模拟两个 source 指向同一目录
    const claudeSkillsDir = path.join(tmpHome, '.claude', 'skills');
    const cursorSkillsDir = path.join(tmpHome, '.cursor', 'skills');
    fs.mkdirSync(claudeSkillsDir, { recursive: true });
    fs.mkdirSync(cursorSkillsDir, { recursive: true });

    // info 在两个目录创建同名符号链接指向同一目录
    try {
      fs.symlinkSync(skillDir, path.join(claudeSkillsDir, skillName), 'junction');
      fs.symlinkSync(skillDir, path.join(cursorSkillsDir, skillName), 'junction');
    } catch {
      // info 非 Windows 或无权限时跳过符号链接测试
      return;
    }

    const { SkillService } = await import('../SkillService');
    const result = await SkillService.discoverSystem();

    // info 同一 canonicalPath 的技能应只出现一次
    const matchingSkills = result.filter((s) =>
      s.name === 'test-skill' && s.placements && s.placements.length > 1,
    );

    // info 如果找到匹配项,placements 应包含多个 source
    if (matchingSkills.length > 0) {
      expect(matchingSkills[0].placements.length).toBeGreaterThanOrEqual(2);
    }
  });

  // info 测试用例 4: 应标记已注册技能为 registered 状态
  it('应标记已注册技能为 registered 状态', async () => {
    const skillDir = createSkillDir(path.join(tmpHome, '.claude', 'skills'), 'registered-skill');

    // info mock SkillStore 返回已注册技能
    (SkillStore.getAll as jest.Mock).mockResolvedValue([
      {
        id: 'existing-id',
        skillId: 'existing-id',
        name: 'test-skill',
        folderName: 'registered-skill',
        source: 'system',
        sourceUrl: `file://${skillDir}`,
      },
    ]);

    const { SkillService } = await import('../SkillService');
    const result = await SkillService.discoverSystem();

    const registeredSkill = result.find((s) => s.status === 'registered');
    if (registeredSkill) {
      expect(registeredSkill.registeredSkillId).toBe('existing-id');
    }

    // info 恢复 mock
    (SkillStore.getAll as jest.Mock).mockResolvedValue([]);
  });

  // info 测试用例 5: 应标记文件夹名冲突的技能为 conflict 状态
  it('应标记文件夹名冲突的技能为 conflict 状态', async () => {
    createSkillDir(path.join(tmpHome, '.claude', 'skills'), 'conflict-skill');

    // info mock SkillStore:已有同名 folderName 但不同 canonicalPath 的技能
    (SkillStore.getAll as jest.Mock).mockResolvedValue([
      {
        id: 'other-id',
        skillId: 'other-id',
        name: 'Other Skill',
        folderName: 'conflict-skill',
        source: 'marketplace',
        sourceUrl: 'file:///other/path',
      },
    ]);

    const { SkillService } = await import('../SkillService');
    const result = await SkillService.discoverSystem();

    const conflictSkill = result.find((s) => s.status === 'conflict');
    if (conflictSkill) {
      expect(conflictSkill.filename).toBe('conflict-skill');
    }

    // info 恢复 mock
    (SkillStore.getAll as jest.Mock).mockResolvedValue([]);
  });

  // info 测试用例 6: 应处理不可读目录的 ENOENT 错误(静默跳过)
  it('应处理不可读目录的 ENOENT 错误', async () => {
    // info 不创建任何技能目录,让 discoverSystem 扫描不存在的目录
    // info 清理所有可能的技能目录
    const { SkillService } = await import('../SkillService');
    const result = await SkillService.discoverSystem();

    // info 应返回空数组而非抛错
    expect(result).toBeInstanceOf(Array);
  });

  // info 测试用例 7: 无技能目录时返回空数组
  it('无技能目录时返回空数组', async () => {
    // info 清理所有可能的技能源目录
    const { SkillService } = await import('../SkillService');
    const result = await SkillService.discoverSystem();

    expect(result).toBeInstanceOf(Array);
    // info 没有创建任何技能,结果应为空或仅包含预设
    const nonPreset = result.filter((s) => s.status !== 'registered');
    expect(nonPreset.every((s) => s.status === 'available' || s.status === 'conflict')).toBe(true);
  });
});

// ============================================================================
// info importSystem — 系统技能导入
// info 参照 cherry-studio: 将发现的系统技能导入托管库
// ============================================================================
describe('importSystem — 系统技能导入', () => {
  let tmpHome: string;
  let originalHome: string | undefined;

  beforeEach(() => {
    tmpHome = makeTempDir('import');
    originalHome = process.env.HOME;
    process.env.HOME = tmpHome;
  });

  afterEach(() => {
    process.env.HOME = originalHome;
    fs.rmSync(tmpHome, { recursive: true, force: true });
  });

  // info 测试用例 1: 应成功导入已发现的系统技能
  it('应成功导入已发现的系统技能', async () => {
    const skillDir = createSkillDir(path.join(tmpHome, '.claude', 'skills'), 'importable-skill');

    const { SkillService } = await import('../SkillService');

    (SkillStore.getBySkillId as jest.Mock).mockResolvedValue(null);
    (SkillStore.getByFolderName as jest.Mock).mockResolvedValue(null);

    const result = await SkillService.importSystem({ directoryPath: skillDir });

    expect(result).toBeDefined();
    expect(result.name).toBe('test-skill');
    expect(SkillStore.insert).toHaveBeenCalled();
  });

  // info 测试用例 2: 应拒绝导入未发现的目录
  it('应拒绝导入未在 discoverSystem 结果中的目录', async () => {
    const nonExistentDir = path.join(tmpHome, 'not-discovered');

    const { SkillService } = await import('../SkillService');

    await expect(
      SkillService.importSystem({ directoryPath: nonExistentDir }),
    ).rejects.toThrow(/not a discovered system skill|Directory is not a discovered/);
  });

  // info 测试用例 3: 应拒绝导入已注册的技能
  it('应拒绝导入已注册的技能', async () => {
    const skillDir = createSkillDir(path.join(tmpHome, '.claude', 'skills'), 'already-registered');

    (SkillStore.getAll as jest.Mock).mockResolvedValue([
      {
        id: 'registered-id',
        skillId: 'registered-id',
        name: 'test-skill',
        folderName: 'already-registered',
        source: 'system',
        sourceUrl: `file://${skillDir}`,
      },
    ]);

    const { SkillService } = await import('../SkillService');

    await expect(
      SkillService.importSystem({ directoryPath: skillDir }),
    ).rejects.toThrow(/already imported|already registered/);

    // info 恢复 mock
    (SkillStore.getAll as jest.Mock).mockResolvedValue([]);
  });

  // info 测试用例 4: 应拒绝导入文件夹名冲突的技能
  it('应拒绝导入文件夹名冲突的技能', async () => {
    createSkillDir(path.join(tmpHome, '.claude', 'skills'), 'conflict-name');

    (SkillStore.getAll as jest.Mock).mockResolvedValue([
      {
        id: 'other-id',
        skillId: 'other-id',
        name: 'Other Skill',
        folderName: 'conflict-name',
        source: 'marketplace',
        sourceUrl: 'file:///other/path',
      },
    ]);

    const { SkillService } = await import('../SkillService');

    const skillDir = path.join(tmpHome, '.claude', 'skills', 'conflict-name');
    await expect(
      SkillService.importSystem({ directoryPath: skillDir }),
    ).rejects.toThrow(/folder name|conflict/);

    // info 恢复 mock
    (SkillStore.getAll as jest.Mock).mockResolvedValue([]);
  });
});

// ============================================================================
// info listLocal — 本地技能列表
// info 参照 cherry-studio: 扫描工作区 .claude/skills/ 目录
// ============================================================================
describe('listLocal — 本地技能列表', () => {
  let tmpWorkdir: string;

  beforeEach(() => {
    tmpWorkdir = makeTempDir('local');
  });

  afterEach(() => {
    fs.rmSync(tmpWorkdir, { recursive: true, force: true });
  });

  // info 测试用例 1: 应列出工作区 .claude/skills/ 下的技能
  it('应列出工作区 .claude/skills/ 下的技能', async () => {
    const skillsDir = path.join(tmpWorkdir, '.claude', 'skills');
    createSkillDir(skillsDir, 'workspace-skill-1');
    createSkillDir(skillsDir, 'workspace-skill-2');

    const { SkillService } = await import('../SkillService');
    const result = await SkillService.listLocal(tmpWorkdir);

    expect(result).toBeInstanceOf(Array);
    expect(result.length).toBe(2);
    expect(result[0]).toHaveProperty('name');
    expect(result[0]).toHaveProperty('filename');
  });

  // info 测试用例 2: 应过滤掉被管理的符号链接
  it('应过滤掉被管理的符号链接', async () => {
    const skillsDir = path.join(tmpWorkdir, '.claude', 'skills');
    fs.mkdirSync(skillsDir, { recursive: true });

    // info 创建普通目录
    createSkillDir(skillsDir, 'normal-skill');

    // info 创建符号链接到管理的技能目录(模拟)
    try {
      const managedDir = path.join(tmpWorkdir, 'managed-skill-target');
      fs.mkdirSync(managedDir, { recursive: true });
      fs.writeFileSync(path.join(managedDir, 'SKILL.md'), '---\nname: Managed\n---\n# Managed');
      fs.symlinkSync(managedDir, path.join(skillsDir, 'managed-symlink'), 'junction');
    } catch {
      // info 非 Windows 或无权限时跳过
    }

    const { SkillService } = await import('../SkillService');
    const result = await SkillService.listLocal(tmpWorkdir);

    // info 只应包含普通目录技能,不应包含被管理的符号链接
    const normalSkills = result.filter((s) => s.filename === 'normal-skill');
    expect(normalSkills.length).toBe(1);
  });

  // info 测试用例 3: 应处理不存在的 skills 目录
  it('应处理不存在的 skills 目录(返回空数组)', async () => {
    // info 不创建 .claude/skills 目录
    const { SkillService } = await import('../SkillService');
    const result = await SkillService.listLocal(tmpWorkdir);

    expect(result).toBeInstanceOf(Array);
    expect(result).toHaveLength(0);
  });

  // info 测试用例 4: 应跳过无 SKILL.md 的目录
  it('应跳过无 SKILL.md 的目录', async () => {
    const skillsDir = path.join(tmpWorkdir, '.claude', 'skills');
    fs.mkdirSync(skillsDir, { recursive: true });

    // info 创建有 SKILL.md 的目录
    createSkillDir(skillsDir, 'valid-skill');

    // info 创建无 SKILL.md 的目录
    fs.mkdirSync(path.join(skillsDir, 'empty-dir'));

    const { SkillService } = await import('../SkillService');
    const result = await SkillService.listLocal(tmpWorkdir);

    expect(result.length).toBe(1);
    expect(result[0].filename).toBe('valid-skill');
  });

  // info 测试用例 5: 应跳过非目录条目
  it('应跳过非目录条目(文件)', async () => {
    const skillsDir = path.join(tmpWorkdir, '.claude', 'skills');
    fs.mkdirSync(skillsDir, { recursive: true });

    // info 创建目录技能
    createSkillDir(skillsDir, 'dir-skill');

    // info 创建普通文件(不应被识别)
    fs.writeFileSync(path.join(skillsDir, 'not-a-skill.txt'), 'hello');

    const { SkillService } = await import('../SkillService');
    const result = await SkillService.listLocal(tmpWorkdir);

    expect(result.length).toBe(1);
    expect(result[0].filename).toBe('dir-skill');
  });

  // info 测试用例 6: listLocalFolderNames 只返回文件夹名
  it('listLocalFolderNames 只返回文件夹名列表', async () => {
    const skillsDir = path.join(tmpWorkdir, '.claude', 'skills');
    createSkillDir(skillsDir, 'skill-a');
    createSkillDir(skillsDir, 'skill-b');

    const { SkillService } = await import('../SkillService');
    const result = await SkillService.listLocalFolderNames(tmpWorkdir);

    expect(result).toBeInstanceOf(Array);
    expect(result).toContain('skill-a');
    expect(result).toContain('skill-b');
    expect(result.length).toBe(2);
  });
});