/**
 * 技能发布单测：清单校验、密钥扫描、zip 产物结构与非法路径过滤。
 */
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import JSZip from 'jszip';
import {
  isPackableRelativePath,
  parseSkillFrontmatterManifest,
  scanPackageSecrets,
  validatePublishManifest,
} from '../skillPackagePublishCore';
import { publishSkillPackage } from '../skillPackagePublish';

/** 创建技能目录并写入 SKILL.md */
async function makeSkillDir(skillMd: string): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'yuna-publish-'));
  await fs.writeFile(path.join(dir, 'SKILL.md'), skillMd, 'utf8');
  return dir;
}

describe('skillPackagePublishCore', () => {
  it('解析 frontmatter 清单并校验', () => {
    const parsed = parseSkillFrontmatterManifest(
      '---\nname: demo-skill\ndescription: 演示\nversion: 1.0.0\n---\n\n正文\n',
    );
    expect(parsed.name).toBe('demo-skill');
    const validation = validatePublishManifest({ skillContent: '---\nname: demo\n---\n' });
    expect(validation.ok).toBe(true);
  });

  it('非法清单拒绝', () => {
    const validation = validatePublishManifest({ skillContent: '---\nname: "bad name!"\n---\n' });
    expect(validation.ok).toBe(false);
  });

  it('扫描命中凭据形态但不回传明文', () => {
    const result = scanPackageSecrets([
      { path: 'SKILL.md', content: '第一行\nkey=sk-abcdefghijklmnopqrstuvwxyz0123\n' },
    ]);
    expect(result.found).toBe(true);
    expect(result.hits[0].name).toBe('ApiKeyToken');
    expect(result.hits[0].line).toBe(2);
    expect(result.hits[0].masked).not.toContain('uvwxyz0123');
  });

  it('跳过依赖与版本库目录', () => {
    expect(isPackableRelativePath('node_modules/a/index.js')).toBe(false);
    expect(isPackableRelativePath('.git/config')).toBe(false);
    expect(isPackableRelativePath('docs/a.md')).toBe(true);
  });
});

describe('publishSkillPackage', () => {
  it('生成可被导入流程识别的 zip 结构', async () => {
    const skillDir = await makeSkillDir(
      '---\nname: demo-skill\ndescription: 演示技能\nversion: 1.0.0\n---\n\n## 步骤\n\n1. 执行\n',
    );
    await fs.writeFile(path.join(skillDir, 'notes.md'), '# 备注\n', 'utf8');
    const artifact = path.join(skillDir, 'out', 'demo.zip');
    const result = await publishSkillPackage({ skillDir, artifactPath: artifact, format: 'zip' });
    expect(result.ok).toBe(true);
    const buffer = await fs.readFile(artifact);
    const zip = await JSZip.loadAsync(buffer);
    expect(Object.keys(zip.files).sort()).toEqual(['SKILL.md', 'notes.md']);
  });

  it('密钥命中拒绝出包', async () => {
    const skillDir = await makeSkillDir(
      '---\nname: leak-skill\ndescription: 泄漏\n---\n\nkey: sk-abcdefghijklmnopqrstuvwxyz0123\n',
    );
    const result = await publishSkillPackage({
      skillDir,
      artifactPath: path.join(skillDir, 'leak.zip'),
      format: 'zip',
    });
    expect(result.ok).toBe(false);
    expect(result.secrets).toHaveLength(1);
    await expect(fs.stat(path.join(skillDir, 'leak.zip'))).rejects.toBeTruthy();
  });

  it('缺少 SKILL.md 拒绝', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'yuna-publish-empty-'));
    await fs.writeFile(path.join(dir, 'readme.txt'), 'x', 'utf8');
    const result = await publishSkillPackage({
      skillDir: dir,
      artifactPath: path.join(dir, 'out.zip'),
      format: 'zip',
    });
    expect(result.ok).toBe(false);
    expect(result.errors).toContain('缺少 SKILL.md');
  });
});
