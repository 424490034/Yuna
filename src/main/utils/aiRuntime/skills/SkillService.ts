// info Skills 核心业务服务
// info 安装/卸载/更新/启用/禁用/市场源处理

// info unzip 无类型声明，动态导入时使用 any

import * as fs from 'node:fs';
import * as path from 'node:path';
import { skillInstaller, SKILLS_STORAGE_DIR, SKILLS_MIRROR_DIR, sanitizeFolderName } from './SkillInstaller';
import { aiLogger } from '../../logger';
import { SkillStore, SkillAgentStore } from '../../nodeServer/store/ai/skillStore';
import type { InstalledSkill } from '../../nodeServer/store/ai/skillStore';
import { parseSkillMdFile } from './SkillMetadataParser';
import { getOpenClawResolvedDir } from '../../openclaw/utils/paths';
import { AI_RUNTIME_SKILLS_PATH } from '../../../config/folderAssets';

// info 继承自 OpenClaw 的标记文件名
const INHERITED_MARKER_FILENAME = '.yuanx-inherited.json';

// info 市场安装来源类型
type InstallSource = 'clawhub' | 'claude-plugins' | 'skills.sh' | 'zip' | 'directory';

// info ZIP 提取硬限(防 zip-bomb)
const MAX_EXTRACTED_SIZE = 100 * 1024 * 1024; // info 100MB
const MAX_EXTRACTED_FILES = 1000; // info 最多 1000 个文件

// info 外部 CLI 插件桥接清单的固定名称
// info CLI 通过该名称识别 skills 插件桥接目录
const SKILLS_PLUGIN_MANIFEST_NAME = 'openclaw-skills';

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

// info 获取镜像目录绝对路径
function getMirrorPath(folderName: string): string {
  return path.join(SKILLS_MIRROR_DIR, folderName);
}

// info 判断当前平台是否为 Windows
function isWindows(): boolean {
  return process.platform === 'win32';
}

// info 将托管库中的 skill 镜像到 SDK 配置目录
// info Windows 使用目录拷贝(权限/打包限制),其他平台使用符号链接
// info 幂等操作:已存在且指向相同源时跳过,否则先删除再重建
async function linkMirror(folderName: string): Promise<void> {
  const sourceDir = getSkillPath(folderName);
  const rootDir = path.resolve(SKILLS_MIRROR_DIR);
  const targetDir = path.resolve(rootDir, folderName);
  const relativeTarget = path.relative(rootDir, targetDir);

  // info 路径安全校验:禁止逃逸镜像根目录
  if (!relativeTarget || relativeTarget.startsWith('..') || path.isAbsolute(relativeTarget)) {
    aiLogger.warn(`[SkillService] 拒绝镜像逃逸目录: ${folderName}`);
    return;
  }

  // info 源目录必须包含 SKILL.md
  try {
    await fs.promises.access(path.join(sourceDir, 'SKILL.md'), fs.constants.R_OK);
  } catch {
    aiLogger.warn(`[SkillService] 源文件缺失,跳过镜像: ${folderName}`);
    return;
  }

  try {
    await fs.promises.mkdir(rootDir, { recursive: true });

    // info 非 Windows 平台:检查符号链接是否已指向相同源
    if (!isWindows()) {
      const stat = await fs.promises.lstat(targetDir).catch(() => null);
      if (stat?.isSymbolicLink()) {
        const [targetReal, sourceReal] = await Promise.all([
          fs.promises.realpath(targetDir).catch(() => null),
          fs.promises.realpath(sourceDir),
        ]);
        if (targetReal === sourceReal) {
          return;
        }
      }
    }

    // info 清理旧镜像(文件或目录),force 避免不存在时报错
    await fs.promises.rm(targetDir, { recursive: true, force: true });

    if (isWindows()) {
      // info Windows 使用目录拷贝(符号链接需要管理员权限)
      await fs.promises.cp(sourceDir, targetDir, { recursive: true, force: true });
    } else {
      // info 类 Unix 使用符号链接,节省空间且保持单一数据源
      await fs.promises.symlink(sourceDir, targetDir, 'dir');
    }
  } catch (error) {
    aiLogger.warn(`[SkillService] 镜像 skill 失败: ${folderName}`, error);
  }
}

// info 移除 SDK 配置目录中的 skill 镜像
async function unlinkMirror(folderName: string): Promise<void> {
  const targetDir = getMirrorPath(folderName);
  try {
    await fs.promises.rm(targetDir, { recursive: true, force: true });
  } catch (error) {
    aiLogger.warn(`[SkillService] 移除镜像失败: ${folderName}`, error);
  }
}

// info P1-E: 启动时全量对账镜像目录与托管库
// info 1. 生成外部 CLI 插件清单(让 CLI 能自动发现 skills)
// info 2. 托管库中每个 skill 都镜像到 SDK 配置目录(补齐缺失)
// info 3. 清理托管库中已不存在的镜像残留(清理孤儿)
// info 幂等操作,仅启动时调用一次
async function reconcileSkills(): Promise<void> {
  // info 阶段 0:生成外部 CLI 插件清单(失败仅告警,不阻断对账)
  try {
    await SkillService.ensureSkillPluginManifest();
  } catch (err) {
    aiLogger.warn(
      '[SkillService] 生成插件清单失败(不阻断对账)',
      err instanceof Error ? err.message : String(err),
    );
  }

  const all = await SkillStore.getAll();
  const known = new Set(all.map((s) => s.folderName));

  // info 阶段 1:确保所有托管 skill 都已镜像(补齐缺失)
  for (const skill of all) {
    await linkMirror(skill.folderName);
  }

  // info 阶段 2:清理镜像目录中的残留条目(清理孤儿)
  let entries: fs.Dirent[];
  try {
    entries = await fs.promises.readdir(SKILLS_MIRROR_DIR, { withFileTypes: true });
  } catch {
    // info 镜像目录不存在,无需清理
    return;
  }

  for (const entry of entries) {
    if (!entry.isDirectory() && !entry.isSymbolicLink()) continue;
    if (known.has(entry.name)) continue;

    // info 托管库中已不存在的镜像残留,删除
    await unlinkMirror(entry.name);
  }
}

// info 向后兼容别名
const reconcileSkillMirrors = reconcileSkills;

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

  // info 同步内置 Skills 到 SkillStore
  // info inheritEnabled=true: 注册 OpenClaw bundled skills 到数据库
  // info inheritEnabled=false: 清理数据库中的 bundled skills
  // info 不做文件复制和镜像操作，仅操作数据库记录
  async syncBundledSkills(inheritEnabled: boolean): Promise<void> {
    if (inheritEnabled) {
      await this.syncBundledSkillsToDb();
    } else {
      await this.removeBundledSkillsFromDb();
    }
  }

  // info 注册/更新 OpenClaw 内置 skills 到 SkillStore 并复制到独立文件夹
  // info 同时同步用户目录 ~/.openclaw/skills/ 的技能到运行时目录，确保 UI 和运行时一致
  private async syncBundledSkillsToDb(): Promise<void> {
    // info 确保目标目录存在
    fs.mkdirSync(AI_RUNTIME_SKILLS_PATH, { recursive: true });

    // info 阶段1: 同步 OpenClaw 内置 skills（bundled dir）
    const bundledDir = path.join(getOpenClawResolvedDir(), 'skills');
    if (fs.existsSync(bundledDir)) {
      await this.syncSkillsFromDir(bundledDir, 'openclaw-inherited');
    } else {
      aiLogger.info(`[SkillService] 内置 skills 目录不存在，跳过内置源: ${bundledDir}`);
    }

    // info 阶段2: 同步用户目录 skills（~/.openclaw/skills/）
    // info 用户目录的技能不写入继承标记，不注册到 SkillStore，仅复制到运行时目录
    if (fs.existsSync(SKILLS_STORAGE_DIR)) {
      await this.syncUserSkillsToRuntimeDir();
    } else {
      aiLogger.info(`[SkillService] 用户 skills 目录不存在，跳过用户源: ${SKILLS_STORAGE_DIR}`);
    }
  }

  // info 从指定源目录同步 skills 到 AI_RUNTIME_SKILLS_PATH 并注册到 SkillStore
  // info source: 来源标记（如 'openclaw-inherited'）
  private async syncSkillsFromDir(
    sourceRoot: string,
    source: string,
  ): Promise<number> {
    const entries = fs.readdirSync(sourceRoot, { withFileTypes: true });
    let syncedCount = 0;

    for (const entry of entries) {
      if (!entry.isDirectory()) continue;

      const folderName = entry.name;
      const sourceDir = path.join(sourceRoot, folderName);
      const skillMdPath = path.join(sourceDir, 'SKILL.md');
      if (!fs.existsSync(skillMdPath)) continue;

      const metadata = parseSkillMdFile(skillMdPath);
      if (!metadata) continue;

      const contentHash = await this.installer.computeContentHash(sourceDir);
      const targetDir = path.join(AI_RUNTIME_SKILLS_PATH, folderName);

      // info 复制技能目录到独立文件夹
      try {
        this.copySkillDir(sourceDir, targetDir);
        // info 写入继承标记文件
        const marker = {
          slug: folderName,
          source,
          copiedAt: Date.now(),
          contentHash,
        };
        fs.writeFileSync(
          path.join(targetDir, INHERITED_MARKER_FILENAME),
          JSON.stringify(marker, null, 2),
          'utf-8',
        );
      } catch (e) {
        aiLogger.error(
          `[SkillService] 复制技能失败: ${folderName}`,
          (e as Error).message,
        );
        continue;
      }

      // info 检查是否已注册到 SkillStore
      const existing = await SkillStore.getByFolderName(folderName);
      if (existing) {
        // info 已存在且 contentHash 一致 → 跳过
        if (existing.contentHash === contentHash) continue;
        // info contentHash 变化 → 更新元数据
        await SkillStore.update(existing.id, {
          name: metadata.name,
          description: metadata.description,
          contentHash,
          author: metadata.author,
          tags: metadata.tags,
        });
        aiLogger.info(
          `[SkillService] 已更新技能元数据: ${metadata.name} (${folderName})`,
        );
      } else {
        // info 不存在 → 插入新记录
        const skill: InstalledSkill = {
          id: folderName,
          name: metadata.name,
          description: metadata.description,
          folderName,
          source,
          sourceUrl: null,
          namespace: null,
          author: metadata.author || null,
          tags: metadata.tags,
          contentHash,
          isEnabled: true,
          createdAt: Date.now(),
          updatedAt: Date.now(),
        };
        await SkillStore.insert(skill);
        aiLogger.info(
          `[SkillService] 已注册技能: ${metadata.name} (${folderName})`,
        );
      }
      syncedCount++;
    }

    if (syncedCount > 0) {
      aiLogger.info(
        `[SkillService] 技能同步完成: 源=${sourceRoot} 共 ${syncedCount} 个`,
      );
    }

    return syncedCount;
  }

  // info 同步用户目录 skills 到运行时目录（不注册到 SkillStore，不写入继承标记）
  private async syncUserSkillsToRuntimeDir(): Promise<void> {
    let syncedCount = 0;

    try {
      const entries = fs.readdirSync(SKILLS_STORAGE_DIR, { withFileTypes: true });

      for (const entry of entries) {
        if (!entry.isDirectory()) continue;

        const folderName = entry.name;
        const sourceDir = path.join(SKILLS_STORAGE_DIR, folderName);
        const skillMdPath = path.join(sourceDir, 'SKILL.md');
        if (!fs.existsSync(skillMdPath)) continue;

        const targetDir = path.join(AI_RUNTIME_SKILLS_PATH, folderName);

        // info 用户目录技能直接复制到运行时目录，不写入标记文件
        try {
          this.copySkillDir(sourceDir, targetDir);
          syncedCount++;
        } catch (e) {
          aiLogger.error(
            `[SkillService] 复制用户技能失败: ${folderName}`,
            (e as Error).message,
          );
          continue;
        }
      }
    } catch (e) {
      aiLogger.error(
        '[SkillService] 读取用户技能目录失败',
        (e as Error).message,
      );
    }

    if (syncedCount > 0) {
      aiLogger.info(
        `[SkillService] 用户技能同步完成: 共 ${syncedCount} 个`,
      );
    }
  }

  // info 复制技能目录（忽略标记文件）
  private copySkillDir(src: string, dest: string): void {
    // info 先删除目标目录（如果存在）
    if (fs.existsSync(dest)) {
      fs.rmSync(dest, { recursive: true, force: true });
    }
    fs.mkdirSync(dest, { recursive: true });

    // info 复制源目录下的所有文件（排除标记文件）
    const entries = fs.readdirSync(src, { withFileTypes: true });
    for (const entry of entries) {
      if (entry.name === INHERITED_MARKER_FILENAME) continue;
      const srcPath = path.join(src, entry.name);
      const destPath = path.join(dest, entry.name);
      if (entry.isDirectory()) {
        fs.cpSync(srcPath, destPath, { recursive: true });
      } else {
        fs.copyFileSync(srcPath, destPath);
      }
    }
  }

  // info 清理 SkillStore 中所有 openclaw-inherited 来源的技能并删除文件
  private async removeBundledSkillsFromDb(): Promise<void> {
    const all = await SkillStore.getAll();
    const inherited = all.filter((s) => s.source === 'openclaw-inherited');
    for (const skill of inherited) {
      // info 删除复制的文件（如果标记文件存在）
      const targetDir = path.join(AI_RUNTIME_SKILLS_PATH, skill.folderName);
      const markerPath = path.join(targetDir, INHERITED_MARKER_FILENAME);
      if (fs.existsSync(markerPath)) {
        fs.rmSync(targetDir, { recursive: true, force: true });
        aiLogger.info(
          `[SkillService] 已删除继承技能文件: ${skill.folderName}`,
        );
      } else {
        // info 标记文件不存在，忽略（用户可能手动清理过）
        aiLogger.warn(
          `[SkillService] 继承标记文件不存在，跳过清理: ${skill.folderName}`,
        );
      }

      // info 删除 SkillStore 记录
      await SkillStore.deleteBySkillId(skill.id);
      aiLogger.info(
        `[SkillService] 已移除内置技能: ${skill.name} (${skill.id})`,
      );
    }
    if (inherited.length > 0) {
      aiLogger.info(
        `[SkillService] 内置技能清理完成: 共移除 ${inherited.length} 个`,
      );
    }
  }

  // info 获取技能目录绝对路径
  getSkillDirectory(folderName: string): string {
    return getSkillPath(folderName);
  }

  // info P1-E: 获取外部 CLI 插件桥接目录绝对路径
  // info 返回镜像根的父目录,插件清单(.claude-plugin/plugin.json)放在该目录下
  // info 外部 CLI 通过该清单发现镜像目录中的 skills
  getSkillPluginDirectory(): string {
    // info 插件目录 = 镜像根的父目录(与 skills 目录同级)
    const pluginDir = path.dirname(SKILLS_MIRROR_DIR);
    if (!fs.existsSync(pluginDir)) {
      fs.mkdirSync(pluginDir, { recursive: true });
    }

    return pluginDir;
  }

  // info P1-E: 为外部 CLI provider 创建全局插件清单
  // info 在插件目录下生成 .claude-plugin/plugin.json,声明 skills 插件
  // info 幂等:重复调用覆盖写入,保证清单与当前配置一致
  // info skipMcpDiscovery 为 true 时,在清单中声明跳过 MCP 发现
  async ensureSkillPluginManifest(skipMcpDiscovery = false): Promise<void> {
    // info 构造插件清单对象
    const manifest: Record<string, unknown> = {
      name: SKILLS_PLUGIN_MANIFEST_NAME,
    };

    // info skipMcpDiscovery 标志:跳过 MCP 发现(外部 CLI provider 场景)
    if (skipMcpDiscovery) {
      manifest.skipMcpDiscovery = true;
    }

    // info 写入插件目录下的 .claude-plugin/plugin.json
    const pluginDir = this.getSkillPluginDirectory();
    const manifestDir = path.join(pluginDir, '.claude-plugin');
    const manifestPath = path.join(manifestDir, 'plugin.json');

    try {
      await fs.promises.mkdir(manifestDir, { recursive: true });
      await fs.promises.writeFile(
        manifestPath,
        `${JSON.stringify(manifest, null, 2)}\n`,
        'utf-8',
      );
      aiLogger.info(`[SkillService] 已生成插件清单: ${manifestPath}`);
    } catch (err) {
      aiLogger.warn(
        '[SkillService] 生成插件清单失败',
        err instanceof Error ? err.message : String(err),
      );
      throw err;
    }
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
    // info 安装成功后同步镜像到 SDK 配置目录
    await linkMirror(folderName);
    // info P1-E: 全局插件清单在 reconcileSkills 时维护,安装时不单独生成
    aiLogger.info(`[SkillService] 已安装技能: ${metadata.name} (${skillId})`);
    return skill;
  }

  // info 卸载技能
  async uninstall(skillId: string): Promise<void> {
    const skill = await SkillStore.getBySkillId(skillId);
    if (!skill) throw new Error(`Skill not found: ${skillId}`);

    const skillPath = getSkillPath(skill.folderName);
    await this.installer.uninstall(skillPath);
    // info 卸载后同步移除 SDK 配置目录中的镜像
    await unlinkMirror(skill.folderName);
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

// info 导出镜像维护函数,供启动时调用和单元测试
export { linkMirror, unlinkMirror, reconcileSkills, reconcileSkillMirrors };
