// info Skills 核心业务服务
// info 对齐 cherry-studio SkillService：安装/卸载/更新/启用/禁用/市场源处理

// info unzip 无类型声明，动态导入时使用 any

import * as fs from 'node:fs';
import * as path from 'node:path';
import { skillInstaller, SKILLS_STORAGE_DIR, sanitizeFolderName } from './SkillInstaller';
import { aiLogger } from '../../logger';
import { SkillStore, SkillAgentStore } from '../../nodeServer/store/ai/skillStore';
import type { InstalledSkill } from '../../nodeServer/store/ai/skillStore';
import { parseSkillMdFile } from './SkillMetadataParser';

// info 市场安装来源类型
type InstallSource = 'clawhub' | 'claude-plugins' | 'skills.sh' | 'zip' | 'directory';

// info ZIP 提取硬限(防 zip-bomb)
const MAX_EXTRACTED_SIZE = 100 * 1024 * 1024; // info 100MB
const MAX_EXTRACTED_FILES = 1000; // info 最多 1000 个文件

// info 安装选项
export interface SkillInstallOptions {
  source: InstallSource;
  // info clawhub: slug; claude-plugins/skills.sh: owner/repo[/path]; zip: zipPath; directory: dirPath
  identifier: string;
  // info zip/directory 可选文件夹名
  folderName?: string;
}

// info 切换选项
export interface SkillToggleOptions {
  skillId: string;
  agentId: string;
  enabled: boolean;
}

// info Skills 存储目录
function getSkillStorageDir(): string {
  if (!fs.existsSync(SKILLS_STORAGE_DIR)) {
    fs.mkdirSync(SKILLS_STORAGE_DIR, { recursive: true });
  }
  return SKILLS_STORAGE_DIR;
}

function getSkillPath(folderName: string): string {
  return path.join(getSkillStorageDir(), folderName);
}

class SkillServiceClass {
  private installer = skillInstaller;

  // info 列出所有已安装技能
  async list(): Promise<InstalledSkill[]> {
    return SkillStore.getAll();
  }

  // info 按 ID 获取
  async getById(skillId: string): Promise<InstalledSkill | null> {
    return SkillStore.getBySkillId(skillId);
  }

  // info 按文件夹名获取
  async getByFolderName(folderName: string): Promise<InstalledSkill | null> {
    return SkillStore.getByFolderName(folderName);
  }

  // info 获取技能目录绝对路径
  getSkillDirectory(folderName: string): string {
    return getSkillPath(folderName);
  }

  // info 安装技能
  async install(options: SkillInstallOptions): Promise<InstalledSkill> {
    const { source, identifier } = options;

    switch (source) {
      case 'clawhub':
        return this.installFromClawhub(identifier);
      case 'claude-plugins':
        return this.installFromClaudePlugins(identifier);
      case 'skills.sh':
        return this.installFromSkillsSh(identifier);
      case 'zip':
        return this.installFromZip(identifier, options.folderName);
      case 'directory':
        return this.installFromDirectory(identifier, options.folderName);
      default:
        throw new Error(`Unknown install source: ${source}`);
    }
  }

  // info 从 ClawHub 安装
  private async installFromClawhub(slug: string): Promise<InstalledSkill> {
    const folderName = sanitizeFolderName(slug);
    const destPath = getSkillPath(folderName);

    // info 检查是否已安装
    if (fs.existsSync(destPath)) {
      throw new Error(`Skill already installed: ${slug}`);
    }

    // info 通过 clawhub CLI 安装
    try {
      const { execSync } = await import('node:child_process');
      execSync(`clawhub install "${slug}"`, {
        cwd: getSkillStorageDir(),
        stdio: 'pipe',
        timeout: 120_000,
      });
    } catch {
      // info CLI 失败回退到 git clone
      const repoUrl = `https://github.com/${slug}.git`;
      await this.installer.gitClone(repoUrl, destPath);
    }

    return this.registerSkillFromDir(destPath, 'clawhub', slug);
  }

  // info 从 claude-plugins.dev 安装
  // info identifier 格式: owner/repo[/path](path 为仓库内 skill 子目录,可选)
  private async installFromClaudePlugins(identifier: string): Promise<InstalledSkill> {
    const parts = identifier.split('/').filter(Boolean);
    if (parts.length < 2) {
      throw new Error('claude-plugins 标识格式应为 owner/repo[/path]');
    }
    const owner = parts[0];
    const repo = parts[1];
    const subPath = parts.slice(2).join('/');

    const folderName = sanitizeFolderName(subPath ? `${repo}-${path.basename(subPath)}` : repo);
    const destPath = getSkillPath(folderName);
    if (fs.existsSync(destPath)) {
      throw new Error(`Skill already installed: ${folderName}`);
    }

    const repoUrl = `https://github.com/${owner}/${repo}.git`;
    await this.installer.gitClone(repoUrl, destPath);

    // info 若指定子路径,定位到子目录(克隆下来的目录内可能含多 skill)
    const skillDir = subPath ? path.join(destPath, subPath) : destPath;
    return this.registerSkillFromDir(skillDir, 'claude-plugins', `${owner}/${repo}`);
  }

  // info 从 skills.sh 安装
  // info identifier 格式: owner/repo[/skill](skill 为仓库内 skill 名,可选)
  private async installFromSkillsSh(identifier: string): Promise<InstalledSkill> {
    const parts = identifier.split('/').filter(Boolean);
    if (parts.length < 2) {
      throw new Error('skills.sh 标识格式应为 owner/repo[/skill]');
    }
    const owner = parts[0];
    const repo = parts[1];
    const skillName = parts[2];

    const folderName = sanitizeFolderName(skillName || repo);
    const destPath = getSkillPath(folderName);
    if (fs.existsSync(destPath)) {
      throw new Error(`Skill already installed: ${folderName}`);
    }

    const repoUrl = `https://github.com/${owner}/${repo}.git`;
    await this.installer.gitClone(repoUrl, destPath);

    // info skills.sh 仓库结构:仓库根或 skills/<name>/ 下含 SKILL.md
    const skillDir = skillName ? path.join(destPath, 'skills', skillName) : destPath;
    return this.registerSkillFromDir(skillDir, 'skills.sh', `${owner}/${repo}`);
  }

  // info 从 ZIP 安装
  private async installFromZip(zipPath: string, folderName?: string): Promise<InstalledSkill> {
    if (!zipPath.endsWith('.zip')) throw new Error('Not a zip file');

    // info 解压到临时目录
    const tempDir = path.join(getSkillStorageDir(), '.temp-install');
    if (fs.existsSync(tempDir)) fs.rmSync(tempDir, { recursive: true });
    fs.mkdirSync(tempDir, { recursive: true });

    try {
      // info 使用 unzip 包解压（流式，带大小和文件数限制）
      await extractZipWithUnzip(zipPath, tempDir);

      // info 查找包含 SKILL.md 的目录
      const skillDir = findSkillDir(tempDir);
      if (!skillDir) throw new Error('No SKILL.md found in ZIP');

      const targetName = folderName || sanitizeFolderName(path.basename(skillDir));
      const destPath = getSkillPath(targetName);

      if (fs.existsSync(destPath)) {
        throw new Error(`Skill already exists: ${targetName}`);
      }

      await this.installer.install(skillDir, destPath);
      return this.registerSkillFromDir(destPath, 'zip');
    } finally {
      if (fs.existsSync(tempDir)) fs.rmSync(tempDir, { recursive: true });
    }
  }

  // info 从目录安装
  private async installFromDirectory(dirPath: string, folderName?: string): Promise<InstalledSkill> {
    if (!fs.existsSync(dirPath)) throw new Error(`Directory not found: ${dirPath}`);

    const skillDir = findSkillDir(dirPath);
    if (!skillDir) throw new Error('No SKILL.md found in directory');

    const targetName = folderName || sanitizeFolderName(path.basename(skillDir));
    const destPath = getSkillPath(targetName);

    if (fs.existsSync(destPath)) {
      throw new Error(`Skill already exists: ${targetName}`);
    }

    await this.installer.install(skillDir, destPath);
    return this.registerSkillFromDir(destPath, 'directory');
  }

  // info 从已安装目录注册技能到数据库
  private async registerSkillFromDir(
    dirPath: string,
    source: string,
    sourceUrl?: string,
  ): Promise<InstalledSkill> {
    const skillMdPath = this.installer.findSkillMd(dirPath);
    if (!skillMdPath) throw new Error('SKILL.md not found');

    const metadata = parseSkillMdFile(skillMdPath);
    if (!metadata) throw new Error('Failed to parse SKILL.md');

    const contentHash = await this.installer.computeContentHash(dirPath);
    const folderName = path.basename(dirPath);
    const skillId = folderName;

    const skill: InstalledSkill = {
      id: skillId,
      name: metadata.name,
      description: metadata.description,
      folderName,
      source,
      sourceUrl: sourceUrl || null,
      namespace: null,
      author: metadata.author || null,
      tags: metadata.tags,
      contentHash,
      isEnabled: true,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };

    await SkillStore.insert(skill);
    aiLogger.info(`[SkillService] 已安装技能: ${metadata.name} (${skillId})`);
    return skill;
  }

  // info 卸载技能
  async uninstall(skillId: string): Promise<void> {
    const skill = await SkillStore.getBySkillId(skillId);
    if (!skill) throw new Error(`Skill not found: ${skillId}`);

    const skillPath = getSkillPath(skill.folderName);
    await this.installer.uninstall(skillPath);
    await SkillStore.deleteBySkillId(skillId);
    aiLogger.info(`[SkillService] 已卸载技能: ${skill.name} (${skillId})`);
  }

  // info 切换技能启用状态（Agent 级别）
  async toggle(options: SkillToggleOptions): Promise<InstalledSkill | null> {
    const skill = await SkillStore.getBySkillId(options.skillId);
    if (!skill) return null;

    await SkillAgentStore.upsert(options.agentId, options.skillId, options.enabled);
    return { ...skill, isEnabled: options.enabled };
  }

  // info 检查更新（比对 contentHash）
  async checkForUpdate(skillId: string): Promise<{ hasUpdate: boolean; currentHash: string }> {
    const skill = await SkillStore.getBySkillId(skillId);
    if (!skill) throw new Error(`Skill not found: ${skillId}`);

    const skillPath = getSkillPath(skill.folderName);
    if (!fs.existsSync(skillPath)) {
      return { hasUpdate: false, currentHash: skill.contentHash };
    }

    const currentHash = await this.installer.computeContentHash(skillPath);
    return { hasUpdate: currentHash !== skill.contentHash, currentHash };
  }

  // info 更新技能哈希（重新计算后更新 DB）
  async refreshContentHash(skillId: string): Promise<string> {
    const skill = await SkillStore.getBySkillId(skillId);
    if (!skill) throw new Error(`Skill not found: ${skillId}`);

    const skillPath = getSkillPath(skill.folderName);
    const newHash = await this.installer.computeContentHash(skillPath);
    await SkillStore.update(skillId, { contentHash: newHash });
    return newHash;
  }

  // info 读取技能文件（带路径遍历保护）
  async readFile(skillId: string, filename: string): Promise<string | null> {
    const skill = await SkillStore.getBySkillId(skillId);
    if (!skill) return null;

    const skillRoot = getSkillPath(skill.folderName);
    const filePath = path.resolve(skillRoot, filename);

    // info 防止路径遍历
    if (!filePath.startsWith(skillRoot + path.sep)) return null;

    try {
      return await fs.promises.readFile(filePath, 'utf-8');
    } catch {
      return null;
    }
  }

  // info 列出技能文件树
  async listFiles(skillId: string): Promise<Array<{ name: string; path: string; type: string }>> {
    const skill = await SkillStore.getBySkillId(skillId);
    if (!skill) return [];

    const skillRoot = getSkillPath(skill.folderName);
    return this.buildFileTree(skillRoot, '');
  }

  private buildFileTree(
    dir: string,
    relativePrefix: string,
  ): Array<{ name: string; path: string; type: string }> {
    const result: Array<{ name: string; path: string; type: string }> = [];
    try {
      const entries = fs.readdirSync(dir, { withFileTypes: true });
      for (const entry of entries) {
        if (entry.name.startsWith('.') || entry.name === 'node_modules') continue;
        const relPath = relativePrefix ? `${relativePrefix}/${entry.name}` : entry.name;
        if (entry.isDirectory()) {
          result.push({ name: entry.name, path: relPath, type: 'directory' });
          result.push(...this.buildFileTree(path.join(dir, entry.name), relPath));
        } else {
          result.push({ name: entry.name, path: relPath, type: 'file' });
        }
      }
    } catch {
      // 忽略读取错误
    }
    return result;
  }
}

// info 使用 unzip 包解压(流式,含 zip-bomb 防护与路径穿越防护)
// info 限制:解压总大小 ≤ 100MB、文件数 ≤ 1000、禁止 .. 路径
// info unzip 无类型声明,用 unknown 桥接
type UnzipEntry = import('node:stream').Readable & {
  path: string;
  type: string;
  autodrain: () => void;
};
type UnzipParser = NodeJS.ReadWriteStream & {
  on: (event: string, listener: (...args: unknown[]) => void) => UnzipParser;
  destroy: () => void;
};

// info 导出供单元测试
export async function extractZipWithUnzip(zipPath: string, destDir: string): Promise<void> {
  const unzipMod = await import('unzip');
  const Parse = (unzipMod as unknown as { Parse: new () => UnzipParser }).Parse;

  return new Promise<void>((resolve, reject) => {
    const readStream = fs.createReadStream(zipPath);
    const parser = new Parse();
    let totalSize = 0;
    let fileCount = 0;
    let aborted = false;

    const abort = (err: Error): void => {
      if (aborted) return;
      aborted = true;
      readStream.destroy();
      parser.destroy();
      reject(err);
    };

    parser.on('entry', (entryUnknown: unknown) => {
      const entry = entryUnknown as UnzipEntry;
      if (aborted) {
        entry.autodrain();
        return;
      }

      // info 文件数硬限
      fileCount += 1;
      if (fileCount > MAX_EXTRACTED_FILES) {
        abort(new Error(`ZIP 文件数超过上限 ${MAX_EXTRACTED_FILES}`));
        entry.autodrain();
        return;
      }

      // info 路径穿越防护:禁止绝对路径与 ..
      const entryPath = entry.path || '';
      const resolved = path.resolve(destDir, entryPath);
      const rel = path.relative(destDir, resolved);
      if (rel.startsWith('..') || path.isAbsolute(rel)) {
        abort(new Error(`ZIP 包含非法路径: ${entryPath}`));
        entry.autodrain();
        return;
      }

      if (entry.type === 'Directory') {
        try {
          fs.mkdirSync(resolved, { recursive: true });
        } catch (err) {
          abort(err instanceof Error ? err : new Error(String(err)));
        }
        entry.autodrain();
        return;
      }

      // info 文件:流式写入并累计大小
      try {
        fs.mkdirSync(path.dirname(resolved), { recursive: true });
      } catch (err) {
        abort(err instanceof Error ? err : new Error(String(err)));
        entry.autodrain();
        return;
      }

      const writeStream = fs.createWriteStream(resolved);
      entry.on('data', (chunk: Buffer) => {
        totalSize += chunk.length;
        // info 总大小硬限
        if (totalSize > MAX_EXTRACTED_SIZE) {
          abort(new Error(`ZIP 解压总大小超过上限 ${MAX_EXTRACTED_SIZE} 字节`));
          writeStream.destroy();
          entry.destroy();
        }
      });
      entry.pipe(writeStream);
      entry.on('error', (err: Error) => abort(err));
    });

    parser.on('close', () => {
      if (!aborted) resolve();
    });
    parser.on('error', (err: Error) => abort(err));
    readStream.on('error', (err: Error) => abort(err));

    readStream.pipe(parser);
  });
}

// info 在目录树中查找包含 SKILL.md 的目录(导出供测试)
export function findSkillDir(root: string): string | null {
  if (hasSkillMd(root)) return root;
  try {
    const entries = fs.readdirSync(root, { withFileTypes: true });
    for (const entry of entries) {
      if (entry.isDirectory() && !entry.name.startsWith('.')) {
        const subDir = path.join(root, entry.name);
        if (hasSkillMd(subDir)) return subDir;
        // info 递归一层
        const subEntries = fs.readdirSync(subDir, { withFileTypes: true });
        for (const sub of subEntries) {
          if (sub.isDirectory() && !sub.name.startsWith('.')) {
            const deepDir = path.join(subDir, sub.name);
            if (hasSkillMd(deepDir)) return deepDir;
          }
        }
      }
    }
  } catch {
    // 忽略读取错误
  }
  return null;
}

function hasSkillMd(dir: string): boolean {
  for (const name of ['SKILL.md', 'skill.md', 'Skill.md']) {
    if (fs.existsSync(path.join(dir, name))) return true;
  }
  return false;
}

// info 全局单例
export const SkillService = new SkillServiceClass();
