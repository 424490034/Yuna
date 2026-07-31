/**
 * @jest-environment node
 */
// info P1-E: SkillService 外部 CLI 插件桥接单元测试
// info 覆盖:getSkillPluginDirectory / ensureSkillPluginManifest / reconcileSkills 插件清单部分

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

// info mock SkillInstaller,在 beforeAll 中覆盖目录常量
jest.mock('../SkillInstaller', () => ({
  SKILLS_STORAGE_DIR: '',
  SKILLS_MIRROR_DIR: '',
  sanitizeFolderName: (name: string): string =>
    name
      .replace(/[/\\]/g, '_')
      .replace(/\0/g, '')
      .replace(/[^a-zA-Z0-9_.-]/g, '_')
      .slice(0, 80),
  skillInstaller: {
    install: jest.fn().mockResolvedValue(undefined),
    uninstall: jest.fn().mockResolvedValue(undefined),
    findSkillMd: jest.fn().mockReturnValue('/tmp/skill-dir/SKILL.md'),
    computeContentHash: jest.fn().mockResolvedValue('fakehash123'),
    gitClone: jest.fn().mockResolvedValue(undefined),
    recoverInterruptedInstalls: jest.fn().mockResolvedValue(undefined),
  },
}));

// info 使用 import 获取 mock 后的 SkillStore 引用
import { SkillStore } from '../../../nodeServer/store/ai/skillStore';
import { SkillService, reconcileSkills } from '../SkillService';

// info 在所有 mock 设置完成后,动态设置临时目录路径
beforeAll(() => {
  // info 创建有层级关系的临时目录,模拟真实结构
  tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'skill-plugin-root-'));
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
  fs.rmSync(tmpRoot, { recursive: true, force: true });
});

beforeEach(() => {
  // info 清空存储、镜像和插件目录中的所有条目
  for (const dir of [tmpStorageDir, tmpMirrorDir, tmpPluginDir]) {
    if (fs.existsSync(dir)) {
      for (const entry of fs.readdirSync(dir)) {
        fs.rmSync(path.join(dir, entry), { recursive: true, force: true });
      }
    }
  }
  // info 恢复 SkillStore.getAll 默认 mock
  (SkillStore.getAll as jest.Mock).mockResolvedValue([]);
});

// info P1-E: getSkillPluginDirectory
describe('getSkillPluginDirectory', () => {
  it('返回镜像根的父目录(插件目录)', () => {
    const dir = SkillService.getSkillPluginDirectory();
    // info 插件目录 = path.dirname(SKILLS_MIRROR_DIR)
    expect(dir).toBe(tmpPluginDir);
    expect(path.isAbsolute(dir)).toBe(true);
  });

  it('插件目录不存在时自动创建', () => {
    // info 删除插件目录(含镜像目录)
    fs.rmSync(tmpPluginDir, { recursive: true, force: true });
    expect(fs.existsSync(tmpPluginDir)).toBe(false);

    // info 调用后应自动创建
    const dir = SkillService.getSkillPluginDirectory();
    expect(dir).toBe(tmpPluginDir);
    expect(fs.existsSync(dir)).toBe(true);
  });
});

// info P1-E: ensureSkillPluginManifest
describe('ensureSkillPluginManifest', () => {
  it('默认创建清单(无 skipMcpDiscovery)', async () => {
    await SkillService.ensureSkillPluginManifest();

    // info 清单文件应存在于插件目录下
    const manifestPath = path.join(tmpPluginDir, '.claude-plugin', 'plugin.json');
    expect(fs.existsSync(manifestPath)).toBe(true);

    // info 清单内容应包含 name,不含 skipMcpDiscovery
    const content = JSON.parse(fs.readFileSync(manifestPath, 'utf-8'));
    expect(content.name).toBe('openclaw-skills');
    expect(content.skipMcpDiscovery).toBeUndefined();
  });

  it('skipMcpDiscovery=true 时清单包含该标志', async () => {
    await SkillService.ensureSkillPluginManifest(true);

    const manifestPath = path.join(tmpPluginDir, '.claude-plugin', 'plugin.json');
    const content = JSON.parse(fs.readFileSync(manifestPath, 'utf-8'));
    // info name 仍存在
    expect(content.name).toBe('openclaw-skills');
    // info skipMcpDiscovery 标志应为 true
    expect(content.skipMcpDiscovery).toBe(true);
  });

  it('skipMcpDiscovery=false 时清单不含该标志', async () => {
    await SkillService.ensureSkillPluginManifest(false);

    const manifestPath = path.join(tmpPluginDir, '.claude-plugin', 'plugin.json');
    const content = JSON.parse(fs.readFileSync(manifestPath, 'utf-8'));
    expect(content.skipMcpDiscovery).toBeUndefined();
  });

  it('幂等:重复调用覆盖写入清单', async () => {
    // info 第一次写入(无 skipMcpDiscovery)
    await SkillService.ensureSkillPluginManifest();
    const manifestPath = path.join(tmpPluginDir, '.claude-plugin', 'plugin.json');
    let content = JSON.parse(fs.readFileSync(manifestPath, 'utf-8'));
    expect(content.skipMcpDiscovery).toBeUndefined();

    // info 第二次写入(带 skipMcpDiscovery)
    await SkillService.ensureSkillPluginManifest(true);
    content = JSON.parse(fs.readFileSync(manifestPath, 'utf-8'));
    // info 内容应为最新
    expect(content.skipMcpDiscovery).toBe(true);
    expect(content.name).toBe('openclaw-skills');
  });

  it('插件目录不存在时自动创建', async () => {
    // info 删除插件目录
    fs.rmSync(tmpPluginDir, { recursive: true, force: true });
    expect(fs.existsSync(tmpPluginDir)).toBe(false);

    // info 调用后应自动创建插件目录和清单
    await SkillService.ensureSkillPluginManifest();

    const manifestPath = path.join(tmpPluginDir, '.claude-plugin', 'plugin.json');
    expect(fs.existsSync(manifestPath)).toBe(true);
  });
});

// info P1-E: reconcileSkills 插件清单生成
describe('reconcileSkills 插件清单生成', () => {
  it('对账时自动生成插件清单', async () => {
    (SkillStore.getAll as jest.Mock).mockResolvedValue([]);

    await reconcileSkills();

    // info 插件清单应存在
    const manifestPath = path.join(tmpPluginDir, '.claude-plugin', 'plugin.json');
    expect(fs.existsSync(manifestPath)).toBe(true);

    const content = JSON.parse(fs.readFileSync(manifestPath, 'utf-8'));
    expect(content.name).toBe('openclaw-skills');
  });

  it('插件清单生成失败时不阻断镜像对账', async () => {
    (SkillStore.getAll as jest.Mock).mockResolvedValue([
      { folderName: 'reconcile-plugin-1' },
    ]);

    // info 创建源 skill 目录
    const skillDir = path.join(tmpStorageDir, 'reconcile-plugin-1');
    fs.mkdirSync(skillDir, { recursive: true });
    fs.writeFileSync(path.join(skillDir, 'SKILL.md'), '# test');

    // info mock ensureSkillPluginManifest 抛错
    const spy = jest
      .spyOn(SkillService, 'ensureSkillPluginManifest')
      .mockRejectedValue(new Error('mock manifest failure'));

    // info 不应抛出异常
    await expect(reconcileSkills()).resolves.toBeUndefined();

    // info 镜像仍应被创建(对账未被阻断)
    const mirrorPath = path.join(tmpMirrorDir, 'reconcile-plugin-1');
    expect(fs.existsSync(mirrorPath)).toBe(true);

    spy.mockRestore();
  });
});
