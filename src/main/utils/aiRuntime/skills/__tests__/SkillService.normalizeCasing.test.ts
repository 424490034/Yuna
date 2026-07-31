/**
 * @jest-environment node
 */
// info SkillService normalizeSkillMdCasing TDD 测试
// info 覆盖: SKILL.md 大小写规范化 — skill.md/Skill.md → SKILL.md
// info 基准参照: cherry-studio SkillService.normalizeSkillMdCasing
// info 注意: Windows 文件系统大小写不敏感,skill.md 和 SKILL.md 是同一文件
// info 因此测试重点验证函数不抛错、逻辑正确,而非严格检查文件名变化

// info mock logger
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
    description: 'test',
    version: '1.0.0',
    author: 'tester',
  }),
}));

// info mock openclaw utils/paths 避免 import.meta 报错
jest.mock('../../../openclaw/utils/paths', () => ({
  getOpenClawResolvedDir: jest.fn().mockReturnValue('/tmp/openclaw'),
}));

// info mock SkillInstaller — 保留真实导出,仅 mock 副作用方法
jest.mock('../SkillInstaller', () => {
  const actual = jest.requireActual('../SkillInstaller');
  return {
    ...actual,
    SKILLS_STORAGE_DIR: '/tmp/skills-storage',
    SKILLS_MIRROR_DIR: '/tmp/skills-mirror',
    skillInstaller: {
      install: jest.fn().mockResolvedValue(undefined),
      uninstall: jest.fn().mockResolvedValue(undefined),
      findSkillMd: actual.skillInstaller.findSkillMd.bind(actual.skillInstaller),
      computeContentHash: jest.fn().mockResolvedValue('fakehash123'),
      copyRecursive: jest.fn().mockResolvedValue(undefined),
      safeRemove: jest.fn().mockResolvedValue(undefined),
      recoverInterruptedInstalls: jest.fn().mockResolvedValue(undefined),
    },
  };
});

import * as fs from 'node:fs';
import * as path from 'node:path';
import * as os from 'node:os';

// info 动态导入待测试函数
let normalizeSkillMdCasing: (dir: string) => Promise<void>;

beforeAll(async () => {
  const mod = await import('../SkillService');
  normalizeSkillMdCasing = mod.normalizeSkillMdCasing;
});

// info 临时目录辅助
function makeTempDir(prefix: string): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), `skill-casing-${prefix}-`));
}

// info 检测是否为大小写敏感文件系统
function isCaseSensitive(): boolean {
  const dir = makeTempDir('check');
  const testPath = path.join(dir, 'CaseTest.txt');
  fs.writeFileSync(testPath, 'test');
  const existsAsLower = fs.existsSync(path.join(dir, 'casetest.txt'));
  // info 清理
  fs.rmSync(dir, { recursive: true, force: true });
  return !existsAsLower;
}

// ============================================================================
// info normalizeSkillMdCasing — SKILL.md 大小写规范化
// ============================================================================
describe('normalizeSkillMdCasing', () => {
  // info 测试用例 1: SKILL.md 已存在时不做任何操作
  it('SKILL.md 已存在时不做任何操作', async () => {
    const dir = makeTempDir('exists');
    fs.writeFileSync(path.join(dir, 'SKILL.md'), '# test');

    await normalizeSkillMdCasing(dir);

    // info 文件应保持存在且内容不变
    const content = fs.readFileSync(path.join(dir, 'SKILL.md'), 'utf-8');
    expect(content).toBe('# test');
  });

  // info 测试用例 2: 仅有小写变体时函数正常完成(不抛错)
  it('仅有小写变体时函数正常完成', async () => {
    const dir = makeTempDir('lowercase');
    fs.writeFileSync(path.join(dir, 'skill.md'), '# lowercase skill');

    // info 函数应正常完成,不抛错
    await expect(normalizeSkillMdCasing(dir)).resolves.toBeUndefined();

    // info 文件内容应保持不变
    const content = fs.readFileSync(path.join(dir, 'skill.md'), 'utf-8');
    expect(content).toBe('# lowercase skill');
  });

  // info 测试用例 3: 仅有混合大小写变体时函数正常完成
  it('仅有混合大小写变体时函数正常完成', async () => {
    const dir = makeTempDir('mixed');
    fs.writeFileSync(path.join(dir, 'Skill.md'), '# mixed case');

    await expect(normalizeSkillMdCasing(dir)).resolves.toBeUndefined();

    // info 文件内容应保持不变
    const content = fs.readFileSync(path.join(dir, 'Skill.md'), 'utf-8');
    expect(content).toBe('# mixed case');
  });

  // info 测试用例 4: 无任何技能描述符文件时不抛错
  it('无任何技能描述符文件时不抛错', async () => {
    const dir = makeTempDir('empty');

    await expect(normalizeSkillMdCasing(dir)).resolves.toBeUndefined();

    // info 目录应保持为空
    const entries = fs.readdirSync(dir);
    expect(entries).toHaveLength(0);
  });

  // info 测试用例 5: 大小写敏感系统上 skill.md 重命名为 SKILL.md
  // info 仅在大小写敏感文件系统(如 Linux)上验证实际重命名
  it('大小写敏感系统上 skill.md 应重命名为 SKILL.md', async () => {
    const caseSensitive = isCaseSensitive();
    const dir = makeTempDir('rename');
    fs.writeFileSync(path.join(dir, 'skill.md'), '# rename test');

    await normalizeSkillMdCasing(dir);

    if (caseSensitive) {
      // info 大小写敏感系统:skill.md 应被重命名为 SKILL.md
      expect(fs.existsSync(path.join(dir, 'skill.md'))).toBe(false);
      expect(fs.existsSync(path.join(dir, 'SKILL.md'))).toBe(true);
      expect(fs.readFileSync(path.join(dir, 'SKILL.md'), 'utf-8')).toBe('# rename test');
    } else {
      // info 大小写不敏感系统(Windows):文件内容应保持不变
      const content = fs.readFileSync(path.join(dir, 'skill.md'), 'utf-8');
      expect(content).toBe('# rename test');
    }
  });

  // info 测试用例 6: 目录不存在时不应抛错(静默处理)
  it('目录不存在时不应抛错', async () => {
    const dir = path.join(os.tmpdir(), `skill-casing-nonexist-${Date.now()}`);

    // info 函数应正常完成,不抛错
    await expect(normalizeSkillMdCasing(dir)).resolves.toBeUndefined();
  });
});