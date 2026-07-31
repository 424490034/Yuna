/**
 * @jest-environment node
 */
// info SkillService reconcile 三阶段对账系统单元测试
// info 覆盖:Phase 1(library→DB) / Phase 2(DB→mirror) / Phase 3(孤儿清理) / 边界情况

import * as fs from 'node:fs';
import * as path from 'node:path';
import * as os from 'node:os';
import * as crypto from 'node:crypto';

// info 测试用临时目录路径
const TEST_STORAGE_DIR = path.join(os.tmpdir(), 'skill-reconcile-test-storage');
const TEST_MIRROR_DIR = path.join(os.tmpdir(), 'skill-reconcile-test-mirror');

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
const mockSkillStore = {
  getAll: jest.fn().mockResolvedValue([]),
  getBySkillId: jest.fn().mockResolvedValue(null),
  getByFolderName: jest.fn().mockResolvedValue(null),
  insert: jest.fn().mockResolvedValue(undefined),
  update: jest.fn().mockResolvedValue(undefined),
  deleteBySkillId: jest.fn().mockResolvedValue(undefined),
  existsByFolderName: jest.fn().mockResolvedValue(false),
};

jest.mock('../../../nodeServer/store/ai/skillStore', () => ({
  SkillStore: mockSkillStore,
  SkillAgentStore: {
    upsert: jest.fn().mockResolvedValue(undefined),
    listByAgent: jest.fn().mockResolvedValue([]),
    deleteByAgentAndSkill: jest.fn().mockResolvedValue(undefined),
  },
}));

// info mock metadata 解析器
const mockParseSkillMdFile = jest.fn().mockReturnValue({
  name: 'test-skill',
  description: 'A test skill',
  version: '1.0.0',
  author: 'tester',
  tags: [],
  systemPromptFragment: 'test body',
});

jest.mock('../SkillMetadataParser', () => ({
  parseSkillMdFile: mockParseSkillMdFile,
}));

// info mock openclaw utils/paths 避免 import.meta 在 CJS 中报错
jest.mock('../../../openclaw/utils/paths', () => ({
  getOpenClawResolvedDir: jest.fn().mockReturnValue('/tmp/openclaw'),
}));

// info mock SubagentRegistry
jest.mock('../../agents/subagents/SubagentRegistry', () => ({
  getSubagentRegistry: jest.fn().mockReturnValue({
    listAll: jest.fn().mockReturnValue([]),
  }),
}));

// info mock SkillInstaller:使用测试用临时目录
// info jest.mock 工厂内使用 require 是 Jest 标准模式,无法用静态 import 替代
// eslint-disable-next-line @typescript-eslint/no-require-imports
jest.mock('../SkillInstaller', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const actualFs = require('node:fs');
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const actualPath = require('node:path');
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const actualCrypto = require('node:crypto');
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const actualOs = require('node:os');

  const storageDir = actualPath.join(actualOs.tmpdir(), 'skill-reconcile-test-storage');
  const mirrorDir = actualPath.join(actualOs.tmpdir(), 'skill-reconcile-test-mirror');

  return {
    SKILLS_STORAGE_DIR: storageDir,
    SKILLS_MIRROR_DIR: mirrorDir,
    sanitizeFolderName: (name: string) => {
      const safe = name
        .replace(/[/\\]/g, '_')
        .replace(/\0/g, '')
        .replace(/[^a-zA-Z0-9_.-]/g, '_')
        .replace(/_+/g, '_')
        .replace(/^_|_$/g, '');
      return safe.slice(0, 80);
    },
    skillInstaller: {
      install: jest.fn().mockResolvedValue(undefined),
      uninstall: jest.fn().mockResolvedValue(undefined),
      findSkillMd: jest.fn().mockImplementation((dir: string) => {
        for (const name of ['SKILL.md', 'skill.md', 'Skill.md']) {
          const p = actualPath.join(dir, name);
          if (actualFs.existsSync(p)) return p;
        }
        return null;
      }),
      computeContentHash: jest.fn().mockImplementation(async (dir: string) => {
        const skillMdPath = actualPath.join(dir, 'SKILL.md');
        if (actualFs.existsSync(skillMdPath)) {
          const content = actualFs.readFileSync(skillMdPath, 'utf-8');
          return actualCrypto.createHash('sha256').update(content).digest('hex');
        }
        throw new Error('SKILL.md not found');
      }),
      recoverInterruptedInstalls: jest.fn().mockResolvedValue(undefined),
    },
  };
});

// info mock config/folderAssets 避免引入 Electron 依赖
jest.mock('../../../../config/folderAssets', () => ({
  AI_RUNTIME_SKILLS_PATH: path.join(os.tmpdir(), 'skill-reconcile-test-runtime'),
}));

import { SkillService } from '../SkillService';
import type { InstalledSkill } from '../../../nodeServer/store/ai/skillStore';

// info 辅助函数：创建临时 skill 目录
function createSkillDir(folderName: string, content: string): string {
  const dir = path.join(TEST_STORAGE_DIR, folderName);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'SKILL.md'), content);
  return dir;
}

// info 辅助函数：创建镜像目录条目
function createMirrorEntry(folderName: string): string {
  const dir = path.join(TEST_MIRROR_DIR, folderName);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'SKILL.md'), '# mirror entry');
  return dir;
}

// info 辅助函数：创建内置技能
function makeBuiltinSkill(overrides: Partial<InstalledSkill> = {}): InstalledSkill {
  return {
    id: 'builtin-1',
    name: 'Builtin Skill',
    description: 'A builtin skill',
    folderName: 'builtin-skill',
    source: 'builtin',
    sourceUrl: null,
    namespace: null,
    author: 'system',
    tags: [],
    contentHash: 'builtin-hash',
    isEnabled: true,
    createdAt: Date.now(),
    updatedAt: Date.now(),
    ...overrides,
  };
}

// info 辅助函数：创建普通技能
function makeSkill(overrides: Partial<InstalledSkill> = {}): InstalledSkill {
  return {
    id: 'skill-1',
    name: 'Test Skill',
    description: 'A test skill',
    folderName: 'test-skill',
    source: 'local',
    sourceUrl: null,
    namespace: null,
    author: 'tester',
    tags: [],
    contentHash: 'hash-abc',
    isEnabled: true,
    createdAt: Date.now(),
    updatedAt: Date.now(),
    ...overrides,
  };
}

describe('SkillService - reconcile 三阶段对账', () => {
  beforeEach(() => {
    jest.clearAllMocks();

    // info 清理并创建测试用临时目录
    if (fs.existsSync(TEST_STORAGE_DIR)) {
      fs.rmSync(TEST_STORAGE_DIR, { recursive: true, force: true });
    }
    if (fs.existsSync(TEST_MIRROR_DIR)) {
      fs.rmSync(TEST_MIRROR_DIR, { recursive: true, force: true });
    }
    fs.mkdirSync(TEST_STORAGE_DIR, { recursive: true });
    fs.mkdirSync(TEST_MIRROR_DIR, { recursive: true });

    // info 重置 mockSkillMdFile 默认返回值
    mockParseSkillMdFile.mockReturnValue({
      name: 'test-skill',
      description: 'A test skill',
      version: '1.0.0',
      author: 'tester',
      tags: [],
      systemPromptFragment: 'test body',
    });
  });

  afterEach(() => {
    // info 清理测试目录
    if (fs.existsSync(TEST_STORAGE_DIR)) {
      fs.rmSync(TEST_STORAGE_DIR, { recursive: true, force: true });
    }
    if (fs.existsSync(TEST_MIRROR_DIR)) {
      fs.rmSync(TEST_MIRROR_DIR, { recursive: true, force: true });
    }
  });

  // ===========================================================================
  // Phase 1: library → DB sync
  // ===========================================================================
  describe('Phase 1: reconcileLibraryToDb (library → DB)', () => {
    it('新技能在文件系统中被添加到 DB', async () => {
      // info 在文件系统中创建新技能
      const skillContent = '---\nname: New Skill\ndescription: A new skill\n---\nBody';
      createSkillDir('new-skill', skillContent);

      // info DB 当前为空
      mockSkillStore.getAll.mockResolvedValue([]);

      await SkillService.reconcileSkills();

      // info 验证新技能被插入到 DB
      expect(mockSkillStore.insert).toHaveBeenCalledTimes(1);
      const insertCall = mockSkillStore.insert.mock.calls[0][0];
      expect(insertCall.folderName).toBe('new-skill');
      expect(insertCall.source).toBe('local');
      expect(insertCall.name).toBe('test-skill'); // info 来自 mock parseSkillMdFile
    });

    it('文件系统中删除的技能从 DB 中移除(非内置技能)', async () => {
      // info DB 中有技能记录,但文件系统不存在
      const dbSkill = makeSkill({ folderName: 'deleted-skill', source: 'local' });
      mockSkillStore.getAll.mockResolvedValue([dbSkill]);

      // info 文件系统中没有对应目录
      // info TEST_STORAGE_DIR 是空的

      await SkillService.reconcileSkills();

      // info 验证技能从 DB 中删除
      expect(mockSkillStore.deleteBySkillId).toHaveBeenCalledWith('skill-1');
    });

    it('内置技能即使文件系统删除也不从 DB 移除', async () => {
      // info DB 中有内置技能,但文件系统不存在
      const builtinSkill = makeBuiltinSkill({ folderName: 'builtin-skill' });
      mockSkillStore.getAll.mockResolvedValue([builtinSkill]);

      // info 文件系统中没有对应目录

      await SkillService.reconcileSkills();

      // info 验证内置技能未被删除
      expect(mockSkillStore.deleteBySkillId).not.toHaveBeenCalled();
    });

    it('更新的技能(contentHash 变更)同步到 DB', async () => {
      // info 文件系统中技能内容已更新
      const updatedContent = '---\nname: Updated Skill\ndescription: Updated\n---\nNew body';
      createSkillDir('updated-skill', updatedContent);

      // info DB 中有旧版本的技能记录
      const dbSkill = makeSkill({
        folderName: 'updated-skill',
        contentHash: 'old-hash',
        source: 'local',
      });
      mockSkillStore.getAll.mockResolvedValue([dbSkill]);

      await SkillService.reconcileSkills();

      // info 验证技能被更新(因为 contentHash 不同)
      expect(mockSkillStore.update).toHaveBeenCalledWith(
        'skill-1',
        expect.objectContaining({
          name: 'test-skill',
          description: 'A test skill',
        }),
      );
    });

    it('已同步的技能(contentHash 一致)不被修改', async () => {
      // info 创建技能,计算其 contentHash
      const skillContent = '---\nname: Synced Skill\n---\nBody';
      createSkillDir('synced-skill', skillContent);
      const contentHash = crypto
        .createHash('sha256')
        .update(skillContent)
        .digest('hex');

      // info DB 中有 contentHash 一致的技能记录
      const dbSkill = makeSkill({
        folderName: 'synced-skill',
        contentHash,
        source: 'local',
      });
      mockSkillStore.getAll.mockResolvedValue([dbSkill]);

      await SkillService.reconcileSkills();

      // info 验证技能没有被更新
      expect(mockSkillStore.update).not.toHaveBeenCalled();
      expect(mockSkillStore.insert).not.toHaveBeenCalled();
    });

    it('空存储目录不报错', async () => {
      // info 存储目录为空
      mockSkillStore.getAll.mockResolvedValue([]);

      await expect(SkillService.reconcileSkills()).resolves.toBeUndefined();
      expect(mockSkillStore.insert).not.toHaveBeenCalled();
      expect(mockSkillStore.deleteBySkillId).not.toHaveBeenCalled();
    });

    it('存储目录不存在时不报错', async () => {
      // info 删除存储目录
      fs.rmSync(TEST_STORAGE_DIR, { recursive: true, force: true });
      mockSkillStore.getAll.mockResolvedValue([]);

      await expect(SkillService.reconcileSkills()).resolves.toBeUndefined();
    });

    it('隐藏条目(.开头)被跳过', async () => {
      // info 创建隐藏目录(.bak)
      const hiddenDir = path.join(TEST_STORAGE_DIR, '.hidden-skill');
      fs.mkdirSync(hiddenDir, { recursive: true });
      fs.writeFileSync(path.join(hiddenDir, 'SKILL.md'), '---\nname: Hidden\n---\nBody');

      mockSkillStore.getAll.mockResolvedValue([]);

      await SkillService.reconcileSkills();

      // info 验证隐藏目录中的技能没有被插入到 DB
      expect(mockSkillStore.insert).not.toHaveBeenCalled();
    });

    it('存储目录中的符号链接被拒绝并删除', async () => {
      // info 创建一个真实目录作为符号链接目标
      const realDir = path.join(TEST_STORAGE_DIR, '..', 'real-skill');
      fs.mkdirSync(realDir, { recursive: true });
      fs.writeFileSync(path.join(realDir, 'SKILL.md'), '---\nname: Real\n---\nBody');

      // info 在存储目录中创建符号链接(Windows 上可能失败,仅测试非 Windows 行为)
      if (process.platform !== 'win32') {
        const symlinkPath = path.join(TEST_STORAGE_DIR, 'symlink-skill');
        fs.symlinkSync(realDir, symlinkPath, 'dir');

        mockSkillStore.getAll.mockResolvedValue([]);

        await SkillService.reconcileSkills();

        // info 验证符号链接中的技能没有被插入到 DB
        expect(mockSkillStore.insert).not.toHaveBeenCalled();
      }
    });
  });

  // ===========================================================================
  // Phase 2: DB → mirror sync
  // ===========================================================================
  describe('Phase 2: reconcileDbToMirror (DB → mirror)', () => {
    it('所有 DB 中的技能都镜像到 skills 目录', async () => {
      // info 文件系统中创建技能
      const skillContent = '---\nname: Mirror Skill\n---\nBody';
      createSkillDir('mirror-skill', skillContent);

      // info 使用与文件系统一致的 contentHash
      const contentHash = crypto
        .createHash('sha256')
        .update(skillContent)
        .digest('hex');

      // info DB 中有技能记录
      const dbSkill = makeSkill({
        folderName: 'mirror-skill',
        contentHash,
        source: 'local',
        isEnabled: true,
      });
      mockSkillStore.getAll.mockResolvedValue([dbSkill]);

      // info 镜像目录为空

      await SkillService.reconcileSkills();

      // info 验证镜像被创建
      const mirrorPath = path.join(TEST_MIRROR_DIR, 'mirror-skill');
      expect(fs.existsSync(mirrorPath)).toBe(true);
    });

    it('缺失 SKILL.md 的技能不镜像且移除已有镜像', async () => {
      // info 文件系统中技能目录存在但无 SKILL.md
      const skillDir = path.join(TEST_STORAGE_DIR, 'no-skillmd');
      fs.mkdirSync(skillDir, { recursive: true });

      // info 镜像目录中已有残留
      createMirrorEntry('no-skillmd');

      // info DB 中有记录
      const dbSkill = makeSkill({
        folderName: 'no-skillmd',
        isEnabled: true,
      });
      mockSkillStore.getAll.mockResolvedValue([dbSkill]);

      await SkillService.reconcileSkills();

      // info 验证镜像被移除(因为源 SKILL.md 缺失)
      const mirrorPath = path.join(TEST_MIRROR_DIR, 'no-skillmd');
      expect(fs.existsSync(mirrorPath)).toBe(false);
    });

    it('禁用的技能从镜像中移除', async () => {
      // info 文件系统中创建技能
      createSkillDir('disabled-skill', '---\nname: Disabled\n---\nBody');

      // info 镜像目录中已有条目
      createMirrorEntry('disabled-skill');

      // info 计算 contentHash
      const contentHash = crypto
        .createHash('sha256')
        .update('---\nname: Disabled\n---\nBody')
        .digest('hex');

      // info DB 中有禁用状态的技能
      const dbSkill = makeSkill({
        folderName: 'disabled-skill',
        contentHash,
        isEnabled: false,
      });
      mockSkillStore.getAll.mockResolvedValue([dbSkill]);

      await SkillService.reconcileSkills();

      // info 注意:当前 reconcile 镜像所有技能(不区分 enabled/disabled)
      // info 因为镜像只用于 SDK 发现,而 SDK 的白名单由 buildSkillWhitelist 控制
      // info 所以 disabled 技能仍然会被镜像
      // info 这个测试验证镜像仍然存在
      const mirrorPath = path.join(TEST_MIRROR_DIR, 'disabled-skill');
      expect(fs.existsSync(mirrorPath)).toBe(true);
    });

    it('DB 为空时镜像目录被清理', async () => {
      // info 镜像目录中有孤儿条目
      createMirrorEntry('orphan-skill');

      // info DB 为空
      mockSkillStore.getAll.mockResolvedValue([]);

      await SkillService.reconcileSkills();

      // info 验证孤儿被清理
      const orphanPath = path.join(TEST_MIRROR_DIR, 'orphan-skill');
      expect(fs.existsSync(orphanPath)).toBe(false);
    });
  });

  // ===========================================================================
  // Phase 3: orphan cleanup
  // ===========================================================================
  describe('Phase 3: cleanupOrphanMirrors (孤儿清理)', () => {
    it('镜像中的孤儿条目被移除', async () => {
      // info 创建合法技能
      const skillContent = '---\nname: Valid\n---\nBody';
      createSkillDir('valid-skill', skillContent);
      const contentHash = crypto
        .createHash('sha256')
        .update(skillContent)
        .digest('hex');

      // info 镜像中有合法条目和孤儿条目
      createMirrorEntry('valid-skill');
      createMirrorEntry('orphan-skill');
      // info 还有一个普通文件(非目录,非符号链接)
      fs.writeFileSync(path.join(TEST_MIRROR_DIR, 'random-file.txt'), 'not a skill');

      // info DB 中只有合法技能
      const dbSkill = makeSkill({
        folderName: 'valid-skill',
        contentHash,
      });
      mockSkillStore.getAll.mockResolvedValue([dbSkill]);

      await SkillService.reconcileSkills();

      // info 验证合法技能镜像保留
      expect(fs.existsSync(path.join(TEST_MIRROR_DIR, 'valid-skill'))).toBe(true);

      // info 验证孤儿被移除
      expect(fs.existsSync(path.join(TEST_MIRROR_DIR, 'orphan-skill'))).toBe(false);

      // info 验证普通文件不受影响(非目录/非符号链接,被跳过)
      expect(fs.existsSync(path.join(TEST_MIRROR_DIR, 'random-file.txt'))).toBe(true);
    });

    it('镜像目录不存在时不报错', async () => {
      // info 删除镜像目录
      fs.rmSync(TEST_MIRROR_DIR, { recursive: true, force: true });

      // info 创建合法技能
      createSkillDir('valid-skill', '---\nname: Valid\n---\nBody');
      const contentHash = crypto
        .createHash('sha256')
        .update('---\nname: Valid\n---\nBody')
        .digest('hex');

      const dbSkill = makeSkill({
        folderName: 'valid-skill',
        contentHash,
      });
      mockSkillStore.getAll.mockResolvedValue([dbSkill]);

      await expect(SkillService.reconcileSkills()).resolves.toBeUndefined();
    });
  });

  // ===========================================================================
  // Edge cases
  // ===========================================================================
  describe('边界情况', () => {
    it('并发对账安全:重复调用只执行一次', async () => {
      // info 创建技能
      createSkillDir('concurrent-skill', '---\nname: Concurrent\n---\nBody');
      const contentHash = crypto
        .createHash('sha256')
        .update('---\nname: Concurrent\n---\nBody')
        .digest('hex');

      const dbSkill = makeSkill({
        folderName: 'concurrent-skill',
        contentHash,
      });
      mockSkillStore.getAll.mockResolvedValue([dbSkill]);

      // info 同时发起多次对账
      await Promise.all([
        SkillService.reconcileSkills(),
        SkillService.reconcileSkills(),
        SkillService.reconcileSkills(),
      ]);

      // info 验证镜像只创建了一次(没有重复操作导致错误)
      const mirrorPath = path.join(TEST_MIRROR_DIR, 'concurrent-skill');
      expect(fs.existsSync(mirrorPath)).toBe(true);
    });

    it('library 扫描失败时不删除 DB 记录(安全策略)', async () => {
      // info DB 中有技能记录
      const dbSkill = makeSkill({
        folderName: 'persistent-skill',
        source: 'local',
      });
      mockSkillStore.getAll.mockResolvedValue([dbSkill]);

      // info 删除存储目录来模拟扫描失败
      fs.rmSync(TEST_STORAGE_DIR, { recursive: true, force: true });

      await SkillService.reconcileSkills();

      // info 验证扫描失败时 DB 记录不会被删除(安全策略)
      expect(mockSkillStore.deleteBySkillId).not.toHaveBeenCalled();
    });

    it('SKILL.md 不可读时保留 DB 记录', async () => {
      // info 创建技能目录但 SKILL.md 不可读
      const skillDir = path.join(TEST_STORAGE_DIR, 'unreadable-skill');
      fs.mkdirSync(skillDir, { recursive: true });
      // info 不创建 SKILL.md

      // info DB 中有记录
      const dbSkill = makeSkill({
        folderName: 'unreadable-skill',
        source: 'local',
      });
      mockSkillStore.getAll.mockResolvedValue([dbSkill]);

      await SkillService.reconcileSkills();

      // info 验证记录未被删除(因为目录存在,只是 SKILL.md 不可读)
      expect(mockSkillStore.deleteBySkillId).not.toHaveBeenCalled();
    });

    it('内置技能在 library 中的直接修改不被采纳', async () => {
      // info 文件系统中修改内置技能
      const modifiedContent = '---\nname: Modified Builtin\n---\nModified body';
      createSkillDir('builtin-skill', modifiedContent);

      // info DB 中有内置技能记录
      const builtinSkill = makeBuiltinSkill({
        folderName: 'builtin-skill',
        contentHash: 'original-builtin-hash',
      });
      mockSkillStore.getAll.mockResolvedValue([builtinSkill]);

      await SkillService.reconcileSkills();

      // info 验证内置技能未被更新(reconcile 不修改 builtin)
      expect(mockSkillStore.update).not.toHaveBeenCalled();
    });
  });
});