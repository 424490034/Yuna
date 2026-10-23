/**
 * @jest-environment node
 */
// info SkillInstaller 核心路径测试
// info 覆盖: install(拷贝/备份回滚/同路径跳过) / uninstall / computeContentHash / findSkillMd

jest.mock('../../../logger', () => ({
  aiLogger: {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
  },
}));

import * as fs from 'node:fs';
import * as path from 'node:path';
import * as os from 'node:os';
import { SkillInstaller } from '../SkillInstaller';

function makeTempDir(prefix: string): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), `installer-test-${prefix}-`));
}

describe('SkillInstaller', () => {
  let installer: SkillInstaller;

  beforeEach(() => {
    installer = new SkillInstaller();
  });

  describe('install', () => {
    let srcDir: string;
    let destDir: string;

    beforeEach(() => {
      srcDir = makeTempDir('src');
      fs.writeFileSync(path.join(srcDir, 'SKILL.md'), '---\nname: Test\n---\nBody');
      fs.mkdirSync(path.join(srcDir, 'sub'));
      fs.writeFileSync(path.join(srcDir, 'sub', 'helper.js'), '// helper');
    });

    afterEach(() => {
      if (fs.existsSync(srcDir)) fs.rmSync(srcDir, { recursive: true, force: true });
      if (fs.existsSync(destDir)) fs.rmSync(destDir, { recursive: true, force: true });
    });

    it('拷贝源目录到目标路径', async () => {
      destDir = makeTempDir('dest');
      await installer.install(srcDir, destDir);

      // info 验证文件已拷贝
      expect(fs.existsSync(path.join(destDir, 'SKILL.md'))).toBe(true);
      expect(fs.existsSync(path.join(destDir, 'sub', 'helper.js'))).toBe(true);
    });

    it('清单名称非法时拒绝安装', async () => {
      fs.writeFileSync(path.join(srcDir, 'SKILL.md'), '---\nname: Bad Name!\n---\nBody');
      destDir = makeTempDir('dest');
      await expect(installer.install(srcDir, destDir)).rejects.toThrow('技能清单校验失败');
      expect(fs.readdirSync(destDir)).toHaveLength(0);
    });

    it('清单名称含连字符与下划线时允许安装', async () => {
      fs.writeFileSync(
        path.join(srcDir, 'SKILL.md'),
        '---\nname: my-skill_1\nversion: 1.2.3\n---\nBody',
      );
      destDir = makeTempDir('dest');
      await expect(installer.install(srcDir, destDir)).resolves.toBeUndefined();
      expect(fs.existsSync(path.join(destDir, 'SKILL.md'))).toBe(true);
    });

    it('目标已存在时备份后拷贝', async () => {      destDir = makeTempDir('dest');
      fs.writeFileSync(path.join(destDir, 'existing.txt'), 'old');

      await installer.install(srcDir, destDir);

      // info 验证新文件已拷贝
      expect(fs.existsSync(path.join(destDir, 'SKILL.md'))).toBe(true);
      // info 备份文件应已删除
      expect(fs.existsSync(`${destDir}.bak`)).toBe(false);
    });

    it('源目录等于目标目录时跳过', async () => {
      destDir = srcDir;
      await installer.install(srcDir, destDir);
      expect(fs.existsSync(path.join(destDir, 'SKILL.md'))).toBe(true);
    });

    it('安装失败时回滚备份', async () => {
      destDir = makeTempDir('dest');
      fs.writeFileSync(path.join(destDir, 'original.txt'), 'original data');

      // info 模拟安装失败：删除源目录
      jest.spyOn(fs.promises, 'copyFile').mockRejectedValue(new Error('Copy failed'));

      await expect(installer.install(srcDir, destDir)).rejects.toThrow('Copy failed');

      jest.restoreAllMocks();

      // info 验证备份已被回滚
      expect(fs.existsSync(path.join(destDir, 'original.txt'))).toBe(true);
    });
  });

  describe('uninstall', () => {
    it('删除存在的目录', async () => {
      const dir = makeTempDir('uninstall');
      fs.writeFileSync(path.join(dir, 'file.txt'), 'content');
      await installer.uninstall(dir);
      expect(fs.existsSync(dir)).toBe(false);
    });

    it('不存在的目录静默忽略', async () => {
      const dir = path.join(os.tmpdir(), 'nonexistent-uninstall-test-dir');
      await expect(installer.uninstall(dir)).resolves.toBeUndefined();
    });
  });

  describe('findSkillMd', () => {
    let skillDir: string;

    beforeEach(() => {
      skillDir = makeTempDir('findskillmd');
    });

    afterEach(() => {
      fs.rmSync(skillDir, { recursive: true, force: true });
    });

    it('找到 SKILL.md（大写）', () => {
      fs.writeFileSync(path.join(skillDir, 'SKILL.md'), '# test');
      expect(installer.findSkillMd(skillDir)).toBe(path.join(skillDir, 'SKILL.md'));
    });

    it('找到 skill.md（小写）', () => {
      fs.writeFileSync(path.join(skillDir, 'skill.md'), '# test');
      // info Windows 文件系统不区分大小写，验证能找到文件即可
      expect(installer.findSkillMd(skillDir)).toBeTruthy();
    });

    it('未找到时返回 null', () => {
      expect(installer.findSkillMd(skillDir)).toBeNull();
    });
  });

  describe('computeContentHash', () => {
    let skillDir: string;

    beforeEach(() => {
      skillDir = makeTempDir('contenthash');
    });

    afterEach(() => {
      fs.rmSync(skillDir, { recursive: true, force: true });
    });

    it('计算 SKILL.md 的 SHA-256', async () => {
      fs.writeFileSync(path.join(skillDir, 'SKILL.md'), 'test content');
      const hash = await installer.computeContentHash(skillDir);
      expect(hash).toMatch(/^[a-f0-9]{64}$/);
    });

    it('SKILL.md 不存在时抛错', async () => {
      await expect(installer.computeContentHash(skillDir)).rejects.toThrow('SKILL.md not found');
    });
  });
});