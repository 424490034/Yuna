// info Skills 核心业务服务
// info 安装/卸载/更新/启用/禁用/市场源处理

// info unzip 无类型声明，动态导入时使用 any

import * as fs from 'node:fs';
import * as path from 'node:path';
import * as crypto from 'node:crypto';
import { app } from 'electron';
import { skillInstaller, SKILLS_STORAGE_DIR, SKILLS_MIRROR_DIR, sanitizeFolderName } from './SkillInstaller';
import { aiLogger } from '../../logger';
import { SkillStore, SkillAgentStore } from '../../nodeServer/store/ai/skillStore';
import type { InstalledSkill } from '../../nodeServer/store/ai/skillStore';
import { parseSkillMdFile } from './SkillMetadataParser';
import { getOpenClawResolvedDir } from '../../openclaw/utils/paths';
import { ClawHubService } from '../../openclaw/gateway/clawhub';
import { isSafeClawhubSlug } from '../../openclaw/gateway/clawhubScriptGate';
import { AI_RUNTIME_SKILLS_PATH } from '../../../config/folderAssets';
import { getSubagentRegistry } from '../agents/subagents/SubagentRegistry';
import { Mutex } from 'async-mutex';
import {
  checkPackageIntegrity,
  scanDirectoryArtifacts,
  scanZipArtifacts,
} from '../ide/skills/skillScriptGate';
import {
  findDirCaseEquivalent,
  formatPluginDirCaseConflict,
  isCaseInsensitivePlatform,
  PLUGIN_DIR_CASE_CONFLICT_SUGGESTION_KEY,
} from '../ide/plugins/pluginDirCaseConflictCore';
import { planSkillDirCaseScan, summarizeSkillDirCaseConflicts } from './skillDirCaseScan';

// info 继承自 OpenClaw 的标记文件名
const INHERITED_MARKER_FILENAME = '.yuanx-inherited.json';

// info 内置技能版本标记文件
const BUILTIN_VERSION_FILE = '.version';

// info 市场安装来源类型
type InstallSource = 'clawhub' | 'claude-plugins' | 'skills.sh' | 'zip' | 'directory';

// info 系统技能发现类型
export interface SystemSkillPlacement {
  sourceId: string;
  sourceName: string;
  directoryPath: string;
}

export interface SystemSkillCandidate {
  id: string;
  name: string;
  description: string;
  filename: string;
  directoryPath: string;
  placements: SystemSkillPlacement[];
  status: 'available' | 'registered' | 'conflict';
  registeredSkillId?: string;
  author?: string;
  tags?: string[];
}

// info 系统技能导入选项
export interface SystemSkillImportOptions {
  directoryPath: string;
  // info 用户已显式批准导入包内脚本/命令/安装钩子
  approveScripts?: boolean;
}

// info 已知 CLI 工具的系统技能源定义
// info 扫描 14 个外部 CLI 工具的技能目录
interface SystemSkillSource {
  id: string;
  name: string;
  directoryPath: string;
}

// info 构建系统技能源列表
function buildSystemSkillSources(homeDir: string): SystemSkillSource[] {
  const sources: SystemSkillSource[] = [
    { id: 'claude-code', name: 'Claude Code', directoryPath: path.join(homeDir, '.claude', 'skills') },
    { id: 'cursor', name: 'Cursor', directoryPath: path.join(homeDir, '.cursor', 'skills') },
    // info antigravity 使用 --gemini_dir 隔离数据目录，技能目录为 <隔离目录>/skills（采用 CLI 实际布局）
    {
      id: 'antigravity-cli',
      name: 'Antigravity CLI',
      directoryPath: path.join(app.getPath('userData'), 'CodeCli', 'Antigravity', 'skills'),
    },
    { id: 'codex', name: 'OpenAI Codex', directoryPath: path.join(homeDir, '.codex', 'skills') },
    { id: 'copilot', name: 'GitHub Copilot', directoryPath: path.join(homeDir, '.github', 'copilot', 'skills') },
    { id: 'windsurf', name: 'Windsurf', directoryPath: path.join(homeDir, '.windsurf', 'skills') },
    { id: 'aider', name: 'Aider', directoryPath: path.join(homeDir, '.aider', 'skills') },
    { id: 'opencode', name: 'OpenCode', directoryPath: path.join(homeDir, '.opencode', 'skills') },
    { id: 'opencode-agent', name: 'OpenCode Agent', directoryPath: path.join(homeDir, '.opencode-agent', 'skills') },
    { id: 'kilocode', name: 'Kilo Code', directoryPath: path.join(homeDir, '.kilocode', 'skills') },
    { id: 'augment', name: 'Augment Code', directoryPath: path.join(homeDir, '.augment', 'skills') },
    { id: 'qoder', name: 'Qoder', directoryPath: path.join(homeDir, '.qoder', 'skills') },
    { id: 'minimax-code', name: 'MiniMax Code', directoryPath: path.join(homeDir, '.minimax', 'skills') },
    { id: 'roo', name: 'Roo Code', directoryPath: path.join(homeDir, '.roo', 'skills') },
    { id: 'codebuddy', name: 'CodeBuddy', directoryPath: path.join(homeDir, '.codebuddy', 'skills') },
  ];

  return sources;
}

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
  // info 用户已显式批准安装包内脚本/命令/安装钩子
  approveScripts?: boolean;
  // info zip 源预期完整性 SRI（提供即校验）
  expectedIntegrity?: string;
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
// info 幂等操作:已存在且指向相同口径时跳过,否则先删除再重建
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
    // info 描述符不可用时移除已有镜像,防止 SDK 加载无效条目
    await unlinkMirror(folderName);
    aiLogger.warn(`[SkillService] 源文件缺失,已移除镜像: ${folderName}`);
    return;
  }

  try {
    await fs.promises.mkdir(rootDir, { recursive: true });

    // info 非 Windows 平台:检查符号链接是否已指向相同口径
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
// info 委托给 SkillService 类方法,该方法执行三阶段对账:
// info 1. library → DB: 采纳新技能,刷新变更,清理已消失的非内置技能
// info 2. DB → mirror: 确保所有 DB 技能已镜像
// info 3. orphan cleanup: 清理镜像目录中的孤儿条目
// info 幂等操作,仅启动时调用一次。模块级函数向后兼容
async function reconcileSkills(): Promise<void> {
  return SkillService.reconcileSkills();
}

// info 向后兼容别名
const reconcileSkillMirrors = reconcileSkills;

class SkillServiceClass {
  private installer = skillInstaller;
  // info 序列化所有库变更(安装/卸载/内置同步/对账),防止并发读写快照不一致
  private mutationLock = new Mutex();
  // info 去重并发对账触发,合并到单次运行
  private reconcileInFlight: Promise<void> | null = null;
  // info 延迟创建的 ClawHub 服务实例(带 inspect/脚本/完整性门禁)
  private clawHubService: ClawHubService | null = null;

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
    // info 应用版本号，用于内置技能版本标记
    const appVersion = app.getVersion();

    for (const entry of entries) {
      if (!entry.isDirectory()) continue;

      const folderName = entry.name;
      const sourceDir = path.join(sourceRoot, folderName);
      const skillMdPath = path.join(sourceDir, 'SKILL.md');
      if (!fs.existsSync(skillMdPath)) continue;

      const metadata = parseSkillMdFile(skillMdPath);
      if (!metadata) continue;

      // info 使用全目录哈希（排除版本标记文件），
      const contentHash = await this.installer.computeDirectoryHash(sourceDir, {
        ignoredRelativePaths: [BUILTIN_VERSION_FILE],
      });
      const targetDir = path.join(AI_RUNTIME_SKILLS_PATH, folderName);

      // info 检查是否需要更新：版本号 + 目录哈希双重校验
      let filesUpdated = true;
      try {
        const installedVersion = fs.readFileSync(
          path.join(targetDir, BUILTIN_VERSION_FILE),
          'utf-8',
        ).trim();
        const installedHash = await this.installer.computeDirectoryHash(targetDir, {
          ignoredRelativePaths: [BUILTIN_VERSION_FILE],
        });
        filesUpdated = installedVersion !== appVersion || installedHash !== contentHash;
      } catch {
        filesUpdated = true;
      }

      // info 仅在文件有变更时复制
      if (filesUpdated) {
        try {
          this.copySkillDir(sourceDir, targetDir);
          // info 写入版本标记文件
          fs.writeFileSync(
            path.join(targetDir, BUILTIN_VERSION_FILE),
            appVersion,
            'utf-8',
          );
          // info 写入继承标记文件
          const marker = {
            slug: folderName,
            source,
            copiedAt: Date.now(),
            contentHash,
            appVersion,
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
      }

      // info 检查是否已注册到 SkillStore
      const existing = await SkillStore.getByFolderName(folderName);
      if (existing) {
        // info 已存在且 contentHash 一致 → 跳过
        if (existing.contentHash === contentHash && !filesUpdated) continue;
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
        // info 内置技能安装后自动为所有 Agent 启用
        // info 安装流程中调用 enableForAllAgents
        await this.enableForAllAgents(skill.id);
      }

      // info 同步镜像链接
      // info 仅当源目录为用户技能库时才创建镜像;内置 inherited 技能存放在
      // info AI_RUNTIME_SKILLS_PATH,不在用户技能库,若在此调用 linkMirror 会因
      // info 在用户库找不到 SKILL.md 而误报"源文件缺失"并误删镜像,故内置技能跳过镜像创建
      if (path.resolve(sourceRoot) === path.resolve(SKILLS_STORAGE_DIR)) {
        await linkMirror(folderName);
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

  /**
   * 技能包脚本门禁：不安全路径直接拒绝；含脚本/命令/安装钩子且未显式批准时拒绝。
   */
  private async assertSkillPackageSafe(skillDir: string, approveScripts: boolean): Promise<void> {
    const scan = await scanDirectoryArtifacts(skillDir);
    if (!scan.ok) {
      throw new Error(
        `技能包含不安全路径，已拒绝安装：${scan.unsafePaths.join(', ') || scan.error || 'unknown'}`,
      );
    }
    if (scan.findings.length > 0 && !approveScripts) {
      const list = scan.findings.slice(0, 5).map((item) => item.path).join(', ');
      throw new Error(`技能包含脚本、命令或安装钩子，需用户显式批准后再安装：${list}`);
    }
  }

  // info 安装技能
  async install(options: SkillInstallOptions): Promise<InstalledSkill> {
    const { source, identifier } = options;
    const approveScripts = options.approveScripts === true;

    switch (source) {
      case 'clawhub':
        return this.installFromClawhub(identifier, approveScripts);
      case 'claude-plugins':
        return this.installFromClaudePlugins(identifier, approveScripts);
      case 'skills.sh':
        return this.installFromSkillsSh(identifier, approveScripts);
      case 'zip':
        return this.installFromZip({
          zipPath: identifier,
          folderName: options.folderName,
          approveScripts,
          expectedIntegrity: options.expectedIntegrity,
        });
      case 'directory':
        return this.installFromDirectory({
          dirPath: identifier,
          folderName: options.folderName,
          approveScripts,
        });
      default:
        throw new Error(`Unknown install source: ${source}`);
    }
  }

  // info 获取带 inspect/脚本/完整性门禁的 ClawHub 服务实例
  private getClawHubService(): ClawHubService {
    if (!this.clawHubService) {
      this.clawHubService = new ClawHubService();
    }

    return this.clawHubService;
  }

  // info 安装前检测大小写等价目录：不敏感平台拒绝并给出明确诊断，禁止随机覆盖既有安装
  private async assertNoSkillCaseConflict(targetName: string): Promise<void> {
    // info 大小写敏感平台不同大小写是不同目录，不构成冲突
    if (!isCaseInsensitivePlatform()) return;
    let existingNames: string[];
    try {
      existingNames = (await fs.promises.readdir(SKILLS_STORAGE_DIR, { withFileTypes: true }))
        .filter((entry) => entry.isDirectory())
        .map((entry) => entry.name);
    } catch {
      // info 存储根尚不存在时无从冲突
      return;
    }
    const matched = findDirCaseEquivalent(existingNames, targetName, { caseSensitive: false });
    if (matched) {
      throw new Error(
        formatPluginDirCaseConflict({
          key: targetName.toLowerCase(),
          names: [matched, targetName],
          suggestionKey: PLUGIN_DIR_CASE_CONFLICT_SUGGESTION_KEY,
        }),
      );
    }
  }

  // info 从 ClawHub 安装：统一走 ClawHubService 的 inspect/脚本/完整性门禁
  private async installFromClawhub(slug: string, approveScripts: boolean): Promise<InstalledSkill> {
    // info 规范化并校验 slug，非法标识直接拒绝且不触发安装服务
    const normalizedSlug = slug?.trim() ?? '';
    if (!isSafeClawhubSlug(normalizedSlug)) {
      throw new Error(`非法技能标识，已拒绝安装：${slug ?? ''}`);
    }

    // info 已安装判断与 ClawHubService 落盘目录保持一致
    const destPath = getSkillPath(normalizedSlug);
    // info 先拦截大小写等价目录，避免在 Windows 上覆盖既有安装
    await this.assertNoSkillCaseConflict(normalizedSlug);
    if (fs.existsSync(destPath)) {
      throw new Error(`Skill already installed: ${normalizedSlug}`);
    }

    // info 交由带门禁的服务安装，门禁或安装错误原样向上抛出
    await this.getClawHubService().install({ slug: normalizedSlug, approveScripts });

    // info 安装落盘后按原有语义注册到技能库
    return this.registerSkillFromDir(destPath, 'clawhub', normalizedSlug);
  }

  // info 从 claude-plugins.dev 安装
  // info identifier 格式: owner/repo[/path](path 为仓库内 skill 子目录,可选)
  private async installFromClaudePlugins(identifier: string, approveScripts: boolean): Promise<InstalledSkill> {
    const parts = identifier.split('/').filter(Boolean);
    if (parts.length < 2) {
      throw new Error('claude-plugins 标识格式应为 owner/repo[/path]');
    }
    const owner = parts[0];
    const repo = parts[1];
    const subPath = parts.slice(2).join('/');

    const folderName = sanitizeFolderName(subPath ? `${repo}-${path.basename(subPath)}` : repo);
    const destPath = getSkillPath(folderName);
    // info 先拦截大小写等价目录，避免在 Windows 上覆盖既有安装
    await this.assertNoSkillCaseConflict(folderName);
    if (fs.existsSync(destPath)) {
      throw new Error(`Skill already installed: ${folderName}`);
    }

    const repoUrl = `https://github.com/${owner}/${repo}.git`;
    await this.installer.gitClone(repoUrl, destPath);

    // info 若指定子路径,定位到子目录(克隆下来的目录内可能含多 skill)
    const skillDir = subPath ? path.join(destPath, subPath) : destPath;
    try {
      await this.assertSkillPackageSafe(skillDir, approveScripts);
    } catch (error) {
      await fs.promises.rm(destPath, { recursive: true, force: true }).catch(() => undefined);
      throw error;
    }
    return this.registerSkillFromDir(skillDir, 'claude-plugins', `${owner}/${repo}`, folderName);
  }

  // info 从 skills.sh 安装
  // info identifier 格式: owner/repo[/skill](skill 为仓库内 skill 名,可选)
  private async installFromSkillsSh(identifier: string, approveScripts: boolean): Promise<InstalledSkill> {
    const parts = identifier.split('/').filter(Boolean);
    if (parts.length < 2) {
      throw new Error('skills.sh 标识格式应为 owner/repo[/skill]');
    }
    const owner = parts[0];
    const repo = parts[1];
    const skillName = parts[2];

    const folderName = sanitizeFolderName(skillName || repo);
    const destPath = getSkillPath(folderName);
    // info 先拦截大小写等价目录，避免在 Windows 上覆盖既有安装
    await this.assertNoSkillCaseConflict(folderName);
    if (fs.existsSync(destPath)) {
      throw new Error(`Skill already installed: ${folderName}`);
    }

    const repoUrl = `https://github.com/${owner}/${repo}.git`;
    await this.installer.gitClone(repoUrl, destPath);

    // info skills.sh 仓库结构:仓库根或 skills/<name>/ 下含 SKILL.md
    const skillDir = skillName ? path.join(destPath, 'skills', skillName) : destPath;
    try {
      await this.assertSkillPackageSafe(skillDir, approveScripts);
    } catch (error) {
      await fs.promises.rm(destPath, { recursive: true, force: true }).catch(() => undefined);
      throw error;
    }
    return this.registerSkillFromDir(skillDir, 'skills.sh', `${owner}/${repo}`, folderName);
  }

  // info 从 ZIP 安装
  private async installFromZip(params: {
    zipPath: string;
    folderName?: string;
    approveScripts: boolean;
    expectedIntegrity?: string;
  }): Promise<InstalledSkill> {
    const { zipPath, folderName, approveScripts, expectedIntegrity } = params;
    if (!zipPath.endsWith('.zip')) throw new Error('Not a zip file');

    // info 解包前先做完整性/路径穿越校验，失败时不触碰托管目录
    const archive = await fs.promises.readFile(zipPath);
    const integrity = checkPackageIntegrity(archive, expectedIntegrity);
    if (integrity.status === 'mismatch' || integrity.status === 'invalid') {
      throw new Error(`技能包完整性校验失败：${integrity.status}`);
    }
    const archiveScan = await scanZipArtifacts(archive);
    if (!archiveScan.ok) {
      throw new Error(
        `技能包包含非法路径，已拒绝解包：${archiveScan.unsafePaths.join(', ') || archiveScan.error || 'unknown'}`,
      );
    }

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

      // info 单技能再扫一次真实目录，未显式批准时拒绝含脚本/命令/安装钩子的技能
      await this.assertSkillPackageSafe(skillDir, approveScripts);

      const targetName = folderName || sanitizeFolderName(path.basename(skillDir));
      const destPath = getSkillPath(targetName);
      // info 先拦截大小写等价目录，避免在 Windows 上覆盖既有安装
      await this.assertNoSkillCaseConflict(targetName);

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
  private async installFromDirectory(params: {
    dirPath: string;
    folderName?: string;
    approveScripts: boolean;
  }): Promise<InstalledSkill> {
    const { dirPath, folderName, approveScripts } = params;
    if (!fs.existsSync(dirPath)) throw new Error(`Directory not found: ${dirPath}`);

    const skillDir = findSkillDir(dirPath);
    if (!skillDir) throw new Error('No SKILL.md found in directory');

    // info 未显式批准时拒绝含脚本/命令/安装钩子的技能，禁止静默安装可执行内容
    await this.assertSkillPackageSafe(skillDir, approveScripts);

    const targetName = folderName || sanitizeFolderName(path.basename(skillDir));
    const destPath = getSkillPath(targetName);
    // info 先拦截大小写等价目录，避免在 Windows 上覆盖既有安装
    await this.assertNoSkillCaseConflict(targetName);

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
    storageFolderName?: string,
  ): Promise<InstalledSkill> {
    const skillMdPath = this.installer.findSkillMd(dirPath);
    if (!skillMdPath) throw new Error('SKILL.md not found');

    const metadata = parseSkillMdFile(skillMdPath);
    if (!metadata) throw new Error('Failed to parse SKILL.md');

    const contentHash = await this.installer.computeContentHash(dirPath);
    // info 远端多级路径安装：SKILL.md 在克隆仓库的子目录内，托管库/镜像目录名必须是
    // info 顶层克隆目录，不能取子目录 basename（否则 linkMirror 找不到源目录）
    const folderName = storageFolderName ?? path.basename(dirPath);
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

  // info 为所有现有 Agent 启用技能
  // info 新内置技能安装时调用,确保所有 Agent 默认可用
  async enableForAllAgents(skillId: string): Promise<void> {
    const agents = getSubagentRegistry().listAll();
    const agentIds = agents.map((a: { id: string }) => a.id);

    // info 逐个为每个 Agent 启用,单个失败不影响其他
    for (const agentId of agentIds) {
      try {
        await SkillAgentStore.upsert(agentId, skillId, true);
      } catch (err) {
        aiLogger.warn('[SkillService] 为 Agent 启用技能失败:', {
          agentId,
          skillId,
          error: err instanceof Error ? err.message : String(err),
        });
      }
    }

    aiLogger.info('[SkillService] 已为所有 Agent 启用技能:', {
      skillId,
      agentCount: agentIds.length,
    });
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

  // info 发现系统技能(扫描 14 个外部 CLI 工具的技能目录)
  // info 使用 canonicalPath 去重,标记 registered/conflict/available 状态
  async discoverSystem(): Promise<SystemSkillCandidate[]> {
    const homeDir = process.env.HOME || process.env.USERPROFILE || '~';
    const sources = buildSystemSkillSources(homeDir);
    const installed = await SkillStore.getAll();
    const installedByPath = new Map<string, InstalledSkill>();
    for (const skill of installed) {
      if (skill.source !== 'system' || !skill.sourceUrl?.startsWith('file:')) continue;
      try {
        const { fileURLToPath } = await import('node:url');
        let filePath: string;
        try {
          filePath = fileURLToPath(skill.sourceUrl);
        } catch {
          // info 降级处理非标准 file URL 格式
          filePath = skill.sourceUrl.replace(/^file:\/{1,3}/, '');
        }
        installedByPath.set(path.resolve(filePath), skill);
      } catch {
        // info 无效 sourceUrl 跳过
      }
    }
    const installedByFolder = new Map(
      installed.map((skill) => [skill.folderName.toLowerCase(), skill]),
    );
    const mirrorRoot = path.resolve(SKILLS_MIRROR_DIR);
    const candidates = new Map<string, SystemSkillCandidate>();
    const crypto = await import('node:crypto');

    for (const source of sources) {
      if (path.resolve(source.directoryPath) === mirrorRoot) continue;

      let entries: fs.Dirent[];
      try {
        entries = await fs.promises.readdir(source.directoryPath, { withFileTypes: true });
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
          aiLogger.warn('[SkillService] 枚举系统技能源失败', {
            sourceId: source.id,
            directoryPath: source.directoryPath,
            error: error instanceof Error ? error.message : String(error),
          });
        }
        continue;
      }

      for (const entry of entries) {
        if (!entry.isDirectory() && !entry.isSymbolicLink()) continue;

        const entryPath = path.join(source.directoryPath, entry.name);
        try {
          const stats = await fs.promises.stat(entryPath);
          if (!stats.isDirectory()) continue;
          const canonicalPath = await fs.promises.realpath(entryPath);
          if (canonicalPath === mirrorRoot || canonicalPath.startsWith(mirrorRoot + path.sep)) continue;

          const placement: SystemSkillPlacement = {
            sourceId: source.id,
            sourceName: source.name,
            directoryPath: entryPath,
          };

          const existing = candidates.get(canonicalPath);
          if (existing) {
            existing.placements.push(placement);
            continue;
          }

          // info 解析 SKILL.md 元数据
          const skillMdPath = this.installer.findSkillMd(canonicalPath);
          const metadata = skillMdPath ? parseSkillMdFile(skillMdPath) : null;
          const folderName = sanitizeFolderName(entry.name);
          const registered = installedByPath.get(canonicalPath);
          const folderConflict = installedByFolder.get(folderName.toLowerCase());
          const status = registered ? 'registered' as const
            : (folderConflict && folderConflict.sourceUrl !== `file://${canonicalPath}`) ? 'conflict' as const
            : 'available' as const;

          candidates.set(canonicalPath, {
            id: crypto.createHash('sha256').update(canonicalPath).digest('hex'),
            name: metadata?.name ?? entry.name,
            description: metadata?.description ?? '',
            filename: folderName,
            directoryPath: canonicalPath,
            placements: [placement],
            status,
            registeredSkillId: registered?.id,
            author: metadata?.author,
            tags: metadata?.tags,
          });
        } catch (error) {
          aiLogger.warn('[SkillService] 检测系统技能失败;跳过', {
            sourceId: source.id,
            entryPath,
            error: error instanceof Error ? error.message : String(error),
          });
        }
      }
    }

    return Array.from(candidates.values()).sort((a, b) => a.name.localeCompare(b.name));
  }

  // info 导入系统技能到托管库
  // info 验证候选状态后安装到 SkillStore
  async importSystem(options: SystemSkillImportOptions): Promise<InstalledSkill> {
    let canonicalPath: string;
    try {
      canonicalPath = await fs.promises.realpath(options.directoryPath);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        throw new Error(`Directory is not a discovered system skill: ${options.directoryPath}`);
      }
      throw error;
    }

    const candidates = await this.discoverSystem();
    const candidate = candidates.find(
      (item) => item.directoryPath === canonicalPath || item.placements.some(
        (p) => {
          try {
            return fs.realpathSync(p.directoryPath) === canonicalPath;
          } catch {
            return false;
          }
        },
      ),
    );
    if (!candidate) {
      throw new Error(`Directory is not a discovered system skill: ${options.directoryPath}`);
    }
    if (candidate.registeredSkillId) {
      throw new Error(`System skill is already imported: ${candidate.filename}`);
    }
    if (candidate.status === 'conflict') {
      throw new Error(`A different skill already uses the folder name: ${candidate.filename}`);
    }

    // info 系统/插件技能来源同样做脚本门禁：含脚本/命令/安装钩子需显式批准
    await this.assertSkillPackageSafe(canonicalPath, options.approveScripts === true);

    const sourceUrl = `file://${canonicalPath}`;

    return this.registerSkillFromDir(canonicalPath, 'system', sourceUrl);
  }

  // info 列出工作区本地技能
  // info 扫描 .claude/skills/ 目录,过滤被管理的符号链接
  async listLocal(workdir: string): Promise<Array<{ name: string; description?: string; filename: string }>> {
    const results: Array<{ name: string; description?: string; filename: string }> = [];
    const dirs = await this.listLocalSkillDirectories(workdir);

    for (const dir of dirs) {
      try {
        const skillMdPath = this.installer.findSkillMd(dir.path);
        if (!skillMdPath) continue;
        const metadata = parseSkillMdFile(skillMdPath);
        results.push({
          name: metadata?.name ?? dir.name,
          description: metadata?.description,
          filename: dir.name,
        });
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') continue;
        aiLogger.warn('[SkillService] 解析本地技能失败;跳过', {
          dir: dir.path,
          error: error instanceof Error ? error.message : String(error),
        });
      }
    }

    return results;
  }

  // info 列出工作区本地技能文件夹名(用于 SDK 技能白名单)
  async listLocalFolderNames(workdir: string): Promise<string[]> {
    const names: string[] = [];
    const dirs = await this.listLocalSkillDirectories(workdir);
    for (const dir of dirs) {
      if (this.installer.findSkillMd(dir.path)) {
        names.push(dir.name);
      }
    }
    return names;
  }

  // info 枚举工作区本地技能目录
  private async listLocalSkillDirectories(
    workdir: string,
  ): Promise<Array<{ name: string; path: string }>> {
    const skillsDir = path.join(workdir, '.claude', 'skills');
    const results: Array<{ name: string; path: string }> = [];

    try {
      const entries = await fs.promises.readdir(skillsDir, { withFileTypes: true });
      for (const entry of entries) {
        if (await this.isLocalSkillDirectoryEntry(skillsDir, entry)) {
          results.push({ name: entry.name, path: path.join(skillsDir, entry.name) });
        }
      }
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return results;
      aiLogger.warn('[SkillService] 枚举技能目录失败', {
        skillsDir,
        error: error instanceof Error ? error.message : String(error),
      });
    }

    return results;
  }

  // info 判断 entry 是否为本地技能目录(排除被管理的符号链接)
  private async isLocalSkillDirectoryEntry(
    skillsDir: string,
    entry: fs.Dirent,
  ): Promise<boolean> {
    if (entry.isDirectory()) return true;
    if (!entry.isSymbolicLink()) return false;

    const entryPath = path.join(skillsDir, entry.name);
    try {
      const stats = await fs.promises.stat(entryPath);
      if (!stats.isDirectory()) return false;
      if (await this.isManagedSkillSymlinkTarget(entryPath)) return false;
      return true;
    } catch (error) {
      aiLogger.warn('[SkillService] 解析本地技能符号链接失败;跳过', {
        skillsDir,
        entry: entry.name,
        error: error instanceof Error ? error.message : String(error),
      });
      return false;
    }
  }

  // info 检查符号链接是否指向被管理的技能存储目录
  private async isManagedSkillSymlinkTarget(entryPath: string): Promise<boolean> {
    try {
      const [entryRealPath, skillsRootRealPath] = await Promise.all([
        fs.promises.realpath(entryPath),
        fs.promises.realpath(SKILLS_STORAGE_DIR),
      ]);
      return entryRealPath === skillsRootRealPath || entryRealPath.startsWith(skillsRootRealPath + path.sep);
    } catch {
      return false;
    }
  }

  // ===========================================================================
  // Skills 对账系统 (三阶段)
  // ===========================================================================

  /**
   * 对账托管技能库(Data/Skills)与 DB 目录和镜像目录。
   * 文件系统是用户 authored skills 的数据源;内置技能由 bundled source 拥有。
   *
   * 1. library → DB: 采纳新出现的库技能,刷新变更的,清理文件已消失的非内置行。
   *    清理仅在库扫描成功后才执行,防止临时读取错误擦除目录。
   * 2. DB → mirror: 修复所有可信目录镜像条目,删除托管孤儿。
   *
   * 幂等操作。在 session build 时不会发生变更,因此并发 session build 只读取这些目录。
   */
  async reconcileSkills(): Promise<void> {
    // info 单飞:对账可从多个 UI 入口点触发,去重合并到单次运行
    if (this.reconcileInFlight) return this.reconcileInFlight;
    // info 在变更锁下运行,防止对账与安装/卸载/内置同步交错
    this.reconcileInFlight = this.mutationLock
      .runExclusive(async () => {
        // info 恢复中断的安装(.bak 备份目录)
        await this.installer.recoverInterruptedInstalls(SKILLS_STORAGE_DIR);
        try {
          await this.ensureSkillPluginManifest();
        } catch (error) {
          aiLogger.warn('[SkillService] 生成插件清单失败(不阻断对账)', error);
        }
        await this.reconcileLibraryToDb();
        await this.reconcileDbToMirror();
        await this.cleanupOrphanMirrors();
      })
      .finally(() => {
        this.reconcileInFlight = null;
      });
    return this.reconcileInFlight;
  }

  /**
   * Phase 1: 对账托管库(Data/Skills)与 agent_global_skill 目录:
   * 采纳磁盘上存在但缺少行的技能,刷新 SKILL.md 变更的非内置行,
   * 清理文件已消失的非内置行。内置技能由 syncBundledSkills 拥有;
   * 直接变更不被采纳,且镜像完整性检查会失败。
   */
  private async reconcileLibraryToDb(): Promise<void> {
    let entries: fs.Dirent[];
    try {
      entries = await fs.promises.readdir(SKILLS_STORAGE_DIR, { withFileTypes: true });
    } catch (error) {
      // info 整个根目录读取失败(或尚未创建)是临时性的——绝不据此删除记录
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
        aiLogger.warn('[SkillService] 扫描技能库失败;跳过 DB 对账', {
          error: error instanceof Error ? error.message : String(error),
        });
      }
      return;
    }

    // info 平台感知解析托管库目录大小写冲突：不敏感平台保留首个并跳过其余，敏感平台保留全部
    const dirNameScan = planSkillDirCaseScan(
      entries
        .filter((entry) => entry.isDirectory() && !entry.name.startsWith('.'))
        .map((entry) => entry.name),
    );
    if (dirNameScan.conflicts.length > 0) {
      aiLogger.warn('[SkillService] 技能库目录存在大小写冲突，保留首个并跳过其余', {
        conflicts: summarizeSkillDirCaseConflicts(dirNameScan),
      });
    }
    const skippedFolderNames = new Set(dirNameScan.conflicts.flatMap((group) => group.skipped));

    const dbSkills = await SkillStore.getAll();
    const dbByFolder = new Map<string, InstalledSkill>();
    for (const skill of dbSkills) {
      const key = this.normalizeFolderKey(skill.folderName);
      dbByFolder.set(key, skill);
    }

    // info 记录磁盘上存在的所有文件夹(key 为小写形式)
    const presentFolders = new Set<string>();
    // info 记录成功读取 SKILL.md 的技能(folderName → contentHash)
    const onDisk = new Map<string, string>();

    for (const entry of entries) {
      // info 隐藏条目(.bak 备份、临时目录等)是内部记录,永远不是技能
      if (entry.name.startsWith('.')) continue;
      // info 存储库中拒绝符号链接,因为它们是应用拥有的单向投影
      if (entry.isSymbolicLink()) {
        aiLogger.warn('[SkillService] 拒绝托管库中的符号链接:', { folderName: entry.name });
        try {
          await fs.promises.unlink(path.join(SKILLS_STORAGE_DIR, entry.name));
        } catch (error) {
          aiLogger.warn('[SkillService] 删除被拒绝的托管库符号链接失败:', {
            folderName: entry.name,
            error: error instanceof Error ? error.message : String(error),
          });
        }
        continue;
      }
      if (!entry.isDirectory()) continue;
      // info 大小写等价目录已在扫描阶段判定保留首个，其余跳过以避免重复登记
      if (skippedFolderNames.has(entry.name)) continue;

      const folderKey = this.normalizeFolderKey(entry.name);
      presentFolders.add(folderKey);

      const dir = path.join(SKILLS_STORAGE_DIR, entry.name);
      // info 规范化描述符大小写为 SKILL.md
      await normalizeSkillMdCasing(dir);
      const read = await this.readSkillMdState(dir);
      if (read.status === 'found') {
        onDisk.set(entry.name, crypto.createHash('sha256').update(read.content).digest('hex'));
      } else if (read.status === 'error') {
        aiLogger.warn('[SkillService] 对账时技能描述符不可读;保留现有目录行:', {
          folderName: entry.name,
        });
      }
    }

    // info 处理磁盘上存在的技能
    for (const [folderName, contentHash] of onDisk) {
      const folderKey = this.normalizeFolderKey(folderName);
      const existing = dbByFolder.get(folderKey);

      if (existing?.source === 'builtin') {
        // info 内置技能由 bundled source 拥有,在对账前同步。绝不采纳带外写入作为新的受信内置元数据
        continue;
      }
      if (existing && existing.contentHash === contentHash) continue;

      // info 解析 SKILL.md 元数据
      let metadata: ReturnType<typeof parseSkillMdFile>;
      try {
        metadata = parseSkillMdFile(path.join(SKILLS_STORAGE_DIR, folderName, 'SKILL.md'));
      } catch (error) {
        aiLogger.warn('[SkillService] 对账时解析库技能失败;跳过', {
          folderName,
          error: error instanceof Error ? error.message : String(error),
        });
        continue;
      }
      if (!metadata) continue;

      if (existing) {
        // info 更新现有记录
        await SkillStore.update(existing.id, {
          name: metadata.name,
          description: metadata.description,
          author: metadata.author,
          tags: metadata.tags,
          contentHash,
        });
      } else {
        // info 插入新记录
        const skill: InstalledSkill = {
          id: folderName,
          name: metadata.name,
          description: metadata.description,
          folderName,
          source: 'local',
          sourceUrl: null,
          namespace: null,
          author: metadata.author || null,
          tags: metadata.tags,
          contentHash,
          isEnabled: false,
          createdAt: Date.now(),
          updatedAt: Date.now(),
        };
        await SkillStore.insert(skill);
        aiLogger.info('[SkillService] 采纳库技能到目录:', { folderName });
      }
    }

    // info 清理文件已消失的非内置技能
    for (const skill of dbSkills) {
      if (skill.source === 'builtin') continue;
      // info 仅当整个文件夹从磁盘消失时才清理。文件夹存在但描述符暂时缺失/不可读(原子保存、EACCES)时保留行
      if (presentFolders.has(this.normalizeFolderKey(skill.folderName))) continue;
      // info Agent 文件工具在变更锁外写入。在删除前立即重新检查规范路径,
      // info 以便在初始 readdir 快照后重新创建的文件夹保留其行和所有 agent_skill 启用状态
      try {
        await fs.promises.lstat(getSkillPath(skill.folderName));
        continue;
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
          aiLogger.warn('[SkillService] 验证缺失技能文件夹失败;保留目录行', {
            folderName: skill.folderName,
            error: error instanceof Error ? error.message : String(error),
          });
          continue;
        }
      }
      await SkillStore.deleteBySkillId(skill.id);
      await unlinkMirror(skill.folderName);
      aiLogger.info('[SkillService] 清理了库文件夹被移除的技能:', { folderName: skill.folderName });
    }
  }

  /**
   * Phase 2: 修复应用拥有的 SDK 配置目录镜像,并删除 DB 行已消失的条目。
   * POSIX authored skills 使用符号链接;Windows skills 和内置技能使用副本。
   */
  private async reconcileDbToMirror(): Promise<void> {
    const all = await SkillStore.getAll();

    // info 确保所有 DB 技能都已镜像
    for (const skill of all) {
      await linkMirror(skill.folderName);
    }
  }

  /**
   * Phase 3: 清理镜像目录中 DB 行已消失的孤儿条目。
   */
  private async cleanupOrphanMirrors(): Promise<void> {
    const all = await SkillStore.getAll();
    const known = new Set(all.map((s) => this.normalizeFolderKey(s.folderName)));

    let entries: fs.Dirent[];
    try {
      entries = await fs.promises.readdir(SKILLS_MIRROR_DIR, { withFileTypes: true });
    } catch {
      // info 镜像目录不存在,无需清理
      return;
    }

    for (const entry of entries) {
      // info 只处理目录和符号链接,跳过普通文件
      if (!entry.isDirectory() && !entry.isSymbolicLink()) continue;
      const folderName = entry.name;
      if (known.has(this.normalizeFolderKey(folderName))) continue;

      // info 这是应用拥有的一次性投影。未知条目要么是过时的符号链接/副本,要么是带外写入
      await unlinkMirror(folderName);
    }
  }

  /**
   * 读取技能描述符,返回三态结果,防止将临时读取失败误判为删除:
   * found(内容), missing(完全无 SKILL.md), error(描述符存在但读取失败)
   */
  private async readSkillMdState(
    dir: string,
  ): Promise<{ status: 'found'; content: string } | { status: 'missing' } | { status: 'error' }> {
    let sawError = false;
    for (const variant of ['SKILL.md', 'skill.md']) {
      try {
        return { status: 'found', content: await fs.promises.readFile(path.join(dir, variant), 'utf-8') };
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') sawError = true;
      }
    }
    return sawError ? { status: 'error' } : { status: 'missing' };
  }

  // info 规范化文件夹名称为小写形式,用于不区分大小写的比较
  private normalizeFolderKey(folderName: string): string {
    return folderName.toLowerCase();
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
  destroy?: () => void;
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
      parser.destroy?.();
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

// info 规范化技能描述符文件名为 SKILL.md(大写)
// info 扫描器和解析器接受小写 skill.md,但镜像和 SDK 加载 SKILL.md
// info 因此需要在安装/对账时将小写描述符重命名为标准大写形式
export async function normalizeSkillMdCasing(dir: string): Promise<void> {
  // info 检查 SKILL.md 是否已存在
  try {
    await fs.promises.access(path.join(dir, 'SKILL.md'));
    return; // info 已存在,无需操作
  } catch (err) {
    // info 目录不存在时静默返回
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
      // info 可能是 SKILL.md 不存在,也可能是目录本身不存在
      // info 继续检查目录是否存在
      try {
        await fs.promises.access(dir);
      } catch {
        // info 目录本身不存在,静默返回
        return;
      }
    }
    // info SKILL.md 不存在,继续检查小写变体
  }

  // info 按优先级检查小写变体: skill.md → Skill.md
  for (const variant of ['skill.md', 'Skill.md']) {
    try {
      await fs.promises.access(path.join(dir, variant));
      // info 找到小写变体,执行重命名
      try {
        await fs.promises.rename(
          path.join(dir, variant),
          path.join(dir, 'SKILL.md'),
        );
        aiLogger.info('[SkillService] 规范化技能描述符:', { dir, from: variant });
      } catch (renameErr) {
        aiLogger.warn('[SkillService] 规范化技能描述符失败:', {
          dir,
          from: variant,
          error: renameErr instanceof Error ? renameErr.message : String(renameErr),
        });
      }
      return;
    } catch {
      // info 该变体不存在,继续检查下一个
    }
  }
  // info 无任何变体存在,静默返回
}

// info 全局单例
export const SkillService = new SkillServiceClass();

// info 导出镜像维护函数,供启动时调用和单元测试
export { linkMirror, unlinkMirror, reconcileSkills, reconcileSkillMirrors };
