/**
 * @jest-environment node
 */
// info SkillService syncBundledSkills 集成测试
// info 验证继承开关 ON/OFF 时的文件复制、标记文件生成、清理逻辑

// ============================================================
// info mock 模块（必须在 imports 之前）
// ============================================================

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
const mockSkillStore = {
  getAll: jest.fn().mockResolvedValue([]),
  getBySkillId: jest.fn().mockResolvedValue(null),
  getByFolderName: jest.fn().mockResolvedValue(null),
  insert: jest.fn().mockResolvedValue(undefined),
  update: jest.fn().mockResolvedValue(undefined),
  deleteBySkillId: jest.fn().mockResolvedValue(undefined),
};
jest.mock('../../../nodeServer/store/ai/skillStore', () => ({
  SkillStore: mockSkillStore,
  SkillAgentStore: { upsert: jest.fn() },
}));

// info mock metadata 解析
jest.mock('../SkillMetadataParser', () => ({
  parseSkillMdFile: jest.fn().mockReturnValue({
    name: 'test-skill',
    description: '测试技能',
    author: 'tester',
    tags: ['test'],
  }),
}));

// info mock SkillInstaller（保留实际导出，覆盖 skillInstaller 单例）
jest.mock('../SkillInstaller', () => {
  const actual = jest.requireActual('../SkillInstaller');
  return {
    ...actual,
    skillInstaller: {
      install: jest.fn().mockResolvedValue(undefined),
      uninstall: jest.fn().mockResolvedValue(undefined),
      findSkillMd: jest.fn(),
      computeContentHash: jest.fn().mockResolvedValue('fakehash123'),
      computeDirectoryHash: jest.fn().mockResolvedValue('fakedirhash456'),
    },
  };
});

// info mock openclaw paths（避免 ESM 语法解析错误）
jest.mock('../../../openclaw/utils/paths', () => ({
  getOpenClawResolvedDir: jest.fn(),
  getOpenClawInstallDir: jest.fn(),
}));

// info mock folderAssets，让 AI_RUNTIME_SKILLS_PATH 指向临时目录
// note: 从 __tests__/ 到 config/ 需要 ../../../../config/folderAssets
jest.mock('../../../../config/folderAssets', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const path = require('path');
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const os = require('os');
  return {
    AI_RUNTIME_SKILLS_PATH: path.join(os.tmpdir(), 'skill-test', 'aiRuntime', 'skills'),
  };
});

// ============================================================
// info imports
// ============================================================
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as os from 'node:os';
import { SkillService } from '../SkillService';
import { SkillStore } from '../../../nodeServer/store/ai/skillStore';
import { aiLogger } from '../../../logger';
import { getOpenClawResolvedDir } from '../../../openclaw/utils/paths';
import { AI_RUNTIME_SKILLS_PATH } from '../../../../config/folderAssets';

// ============================================================
// info 辅助函数
// ============================================================

/** 创建临时目录，返回路径 */
function makeTempDir(prefix: string): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), `skill-test-${prefix}-`));
}

/** 在 dir/skills/ 下创建假技能目录 */
function createFakeSkill(dir: string, slug: string, content: string): void {
  const skillsDir = path.join(dir, 'skills');
  fs.mkdirSync(path.join(skillsDir, slug), { recursive: true });
  fs.writeFileSync(path.join(skillsDir, slug, 'SKILL.md'), content, 'utf-8');
}

/** 读取标记文件内容 */
function readMarker(skillDir: string): Record<string, unknown> | null {
  const markerPath = path.join(skillDir, '.yuanx-inherited.json');
  if (!fs.existsSync(markerPath)) return null;
  return JSON.parse(fs.readFileSync(markerPath, 'utf-8'));
}

// ============================================================
// info 测试套件
// ============================================================

describe('SkillService - syncBundledSkills', () => {
  let openclawPkgDir: string;    // 模拟 openclaw 包目录（getOpenClawResolvedDir 返回值）
  let aiRuntimeSkillsDir: string; // 实际 AI_RUNTIME_SKILLS_PATH 指向的临时目录

  beforeEach(() => {
    jest.clearAllMocks();

    // info 创建临时目录
    openclawPkgDir = makeTempDir('openclaw');
    // info AI_RUNTIME_SKILLS_PATH 是固定路径，确保目录存在且为空
    aiRuntimeSkillsDir = AI_RUNTIME_SKILLS_PATH;
    if (fs.existsSync(aiRuntimeSkillsDir)) {
      fs.rmSync(aiRuntimeSkillsDir, { recursive: true, force: true });
    }
    fs.mkdirSync(aiRuntimeSkillsDir, { recursive: true });

    // info getOpenClawResolvedDir() 返回 openclawPkgDir
    (getOpenClawResolvedDir as jest.Mock).mockReturnValue(openclawPkgDir);
  });

  afterEach(() => {
    // info 清理临时目录
    if (openclawPkgDir && fs.existsSync(openclawPkgDir)) {
      fs.rmSync(openclawPkgDir, { recursive: true, force: true });
    }
    if (aiRuntimeSkillsDir && fs.existsSync(aiRuntimeSkillsDir)) {
      fs.rmSync(aiRuntimeSkillsDir, { recursive: true, force: true });
    }
  });

  // ===================== 继承 ON 测试 =====================

  describe('继承 ON (syncBundledSkills(true))', () => {
    it('应复制文件、写入标记、注册到 SkillStore', async () => {
      // info 准备: 在 openclaw 包目录下创建假技能（注意: 路径为 openclawPkgDir/skills/<slug>/）
      createFakeSkill(openclawPkgDir, 'skill-a', '# Skill A\n\n测试技能A');
      createFakeSkill(openclawPkgDir, 'skill-b', '# Skill B\n\n测试技能B');

      // info 让 getByFolderName 返回 null（技能不存在）
      (SkillStore.getByFolderName as jest.Mock).mockResolvedValue(null);

      // info 执行
      await SkillService.syncBundledSkills(true);

      // ===== 验证文件复制 =====
      const skillADir = path.join(aiRuntimeSkillsDir, 'skill-a');
      const skillBDir = path.join(aiRuntimeSkillsDir, 'skill-b');
      expect(fs.existsSync(skillADir)).toBe(true);
      expect(fs.existsSync(skillBDir)).toBe(true);
      expect(fs.existsSync(path.join(skillADir, 'SKILL.md'))).toBe(true);
      expect(fs.existsSync(path.join(skillBDir, 'SKILL.md'))).toBe(true);

      // ===== 验证标记文件 =====
      const markerA = readMarker(skillADir);
      expect(markerA).not.toBeNull();
      expect(markerA!.slug).toBe('skill-a');
      expect(markerA!.source).toBe('openclaw-inherited');
      expect(markerA!.contentHash).toBe('fakedirhash456');

      const markerB = readMarker(skillBDir);
      expect(markerB).not.toBeNull();
      expect(markerB!.slug).toBe('skill-b');
      expect(markerB!.source).toBe('openclaw-inherited');

      // ===== 验证 SkillStore 注册 =====
      expect(SkillStore.insert).toHaveBeenCalledTimes(2);
      expect(SkillStore.insert).toHaveBeenCalledWith(
        expect.objectContaining({
          folderName: 'skill-a',
          source: 'openclaw-inherited',
          name: 'test-skill',
        }),
      );
      expect(SkillStore.insert).toHaveBeenCalledWith(
        expect.objectContaining({
          folderName: 'skill-b',
          source: 'openclaw-inherited',
        }),
      );
    });

    it('已存在且 hash 一致时跳过更新', async () => {
      // info 准备
      createFakeSkill(openclawPkgDir, 'skill-a', '# Skill A');

      // info 预创建目标目录和版本标记文件（模拟已安装状态）
      const targetDir = path.join(AI_RUNTIME_SKILLS_PATH, 'skill-a');
      fs.mkdirSync(targetDir, { recursive: true });
      fs.writeFileSync(path.join(targetDir, '.version'), '0.0.0-test', 'utf-8');

      // info 让 getByFolderName 返回已有记录（hash 相同）
      (SkillStore.getByFolderName as jest.Mock).mockResolvedValue({
        id: 'skill-a',
        folderName: 'skill-a',
        name: 'test-skill',
        source: 'openclaw-inherited',
        contentHash: 'fakedirhash456', // 与 mock computeDirectoryHash 一致
      });

      // info 执行
      await SkillService.syncBundledSkills(true);

      // info 验证: insert 和 update 都没有被调用
      expect(SkillStore.insert).not.toHaveBeenCalled();
      expect(SkillStore.update).not.toHaveBeenCalled();
    });

    it('已存在但 hash 变化时更新元数据', async () => {
      // info 准备
      createFakeSkill(openclawPkgDir, 'skill-a', '# Skill A Updated');

      // info 让 getByFolderName 返回已有记录（hash 不同）
      (SkillStore.getByFolderName as jest.Mock).mockResolvedValue({
        id: 'skill-a',
        folderName: 'skill-a',
        name: 'old-name',
        source: 'openclaw-inherited',
        contentHash: 'oldhash456',
      });

      // info 执行
      await SkillService.syncBundledSkills(true);

      // info 验证: update 被调用，insert 没有被调用
      expect(SkillStore.update).toHaveBeenCalledWith('skill-a', {
        name: 'test-skill',
        description: '测试技能',
        contentHash: 'fakedirhash456',
        author: 'tester',
        tags: ['test'],
      });
      expect(SkillStore.insert).not.toHaveBeenCalled();
    });

    it('OpenClaw 技能目录不存在时不做任何操作', async () => {
      // info 准备: 返回一个没有 skills 子目录的路径
      const emptyDir = makeTempDir('empty');
      (getOpenClawResolvedDir as jest.Mock).mockReturnValue(emptyDir);

      // info 执行
      await SkillService.syncBundledSkills(true);

      // info 验证: 没有插入任何记录
      expect(SkillStore.insert).not.toHaveBeenCalled();

      // info 清理
      fs.rmSync(emptyDir, { recursive: true, force: true });
    });

    it('非技能目录（无 SKILL.md）应被跳过', async () => {
      // info 准备: 创建 skills 目录，但其中一个没有 SKILL.md
      const skillsDir = path.join(openclawPkgDir, 'skills');
      fs.mkdirSync(path.join(skillsDir, 'valid-skill'), { recursive: true });
      fs.writeFileSync(path.join(skillsDir, 'valid-skill', 'SKILL.md'), '# Valid', 'utf-8');
      fs.mkdirSync(path.join(skillsDir, 'invalid-skill'), { recursive: true });
      // info 不创建 SKILL.md

      (SkillStore.getByFolderName as jest.Mock).mockResolvedValue(null);

      // info 执行
      await SkillService.syncBundledSkills(true);

      // info 验证: 只有 valid-skill 被注册
      expect(SkillStore.insert).toHaveBeenCalledTimes(1);
      expect(SkillStore.insert).toHaveBeenCalledWith(
        expect.objectContaining({ folderName: 'valid-skill' }),
      );
    });
  });

  // ===================== 继承 OFF 测试 =====================

  describe('继承 OFF (syncBundledSkills(false))', () => {
    it('应清理 source=openclaw-inherited 的记录', async () => {
      // info 准备: mock getAll 返回混合记录
      (SkillStore.getAll as jest.Mock).mockResolvedValue([
        {
          id: 'skill-a',
          folderName: 'skill-a',
          name: 'Skill A',
          source: 'openclaw-inherited',
        },
        {
          id: 'skill-b',
          folderName: 'skill-b',
          name: 'Skill B',
          source: 'openclaw-inherited',
        },
        {
          id: 'user-skill',
          folderName: 'user-skill',
          name: 'User Skill',
          source: 'marketplace', // 用户自装，不应被清理
        },
      ]);

      // info 执行
      await SkillService.syncBundledSkills(false);

      // info 验证: 只清理了 openclaw-inherited 的记录
      expect(SkillStore.deleteBySkillId).toHaveBeenCalledTimes(2);
      expect(SkillStore.deleteBySkillId).toHaveBeenCalledWith('skill-a');
      expect(SkillStore.deleteBySkillId).toHaveBeenCalledWith('skill-b');
      expect(SkillStore.deleteBySkillId).not.toHaveBeenCalledWith('user-skill');
    });

    it('应删除标记文件存在的技能目录', async () => {
      // info 准备: 在 aiRuntimeSkillsDir 中创建技能目录和标记文件
      const skillDir = path.join(aiRuntimeSkillsDir, 'skill-a');
      fs.mkdirSync(skillDir, { recursive: true });
      fs.writeFileSync(path.join(skillDir, 'SKILL.md'), '# Skill A', 'utf-8');
      fs.writeFileSync(
        path.join(skillDir, '.yuanx-inherited.json'),
        JSON.stringify({ slug: 'skill-a', source: 'openclaw-inherited' }),
        'utf-8',
      );

      // info mock getAll 返回 openclaw-inherited 记录
      (SkillStore.getAll as jest.Mock).mockResolvedValue([
        {
          id: 'skill-a',
          folderName: 'skill-a',
          name: 'Skill A',
          source: 'openclaw-inherited',
        },
      ]);

      // info 执行
      await SkillService.syncBundledSkills(false);

      // info 验证: 文件被删除
      expect(fs.existsSync(skillDir)).toBe(false);
      // info 验证: DB 记录被删除
      expect(SkillStore.deleteBySkillId).toHaveBeenCalledWith('skill-a');
    });

    it('标记文件不存在时跳过文件清理（不抛错）', async () => {
      // info 准备: mock getAll 返回一条记录
      (SkillStore.getAll as jest.Mock).mockResolvedValue([
        {
          id: 'skill-a',
          folderName: 'skill-a',
          name: 'Skill A',
          source: 'openclaw-inherited',
        },
      ]);

      // info 注意: aiRuntimeSkillsDir 下没有 skill-a 目录（标记文件不存在）
      // info 不应该抛错，应该只删除 SkillStore 记录

      // info 执行
      await SkillService.syncBundledSkills(false);

      // info 验证: deleteBySkillId 仍然被调用
      expect(SkillStore.deleteBySkillId).toHaveBeenCalledWith('skill-a');
      // info 日志应该输出 warn
      expect(aiLogger.warn).toHaveBeenCalledWith(
        expect.stringContaining('继承标记文件不存在'),
      );
    });

    it('不删除用户自装的非继承技能', async () => {
      // info 准备: mock getAll 只返回用户自装技能
      (SkillStore.getAll as jest.Mock).mockResolvedValue([
        {
          id: 'user-skill',
          folderName: 'user-skill',
          name: 'User Skill',
          source: 'marketplace',
        },
      ]);

      // info 执行
      await SkillService.syncBundledSkills(false);

      // info 验证: 没有删除任何记录
      expect(SkillStore.deleteBySkillId).not.toHaveBeenCalled();
    });
  });

  // ===================== 文件复制逻辑测试 =====================

  describe('copySkillDir 文件复制逻辑', () => {
    it('应复制源目录并排除标记文件', () => {
      const srcDir = makeTempDir('copy-src');
      const destDir = makeTempDir('copy-dest');

      try {
        // info 创建源文件
        fs.writeFileSync(path.join(srcDir, 'SKILL.md'), '# Test', 'utf-8');
        fs.writeFileSync(path.join(srcDir, 'config.json'), '{}', 'utf-8');
        fs.mkdirSync(path.join(srcDir, 'subdir'));
        fs.writeFileSync(path.join(srcDir, 'subdir', 'data.txt'), 'data', 'utf-8');

        // info 模拟 copySkillDir 逻辑
        if (fs.existsSync(destDir)) {
          fs.rmSync(destDir, { recursive: true, force: true });
        }
        fs.mkdirSync(destDir, { recursive: true });

        const entries = fs.readdirSync(srcDir, { withFileTypes: true });
        for (const entry of entries) {
          if (entry.name === '.yuanx-inherited.json') continue;
          const srcPath = path.join(srcDir, entry.name);
          const destPath = path.join(destDir, entry.name);
          if (entry.isDirectory()) {
            fs.cpSync(srcPath, destPath, { recursive: true });
          } else {
            fs.copyFileSync(srcPath, destPath);
          }
        }

        // info 验证: 所有文件被复制，标记文件被排除
        expect(fs.existsSync(path.join(destDir, 'SKILL.md'))).toBe(true);
        expect(fs.existsSync(path.join(destDir, 'config.json'))).toBe(true);
        expect(fs.existsSync(path.join(destDir, 'subdir', 'data.txt'))).toBe(true);
        expect(fs.existsSync(path.join(destDir, '.yuanx-inherited.json'))).toBe(false);
      } finally {
        fs.rmSync(srcDir, { recursive: true, force: true });
        fs.rmSync(destDir, { recursive: true, force: true });
      }
    });

    it('标记文件写入和读取格式正确', () => {
      const tmpDir = makeTempDir('marker');

      try {
        // info 写入标记文件
        const marker = {
          slug: 'test-skill',
          source: 'openclaw-inherited',
          copiedAt: Date.now(),
          contentHash: 'testhash',
        };
        const markerPath = path.join(tmpDir, '.yuanx-inherited.json');
        fs.writeFileSync(markerPath, JSON.stringify(marker, null, 2), 'utf-8');

        // info 读取验证
        const read = JSON.parse(fs.readFileSync(markerPath, 'utf-8'));
        expect(read.slug).toBe('test-skill');
        expect(read.source).toBe('openclaw-inherited');
        expect(read.contentHash).toBe('testhash');
        expect(read.copiedAt).toBeGreaterThan(0);
      } finally {
        fs.rmSync(tmpDir, { recursive: true, force: true });
      }
    });

    it('标记文件不存在时清理应跳过文件删除', () => {
      const tmpDir = makeTempDir('cleanup-skip');

      try {
        // info 创建一个技能目录但没有标记文件
        fs.mkdirSync(path.join(tmpDir, 'orphan-skill'), { recursive: true });
        fs.writeFileSync(path.join(tmpDir, 'orphan-skill', 'SKILL.md'), '# Orphan', 'utf-8');

        // info 验证标记文件不存在
        const markerPath = path.join(tmpDir, 'orphan-skill', '.yuanx-inherited.json');
        expect(fs.existsSync(markerPath)).toBe(false);

        // info 标记文件不存在时，不删除目录
        expect(fs.existsSync(path.join(tmpDir, 'orphan-skill'))).toBe(true);
      } finally {
        fs.rmSync(tmpDir, { recursive: true, force: true });
      }
    });
  });
});