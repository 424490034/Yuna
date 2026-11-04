// info Skills 文件操作层
// info 拷贝/备份恢复/SHA-256/安全删除

import * as fs from 'node:fs';
import * as path from 'node:path';
import * as crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { aiLogger } from '../../logger';
import { computeDirectorySri, type SkillDirectoryEntry } from './skillIntegrityCore';
// info 安装前清单校验（名称/版本/入口合法性）
import { validateSkillManifest } from '../ide/skills/skillPackageCore';
import { parseSkillMdFile } from './SkillMetadataParser';

// info git 命令异步执行器：安装期间不阻塞主进程事件循环（阻塞会导致 IDE/CDP 假死）
const execFileAsync = promisify(execFile);

// info Skills 存储根目录
export const SKILLS_STORAGE_DIR = path.join(
  process.env.HOME || process.env.USERPROFILE || '~',
  '.openclaw',
  'skills',
);

// info SDK 配置目录下的 Skills 镜像根目录
// info SDK 通过 CLAUDE_CONFIG_DIR 环境变量发现全局 skills,需将托管库镜像到此目录
export const SKILLS_MIRROR_DIR = path.join(
  process.env.HOME || process.env.USERPROFILE || '~',
  '.openclaw',
  '.claude',
  'skills',
);

// info 文件夹名校验：最大长度、禁止空字节和路径分隔符
export function sanitizeFolderName(name: string): string {
  const safe = name
    .replace(/[/\\]/g, '_')
    .replace(/\0/g, '')
    .replace(/[^a-zA-Z0-9_.-]/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_|_$/g, '');
  return safe.slice(0, 80);
}

export class SkillInstaller {
  /**
   * 安装前校验 SKILL.md 清单
   *
   * 缺失 SKILL.md 时保持历史宽松行为（由调用方决定是否可安装）。
   */
  private assertManifest(sourceDir: string): void {
    const skillMdPath = this.findSkillMd(sourceDir);
    if (!skillMdPath) {
      return;
    }
    const metadata = parseSkillMdFile(skillMdPath);
    const name =
      metadata?.name && metadata.name !== 'unknown'
        ? metadata.name
        : path.basename(sourceDir);
    const validation = validateSkillManifest({
      name,
      ...(metadata?.version ? { version: metadata.version } : {}),
      ...(metadata?.description ? { description: metadata.description } : {}),
      entry: 'SKILL.md',
    });
    if (!validation.ok) {
      throw new Error(`技能清单校验失败: ${validation.errors.join('; ')}`);
    }
    for (const warning of validation.warnings) {
      aiLogger.warn(`[SkillInstaller] ${warning}`);
    }
  }

  // info 安装：拷贝源目录到目标路径，带备份回滚
  async install(sourceDir: string, destPath: string): Promise<void> {
    if (path.resolve(sourceDir) === path.resolve(destPath)) return;
    // info 先校验清单，避免把非法技能写入托管目录
    this.assertManifest(sourceDir);

    const backupPath = `${destPath}.bak`;
    let hasBackup = false;

    try {
      if (fs.existsSync(destPath)) {
        await this.safeRemove(backupPath);
        fs.renameSync(destPath, backupPath);
        hasBackup = true;
        aiLogger.info(`[SkillInstaller] 已备份现有目录: ${backupPath}`);
      }

      await this.copyRecursive(sourceDir, destPath);
      // info 拷贝后 SRI 完整性校验：目标目录内容必须与源目录逐字节一致（防拷贝/竞态导致的静默损坏）
      // info 校验失败即抛错，由外层 catch 用 .bak 回滚，绝不留下半损坏的技能目录
      await this.assertCopyIntegrity(sourceDir, destPath);
      aiLogger.info(`[SkillInstaller] 已安装到: ${destPath}`);

      if (hasBackup) {
        await this.safeRemove(backupPath);
      }
    } catch (error) {
      if (hasBackup) {
        await this.safeRemove(destPath);
        try {
          fs.renameSync(backupPath, destPath);
        } catch {
          /* info 回滚失败，忽略 */
        }
      }
      throw error;
    }
  }

  // info 卸载：删除目录（ENOENT 时静默忽略）
  async uninstall(skillPath: string): Promise<void> {
    try {
      await fs.promises.rm(skillPath, { recursive: true, force: true });
      aiLogger.info(`[SkillInstaller] 已删除: ${skillPath}`);
    } catch (error) {
      const nodeError = error as NodeJS.ErrnoException;
      if (nodeError.code !== 'ENOENT') throw error;
    }
  }

  // info 计算 SKILL.md 的 SHA-256 哈希
  async computeContentHash(skillDir: string): Promise<string> {
    const skillMdPath = this.findSkillMd(skillDir);
    if (!skillMdPath) throw new Error(`SKILL.md not found in ${skillDir}`);
    const content = await fs.promises.readFile(skillMdPath, 'utf-8');
    return crypto.createHash('sha256').update(content).digest('hex');
  }

  // info 计算整个技能目录的哈希（排除指定相对路径文件）
  async computeDirectoryHash(
    skillDir: string,
    options?: { ignoredRelativePaths?: string[] },
  ): Promise<string> {
    const ignored = new Set(options?.ignoredRelativePaths ?? []);
    const hash = crypto.createHash('sha256');

    // info 递归收集并排序文件路径，确保跨平台哈希一致
    const files = this.collectFiles(skillDir, skillDir, ignored);
    files.sort();

    for (const relativePath of files) {
      const fullPath = path.join(skillDir, relativePath);
      const content = await fs.promises.readFile(fullPath);
      hash.update(relativePath);
      hash.update(content);
    }

    return hash.digest('hex');
  }

  // info 递归收集目录下所有文件（排除被忽略的路径）
  private collectFiles(
    dir: string,
    root: string,
    ignored: Set<string>,
  ): string[] {
    const result: string[] = [];
    const entries = fs.readdirSync(dir, { withFileTypes: true });

    for (const entry of entries) {
      const fullPath = path.join(dir, entry.name);
      const relativePath = path.relative(root, fullPath);

      if (ignored.has(relativePath) || ignored.has(entry.name)) continue;

      if (entry.isDirectory()) {
        result.push(...this.collectFiles(fullPath, root, ignored));
      } else if (entry.isFile()) {
        result.push(relativePath);
      }
    }

    return result;
  }

  // info 查找 SKILL.md（不区分大小写）
  findSkillMd(skillDir: string): string | null {
    for (const name of ['SKILL.md', 'skill.md', 'Skill.md']) {
      const p = path.join(skillDir, name);
      if (fs.existsSync(p)) return p;
    }
    return null;
  }

  // info git clone（浅克隆）
  async gitClone(repoUrl: string, destDir: string): Promise<void> {
    const gitCmd = this.findGit() ?? 'git';
    const cloneArgs = (branch?: string): string[] => [
      'clone',
      '--depth',
      '1',
      ...(branch ? ['--branch', branch] : []),
      '--',
      repoUrl,
      destDir,
    ];
    try {
      // info 解析默认分支
      const branch = await this.resolveDefaultBranch(gitCmd, repoUrl);
      if (branch) {
        await execFileAsync(gitCmd, cloneArgs(branch), { timeout: 120_000, windowsHide: true });
        return;
      }
    } catch {
      // info 回退：无分支指定
    }
    try {
      await execFileAsync(gitCmd, cloneArgs(), { timeout: 120_000, windowsHide: true });
    } catch {
      // info 回退到 master 分支
      await execFileAsync(gitCmd, cloneArgs('master'), { timeout: 120_000, windowsHide: true });
    }
  }

  // info 递归拷贝目录
  private async copyRecursive(src: string, dest: string): Promise<void> {
    await fs.promises.mkdir(dest, { recursive: true });
    const entries = await fs.promises.readdir(src, { withFileTypes: true });
    for (const entry of entries) {
      const srcPath = path.join(src, entry.name);
      const destPath = path.join(dest, entry.name);
      if (entry.isDirectory()) {
        if (entry.name === '.git' || entry.name === 'node_modules') continue;
        await this.copyRecursive(srcPath, destPath);
      } else if (entry.isFile()) {
        await fs.promises.copyFile(srcPath, destPath);
      }
    }
  }

  // info 拷贝完整性校验：目标目录可拷贝文件集合的 SRI 必须与源目录一致
  private async assertCopyIntegrity(sourceDir: string, destDir: string): Promise<void> {
    const [sourceSri, destSri] = await Promise.all([
      this.computeCopyableSri(sourceDir),
      this.computeCopyableSri(destDir),
    ]);
    if (sourceSri !== destSri) {
      throw new Error(
        `[SkillInstaller] 拷贝完整性校验失败（SRI 不一致）: ${sourceDir} -> ${destDir}`,
      );
    }
  }

  // info 计算可拷贝文件集合的 SRI（过滤口径与 copyRecursive 完全一致：跳过 .git / node_modules）
  private async computeCopyableSri(dir: string): Promise<string> {
    const entries: SkillDirectoryEntry[] = [];
    await this.collectCopyableEntries(dir, dir, entries);
    return computeDirectorySri(entries);
  }

  // info 递归收集可拷贝文件（与 copyRecursive 同过滤，相对路径统一 POSIX 分隔符）
  private async collectCopyableEntries(
    dir: string,
    root: string,
    out: SkillDirectoryEntry[],
  ): Promise<void> {
    const entries = await fs.promises.readdir(dir, { withFileTypes: true });
    for (const entry of entries) {
      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (entry.name === '.git' || entry.name === 'node_modules') continue;
        await this.collectCopyableEntries(fullPath, root, out);
      } else if (entry.isFile()) {
        out.push({
          relPath: path.relative(root, fullPath).replace(/\\/g, '/'),
          content: await fs.promises.readFile(fullPath),
        });
      }
    }
  }

  // info 安全删除
  private async safeRemove(target: string): Promise<void> {
    try {
      await fs.promises.rm(target, { recursive: true, force: true });
    } catch (error) {
      aiLogger.error(`[SkillInstaller] 删除失败: ${target}`, error);
    }
  }

  // info 查找 git 可执行文件
  private findGit(): string | null {
    const envPath = process.env.PATH || '';
    for (const dir of envPath.split(path.delimiter)) {
      const gitPath = path.join(
        dir,
        process.platform === 'win32' ? 'git.exe' : 'git',
      );
      if (fs.existsSync(gitPath)) return gitPath;
    }
    // info Windows 常见位置
    const winPaths = [
      'C:\\Program Files\\Git\\bin\\git.exe',
      'C:\\Program Files (x86)\\Git\\bin\\git.exe',
    ];
    for (const p of winPaths) {
      if (fs.existsSync(p)) return p;
    }
    return null;
  }

  // info 解析仓库默认分支
  private async resolveDefaultBranch(
    git: string,
    repoUrl: string,
  ): Promise<string | null> {
    try {
      const { stdout } = await execFileAsync(
        git,
        ['ls-remote', '--symref', '--', repoUrl, 'HEAD'],
        { timeout: 30_000, encoding: 'utf-8', windowsHide: true },
      );
      const match = stdout.match(/ref: refs\/heads\/([^\s]+)/);
      return match?.[1] ?? null;
    } catch {
      return null;
    }
  }

  // info 恢复中断的安装(启动时调用)
  // info 扫描 .bak 备份目录重命名为原名,清理 .cleanup 标记目录
  async recoverInterruptedInstalls(storageRoot: string): Promise<void> {
    let entries: fs.Dirent[];
    try {
      entries = await fs.promises.readdir(storageRoot, { withFileTypes: true });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return;
      aiLogger.error(
        '[SkillInstaller] 恢复中断安装失败: 无法读取存储目录',
        error,
      );
      return;
    }

    for (const entry of entries) {
      const entryPath = path.join(storageRoot, entry.name);

      // info 处理 .bak 备份目录:重命名为原名
      if (entry.isDirectory() && entry.name.endsWith('.bak')) {
        const originalName = entry.name.slice(0, -4);
        const originalPath = path.join(storageRoot, originalName);

        try {
          if (fs.existsSync(originalPath)) {
            // info 原目录已存在,清理 .bak(已有更新版本)
            await this.safeRemove(entryPath);
            aiLogger.info(
              `[SkillInstaller] 原目录已存在,清理备份: ${entry.name}`,
            );
            continue;
          }

          fs.renameSync(entryPath, originalPath);
          aiLogger.info(`[SkillInstaller] 已恢复备份: ${originalName}`);
        } catch (error) {
          aiLogger.error(`[SkillInstaller] 恢复备份失败: ${entry.name}`, error);
        }
        continue;
      }

      // info 处理 .cleanup 标记目录:直接删除
      if (entry.isDirectory() && entry.name.endsWith('.cleanup')) {
        try {
          await this.safeRemove(entryPath);
          aiLogger.info(`[SkillInstaller] 已清理残留: ${entry.name}`);
        } catch (error) {
          aiLogger.error(`[SkillInstaller] 清理残留失败: ${entry.name}`, error);
        }
      }
    }
  }
}

// info 全局单例
export const skillInstaller = new SkillInstaller();
