/**
 * @jest-environment node
 */
// info SkillService 工作区镜像维护单元测试
// info 覆盖:linkMirror / unlinkMirror / reconcileSkills

import * as fs from 'node:fs';
import * as path from 'node:path';
import * as os from 'node:os';

// info 临时根目录,模拟 ~/.openclaw 结构
// info tmpRoot/storage/skills -> SKILLS_STORAGE_DIR
// info tmpRoot/.claude/skills  -> SKILLS_MIRROR_DIR
// info tmpRoot/.claude         -> 插件目录(path.dirname(SKILLS_MIRROR_DIR))
let tmpRoot: string;
let tmpStorageDir: string;
let tmpMirrorDir: string;
let tmpPluginDir: string;

// info mock logger 避免 Electron 依赖链加载失败
jest.mock('../../../logger', () => ({
  aiLogger: {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
  },
}));

// info mock SkillStore 避免数据库依赖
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

// info mock openclaw utils/paths 避免 import.meta 在 CJS 中报错
jest.mock('../../../openclaw/utils/paths', () => ({
  getOpenClawResolvedDir: jest.fn().mockReturnValue('/tmp/openclaw'),
}));

// info mock SkillMetadataParser
jest.mock('../SkillMetadataParser', () => ({
  parseSkillMdFile: jest.fn().mockReturnValue({
    name: 'test-skill',
    description: 'test',
    version: '1.0.0',
    author: 'tester',
  }),
}));

// info mock SkillInstaller,将存储和镜像目录指向临时目录
jest.mock('../SkillInstaller', () => {
  return {
    SKILLS_STORAGE_DIR: '',
    SKILLS_MIRROR_DIR: '',
    sanitizeFolderName: (name: string): string => {
      return name
        .replace(/[/\\]/g, '_')
        .replace(/\0/g, '')
        .replace(/[^a-zA-Z0-9_.-]/g, '_')
        .slice(0, 80);
    },
    skillInstaller: {
      install: jest.fn().mockResolvedValue(undefined),
      uninstall: jest.fn().mockResolvedValue(undefined),
      findSkillMd: jest.fn().mockReturnValue('/tmp/skill-dir/SKILL.md'),
      computeContentHash: jest.fn().mockResolvedValue('fakehash123'),
      gitClone: jest.fn().mockResolvedValue(undefined),
      recoverInterruptedInstalls: jest.fn().mockResolvedValue(undefined),
    },
  };
});

// info 使用 import 获取 mock 后的模块引用
import { SkillStore } from '../../../nodeServer/store/ai/skillStore';
import { linkMirror, unlinkMirror, reconcileSkills, reconcileSkillMirrors } from '../SkillService';

// info 在所有 mock 设置完成后,动态设置临时目录路径
beforeAll(() => {
  // info 创建有层级关系的临时目录,模拟真实结构
  tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'skill-mirror-root-'));
  tmpStorageDir = path.join(tmpRoot, 'storage', 'skills');
  tmpMirrorDir = path.join(tmpRoot, '.claude', 'skills');
  tmpPluginDir = path.dirname(tmpMirrorDir);

  fs.mkdirSync(tmpStorageDir, { recursive: true });
  fs.mkdirSync(tmpMirrorDir, { recursive: true });

  // info 使用 jest.requireMock 获取可变的 mock 模块引用
  const skillInstallerMod = jest.requireMock('../SkillInstaller') as Record<string, unknown>;
  Object.defineProperty(skillInstallerMod, 'SKILLS_STORAGE_DIR', {
    value: tmpStorageDir,
    writable: true,
    configurable: true,
  });
  Object.defineProperty(skillInstallerMod, 'SKILLS_MIRROR_DIR', {
    value: tmpMirrorDir,
    writable: true,
    configurable: true,
  });
});

afterAll(() => {
  // info 清理临时根目录
  fs.rmSync(tmpRoot, { recursive: true, force: true });
});

// info 在每个测试前清理镜像、存储和插件目录
beforeEach(() => {
  // info 清空镜像目录中的所有条目
  if (fs.existsSync(tmpMirrorDir)) {
    for (const entry of fs.readdirSync(tmpMirrorDir)) {
      fs.rmSync(path.join(tmpMirrorDir, entry), { recursive: true, force: true });
    }
  }
  // info 清空存储目录中的所有条目
  if (fs.existsSync(tmpStorageDir)) {
    for (const entry of fs.readdirSync(tmpStorageDir)) {
      fs.rmSync(path.join(tmpStorageDir, entry), { recursive: true, force: true });
    }
  }
  // info 清空插件目录中的所有条目(含 .claude-plugin)
  if (fs.existsSync(tmpPluginDir)) {
    for (const entry of fs.readdirSync(tmpPluginDir)) {
      // info 保留 skills 目录本身
      if (entry === 'skills') continue;
      fs.rmSync(path.join(tmpPluginDir, entry), { recursive: true, force: true });
    }
  }
  // info 恢复 SkillStore.getAll 默认 mock
  (SkillStore.getAll as jest.Mock).mockResolvedValue([]);
});

// info 创建源 skill 目录(含 SKILL.md)
function createSourceSkill(folderName: string): string {
  const skillDir = path.join(tmpStorageDir, folderName);
  fs.mkdirSync(skillDir, { recursive: true });
  fs.writeFileSync(path.join(skillDir, 'SKILL.md'), `# ${folderName}\n\ntest skill content`);
  return skillDir;
}

// info AC-01: linkMirror 镜像创建
describe('linkMirror 镜像创建', () => {
  // info 测试用例 1: 源目录存在 SKILL.md 时创建镜像
  it('源目录存在 SKILL.md 时创建镜像', async () => {
    createSourceSkill('skill-mirror-1');

    await linkMirror('skill-mirror-1');

    // info 镜像目录应存在
    const mirrorPath = path.join(tmpMirrorDir, 'skill-mirror-1');
    expect(fs.existsSync(mirrorPath)).toBe(true);
    // info 镜像应包含 SKILL.md
    expect(fs.existsSync(path.join(mirrorPath, 'SKILL.md'))).toBe(true);
  });

  // info 测试用例 2: 源目录缺少 SKILL.md 时不创建镜像
  it('源目录缺少 SKILL.md 时不创建镜像', async () => {
    // info 创建无 SKILL.md 的目录
    const skillDir = path.join(tmpStorageDir, 'skill-no-md');
    fs.mkdirSync(skillDir, { recursive: true });
    fs.writeFileSync(path.join(skillDir, 'README.md'), 'no skill md');

    await linkMirror('skill-no-md');

    // info 镜像目录不应存在
    expect(fs.existsSync(path.join(tmpMirrorDir, 'skill-no-md'))).toBe(false);
  });

  // info 测试用例 3: 幂等操作 - 已存在镜像时重建
  it('已存在镜像时重建', async () => {
    createSourceSkill('skill-idempotent');

    // info 第一次镜像
    await linkMirror('skill-idempotent');
    const mirrorPath = path.join(tmpMirrorDir, 'skill-idempotent');
    expect(fs.existsSync(mirrorPath)).toBe(true);

    // info 修改源文件内容
    fs.writeFileSync(
      path.join(tmpStorageDir, 'skill-idempotent', 'SKILL.md'),
      '# updated content',
    );

    // info 第二次镜像(应更新)
    await linkMirror('skill-idempotent');

    // info Windows 用拷贝,内容应更新;Unix 用 symlink,realpath 应指向源
    const content = fs.readFileSync(path.join(mirrorPath, 'SKILL.md'), 'utf-8');
    expect(content).toContain('updated content');
  });
});

// info AC-02: unlinkMirror 镜像移除
describe('unlinkMirror 镜像移除', () => {
  // info 测试用例 1: 移除已存在的镜像
  it('移除已存在的镜像', async () => {
    createSourceSkill('skill-unlink-1');
    await linkMirror('skill-unlink-1');

    const mirrorPath = path.join(tmpMirrorDir, 'skill-unlink-1');
    expect(fs.existsSync(mirrorPath)).toBe(true);

    await unlinkMirror('skill-unlink-1');

    expect(fs.existsSync(mirrorPath)).toBe(false);
  });

  // info 测试用例 2: 移除不存在的镜像不报错
  it('移除不存在的镜像不报错', async () => {
    // info 不应抛出异常
    await expect(unlinkMirror('non-existent-mirror')).resolves.toBeUndefined();
  });
});

// info AC-03: reconcileSkills 全量对账
describe('reconcileSkills 全量对账', () => {
  // info 测试用例 1: 托管库中的 skill 都被镜像(补齐缺失)
  it('托管库中的 skill 都被镜像', async () => {
    // info mock SkillStore.getAll 返回两个 skill
    (SkillStore.getAll as jest.Mock).mockResolvedValue([
      { folderName: 'reconcile-1' },
      { folderName: 'reconcile-2' },
    ]);

    createSourceSkill('reconcile-1');
    createSourceSkill('reconcile-2');

    await reconcileSkills();

    // info 两个 skill 都应被镜像
    expect(fs.existsSync(path.join(tmpMirrorDir, 'reconcile-1'))).toBe(true);
    expect(fs.existsSync(path.join(tmpMirrorDir, 'reconcile-2'))).toBe(true);
  });

  // info 测试用例 2: 清理托管库中已不存在的镜像残留(清理孤儿)
  it('清理托管库中已不存在的镜像残留', async () => {
    // info 先在镜像目录创建一个残留条目
    const orphanPath = path.join(tmpMirrorDir, 'orphan-skill');
    fs.mkdirSync(orphanPath, { recursive: true });
    fs.writeFileSync(path.join(orphanPath, 'SKILL.md'), 'orphan');
    expect(fs.existsSync(orphanPath)).toBe(true);

    // info SkillStore.getAll 返回空(无托管 skill)
    (SkillStore.getAll as jest.Mock).mockResolvedValue([]);

    await reconcileSkills();

    // info 残留条目应被清理
    expect(fs.existsSync(orphanPath)).toBe(false);
  });

  // info 测试用例 3: 镜像目录不存在时不报错
  it('镜像目录不存在时不报错', async () => {
    // info 临时删除镜像目录
    fs.rmSync(tmpMirrorDir, { recursive: true, force: true });

    (SkillStore.getAll as jest.Mock).mockResolvedValue([]);

    // info 不应抛出异常
    await expect(reconcileSkills()).resolves.toBeUndefined();

    // info 恢复镜像目录
    fs.mkdirSync(tmpMirrorDir, { recursive: true });
  });

  // info 测试用例 4: 对账时生成插件清单
  it('对账时生成插件清单', async () => {
    (SkillStore.getAll as jest.Mock).mockResolvedValue([]);

    await reconcileSkills();

    // info 插件清单应存在
    const manifestPath = path.join(tmpPluginDir, '.claude-plugin', 'plugin.json');
    expect(fs.existsSync(manifestPath)).toBe(true);

    // info 清单内容应包含 name
    const content = JSON.parse(fs.readFileSync(manifestPath, 'utf-8'));
    expect(content.name).toBe('openclaw-skills');
  });

  // info 测试用例 5: reconcileSkillMirrors 别名仍可用(向后兼容)
  it('reconcileSkillMirrors 别名仍可用', async () => {
    (SkillStore.getAll as jest.Mock).mockResolvedValue([]);

    // info 不应抛出异常
    await expect(reconcileSkillMirrors()).resolves.toBeUndefined();
  });
});
