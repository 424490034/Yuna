/**
 * @jest-environment node
 */
// info SkillService 纯逻辑单元测试
// info 覆盖:sanitizeFolderName / findSkillDir / extractZipWithUnzip(zip-bomb + 路径穿越)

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
    description: 'test',
    version: '1.0.0',
    author: 'tester',
  }),
}));

// info mock openclaw utils/paths 避免 import.meta 在 CJS 中报错
jest.mock('../../../openclaw/utils/paths', () => ({
  getOpenClawResolvedDir: jest.fn().mockReturnValue('/tmp/openclaw'),
}));

// info mock SkillInstaller
jest.mock('../SkillInstaller', () => {
  const actual = jest.requireActual('../SkillInstaller');
  return {
    ...actual,
    skillInstaller: {
      install: jest.fn().mockResolvedValue(undefined),
      uninstall: jest.fn().mockResolvedValue(undefined),
      findSkillMd: jest.fn().mockReturnValue('/tmp/skill-dir/SKILL.md'),
      computeContentHash: jest.fn().mockResolvedValue('fakehash123'),
    },
  };
});

// info mock ClawHubService：install 跨实例共享，便于断言调用与模拟门禁失败
jest.mock('../../../openclaw/gateway/clawhub', () => {
  const install = jest.fn();
  return {
    ClawHubService: jest.fn().mockImplementation(() => ({ install })),
  };
});

import * as fs from 'node:fs';
import * as path from 'node:path';
import * as os from 'node:os';
import { sanitizeFolderName } from '../SkillInstaller';
import { findSkillDir, extractZipWithUnzip, SkillService } from '../SkillService';
import { ClawHubService } from '../../../openclaw/gateway/clawhub';
import { SkillStore, SkillAgentStore } from '../../../nodeServer/store/ai/skillStore';

// info 临时目录辅助
function makeTempDir(prefix: string): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), `skill-test-${prefix}-`));
}

describe('sanitizeFolderName', () => {
  it('应保留合法字符', () => {
    expect(sanitizeFolderName('my-skill_1')).toBe('my-skill_1');
  });

  it('应替换路径分隔符与特殊字符(消除目录穿越能力)', () => {
    const result = sanitizeFolderName('evil/..\\skill');
    // info 关键:替换分隔符后 .. 不再构成目录穿越
    expect(result).not.toContain('/');
    expect(result).not.toContain('\\');
    expect(result).not.toMatch(/^[.]{2}[/\\]/);
  });

  it('应限制长度', () => {
    const long = 'a'.repeat(200);
    expect(sanitizeFolderName(long).length).toBeLessThanOrEqual(80);
  });
});

describe('findSkillDir', () => {
  let tmpRoot: string;

  beforeEach(() => {
    tmpRoot = makeTempDir('findskill');
  });

  afterEach(() => {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  });

  it('根目录含 SKILL.md 时返回根', () => {
    fs.writeFileSync(path.join(tmpRoot, 'SKILL.md'), '# test');
    expect(findSkillDir(tmpRoot)).toBe(tmpRoot);
  });

  it('一级子目录含 SKILL.md 时返回子目录', () => {
    const sub = path.join(tmpRoot, 'my-skill');
    fs.mkdirSync(sub);
    fs.writeFileSync(path.join(sub, 'SKILL.md'), '# test');
    expect(findSkillDir(tmpRoot)).toBe(sub);
  });

  it('无 SKILL.md 时返回 null', () => {
    expect(findSkillDir(tmpRoot)).toBeNull();
  });
});

describe('extractZipWithUnzip 安全防护', () => {
  let tmpDest: string;

  beforeEach(() => {
    tmpDest = makeTempDir('extract');
  });

  afterEach(() => {
    fs.rmSync(tmpDest, { recursive: true, force: true });
  });

  it('非 zip 文件应抛错', async () => {
    const fakeZip = path.join(tmpDest, 'not-a-zip.zip');
    fs.writeFileSync(fakeZip, 'not a zip content');
    await expect(extractZipWithUnzip(fakeZip, tmpDest)).rejects.toThrow();
  });

  it('不存在的 zip 路径应抛错', async () => {
    await expect(
      extractZipWithUnzip(path.join(tmpDest, 'nonexistent.zip'), tmpDest),
    ).rejects.toThrow();
  });
});

describe('SkillService - 核心业务方法', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe('list', () => {
    it('返回所有已安装技能', async () => {
      const mockSkills = [{ id: 'skill-1', name: 'Test Skill' }];
      (SkillStore.getAll as jest.Mock).mockResolvedValue(mockSkills);
      const result = await SkillService.list();
      expect(result).toEqual(mockSkills);
      expect(SkillStore.getAll).toHaveBeenCalled();
    });
  });

  describe('uninstall', () => {
    it('卸载已安装的技能', async () => {
      (SkillStore.getBySkillId as jest.Mock).mockResolvedValue({
        skillId: 'test-skill',
        folderName: 'test-skill',
        name: 'Test Skill',
      });
      await SkillService.uninstall('test-skill');
      expect(SkillStore.deleteBySkillId).toHaveBeenCalledWith('test-skill');
    });

    it('技能不存在时抛错', async () => {
      (SkillStore.getBySkillId as jest.Mock).mockResolvedValue(null);
      await expect(SkillService.uninstall('nonexistent')).rejects.toThrow('Skill not found');
    });
  });

  describe('toggle', () => {
    it('切换技能启用状态', async () => {
      (SkillStore.getBySkillId as jest.Mock).mockResolvedValue({
        skillId: 'test-skill',
        name: 'Test Skill',
        isEnabled: false,
      });
      const result = await SkillService.toggle({
        skillId: 'test-skill',
        agentId: 'agent-1',
        enabled: true,
      });
      expect(result?.isEnabled).toBe(true);
      expect(SkillAgentStore.upsert).toHaveBeenCalledWith('agent-1', 'test-skill', true);
    });

    it('技能不存在时返回 null', async () => {
      (SkillStore.getBySkillId as jest.Mock).mockResolvedValue(null);
      const result = await SkillService.toggle({
        skillId: 'nonexistent',
        agentId: 'agent-1',
        enabled: false,
      });
      expect(result).toBeNull();
    });
  });

  describe('readFile', () => {
    it('读取合法路径文件', async () => {
      (SkillStore.getBySkillId as jest.Mock).mockResolvedValue({
        skillId: 'test-skill',
        folderName: 'test-skill',
      });
      // info 模拟 fs.readFile 返回内容
      const readFileSpy = jest.spyOn(fs.promises, 'readFile').mockResolvedValue('file content' as string);
      const result = await SkillService.readFile('test-skill', 'SKILL.md');
      expect(result).toBe('file content');
      readFileSpy.mockRestore();
    });

    it('路径遍历攻击应返回 null', async () => {
      (SkillStore.getBySkillId as jest.Mock).mockResolvedValue({
        skillId: 'test-skill',
        folderName: 'test-skill',
      });
      const result = await SkillService.readFile('test-skill', '../../../etc/passwd');
      expect(result).toBeNull();
    });

    it('技能不存在时返回 null', async () => {
      (SkillStore.getBySkillId as jest.Mock).mockResolvedValue(null);
      const result = await SkillService.readFile('nonexistent', 'SKILL.md');
      expect(result).toBeNull();
    });
  });

  describe('install', () => {
    let tmpDir: string;

    beforeEach(() => {
      tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'skill-install-'));
    });

    afterEach(() => {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    });

    it('从目录安装成功', async () => {
      // info 创建含 SKILL.md 的临时目录
      const skillDir = path.join(tmpDir, 'my-skill');
      fs.mkdirSync(skillDir);
      fs.writeFileSync(path.join(skillDir, 'SKILL.md'), '---\nname: My Skill\n---\nBody');

      (SkillStore.getBySkillId as jest.Mock).mockResolvedValue(null);
      (SkillStore.getByFolderName as jest.Mock).mockResolvedValue(null);

      const result = await SkillService.install({
        source: 'directory',
        identifier: skillDir,
      });

      expect(result).toBeDefined();
      expect(result.name).toBe('test-skill');
      expect(SkillStore.insert).toHaveBeenCalled();
    });

    it('目录不存在时抛错', async () => {
      await expect(
        SkillService.install({
          source: 'directory',
          identifier: path.join(tmpDir, 'nonexistent'),
        }),
      ).rejects.toThrow('Directory not found');
    });

    it('含脚本未显式批准时拒绝安装', async () => {
      const skillDir = path.join(tmpDir, 'scripted-skill');
      fs.mkdirSync(skillDir);
      fs.writeFileSync(path.join(skillDir, 'SKILL.md'), '---\nname: Scripted Skill\n---\nBody');
      fs.writeFileSync(path.join(skillDir, 'run.sh'), '#!/bin/sh\necho hi\n');

      (SkillStore.getBySkillId as jest.Mock).mockResolvedValue(null);
      (SkillStore.getByFolderName as jest.Mock).mockResolvedValue(null);

      await expect(
        SkillService.install({ source: 'directory', identifier: skillDir }),
      ).rejects.toThrow(/需用户显式批准/);
    });

    it('含脚本且显式批准后允许安装', async () => {
      const skillDir = path.join(tmpDir, 'scripted-approved');
      fs.mkdirSync(skillDir);
      fs.writeFileSync(path.join(skillDir, 'SKILL.md'), '---\nname: Scripted Approved\n---\nBody');
      fs.writeFileSync(path.join(skillDir, 'run.sh'), '#!/bin/sh\necho hi\n');

      (SkillStore.getBySkillId as jest.Mock).mockResolvedValue(null);
      (SkillStore.getByFolderName as jest.Mock).mockResolvedValue(null);

      const result = await SkillService.install({
        source: 'directory',
        identifier: skillDir,
        approveScripts: true,
      });
      expect(result).toBeDefined();
      expect(SkillStore.insert).toHaveBeenCalled();
    });
  });

  describe('install - clawhub 统一门禁', () => {
    // info 复用模块 mock 中跨实例共享的 install 方法
    const clawHub = new ClawHubService() as jest.Mocked<ClawHubService>;
    // info 随机 slug 保证目标目录在真实文件系统中不存在
    const slug = `gate-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

    beforeEach(() => {
      jest.clearAllMocks();
      clawHub.install.mockResolvedValue(undefined);
      (SkillStore.insert as jest.Mock).mockResolvedValue(undefined);
      (SkillStore.getBySkillId as jest.Mock).mockResolvedValue(null);
      (SkillStore.getByFolderName as jest.Mock).mockResolvedValue(null);
    });

    it('正常安装时调用 ClawHubService.install 并传入 approveScripts', async () => {
      const result = await SkillService.install({
        source: 'clawhub',
        identifier: slug,
        approveScripts: true,
      });

      expect(clawHub.install).toHaveBeenCalledWith({
        slug,
        approveScripts: true,
      });
      expect(result.source).toBe('clawhub');
      expect(SkillStore.insert).toHaveBeenCalled();
    });

    it('门禁错误向上抛出且不注册技能', async () => {
      clawHub.install.mockRejectedValueOnce(
        new Error('技能包含脚本、命令或安装钩子，需用户显式批准后再安装：run.sh'),
      );

      await expect(
        SkillService.install({ source: 'clawhub', identifier: slug }),
      ).rejects.toThrow(/需用户显式批准/);

      expect(SkillStore.insert).not.toHaveBeenCalled();
    });

    it('slug 非法时不调用安装服务', async () => {
      await expect(
        SkillService.install({ source: 'clawhub', identifier: '../evil' }),
      ).rejects.toThrow(/非法技能标识/);

      expect(clawHub.install).not.toHaveBeenCalled();
    });
  });
});
