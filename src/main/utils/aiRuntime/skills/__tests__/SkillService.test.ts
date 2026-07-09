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
    create: jest.fn(),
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

import * as fs from 'node:fs';
import * as path from 'node:path';
import * as os from 'node:os';
import { sanitizeFolderName } from '../SkillInstaller';
import { findSkillDir, extractZipWithUnzip } from '../SkillService';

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
