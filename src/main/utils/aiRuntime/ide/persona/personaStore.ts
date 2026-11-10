/**
 * personaStore — 人设目录与文件读写（注册表、配置、4 个 Markdown 文件）。
 *
 * 所有路径限制在 personas 根目录内；写入使用临时文件 + rename 原子替换。
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import {
  PERSONALITY_FOLDER_PATH,
  PERSONAS_FOLDER_PATH,
} from '../../../../config/folderAssets';
import { isValidPersonaId } from './personaCore';
import type {
  PersonaFileName,
  PersonaFileSet,
  PersonaRegistry,
} from './personaTypes';

/** 人设文件键列表 */
const PERSONA_FILE_NAMES: readonly PersonaFileName[] = ['IDENTITY', 'SOUL', 'AGENTS', 'USER'];

/** 人设存储构造选项 */
export interface PersonaStoreOptions {
  /** 人设根目录（缺省使用应用数据目录） */
  root?: string;
  /** 旧人格目录（迁移读取用） */
  legacyRoot?: string;
}

/**
 * 人设存储
 */
export class PersonaStore {
  /** 人设根目录 */
  readonly root: string;

  /** 旧人格目录 */
  readonly legacyRoot: string;

  /**
   * @param options 存储选项
   */
  constructor(options: PersonaStoreOptions = {}) {
    this.root = options.root ?? PERSONAS_FOLDER_PATH;
    this.legacyRoot = options.legacyRoot ?? PERSONALITY_FOLDER_PATH;
  }

  /** 注册表文件路径 */
  registryPath(): string {
    return path.join(this.root, 'registry.json');
  }

  /**
   * 人设目录
   * @param id 人设标识
   * @returns 目录绝对路径
   */
  personaDir(id: string): string {
    this.assertId(id);
    return path.join(this.root, id);
  }

  /**
   * 人设配置路径
   * @param id 人设标识
   * @returns 配置文件绝对路径
   */
  configPath(id: string): string {
    return path.join(this.personaDir(id), 'config.json');
  }

  /**
   * 人设文件路径
   * @param id 人设标识
   * @param name 文件键
   * @returns 文件绝对路径
   */
  filePath(id: string, name: PersonaFileName): string {
    this.assertFile(name);
    return path.join(this.personaDir(id), `${name}.md`);
  }

  /**
   * 归一角色卡路径
   * @param id 人设标识
   * @returns 归一卡路径
   */
  cardPath(id: string): string {
    return path.join(this.personaDir(id), 'card.json');
  }

  /**
   * 世界书路径
   * @param id 人设标识
   * @returns 世界书路径
   */
  lorebookPath(id: string): string {
    return path.join(this.personaDir(id), 'lorebook.json');
  }

  /**
   * 世界书运行状态路径
   * @param id 人设标识
   * @returns 状态文件路径
   */
  lorebookStatePath(id: string): string {
    return path.join(this.personaDir(id), 'lorebook.state.json');
  }

  /**
   * 原始角色卡路径
   * @param id 人设标识
   * @param ext 容器扩展名
   * @returns 原始卡路径
   */
  originalCardPath(id: string, ext: 'json' | 'png' | 'charx'): string {
    return path.join(this.personaDir(id), `card.original.${ext}`);
  }

  /**
   * 确保人设目录存在
   * @param id 人设标识
   */
  async ensurePersonaDir(id: string): Promise<void> {
    await fs.mkdir(this.personaDir(id), { recursive: true });
  }

  /**
   * 判断人设目录是否存在
   * @param id 人设标识
   * @returns 是否存在
   */
  async personaDirExists(id: string): Promise<boolean> {
    return fs
      .access(this.personaDir(id))
      .then(() => true)
      .catch(() => false);
  }

  /**
   * 读取注册表原始 JSON
   * @returns 原始值或 null
   */
  async readRegistryRaw(): Promise<unknown | null> {
    return this.readJson(this.registryPath());
  }

  /**
   * 写入注册表（原子替换）
   * @param registry 注册表
   */
  async writeRegistry(registry: PersonaRegistry): Promise<void> {
    await this.writeJsonAtomic(this.registryPath(), registry);
  }

  /**
   * 读取人设配置原始 JSON
   * @param id 人设标识
   * @returns 原始值或 null
   */
  async readConfigRaw(id: string): Promise<unknown | null> {
    return this.readJson(this.configPath(id));
  }

  /**
   * 写入人设配置（原子替换）
   * @param id 人设标识
   * @param config 配置
   */
  async writeConfig(id: string, config: unknown): Promise<void> {
    await this.ensurePersonaDir(id);
    await this.writeJsonAtomic(this.configPath(id), config);
  }

  /**
   * 读取人设的 4 个 Markdown 文件
   * @param id 人设标识
   * @returns 文件集合（缺失为空串）
   */
  async readFiles(id: string): Promise<PersonaFileSet> {
    const files = await Promise.all(
      PERSONA_FILE_NAMES.map(async (name) => {
        const content = await this.readText(this.filePath(id, name));
        return [name, content] as const;
      }),
    );
    return Object.fromEntries(files) as PersonaFileSet;
  }

  /**
   * 读取旧人格目录的 4 个 Markdown 文件
   * @returns 文件集合（缺失为空串）
   */
  async readLegacyFiles(): Promise<PersonaFileSet> {
    const files = await Promise.all(
      PERSONA_FILE_NAMES.map(async (name) => {
        const content = await this.readText(path.join(this.legacyRoot, `${name}.md`));
        return [name, content] as const;
      }),
    );
    return Object.fromEntries(files) as PersonaFileSet;
  }

  /**
   * 写入单个 Markdown 文件
   * @param id 人设标识
   * @param name 文件键
   * @param content 文件内容
   */
  async writeFile(id: string, name: PersonaFileName, content: string): Promise<void> {
    await this.ensurePersonaDir(id);
    await this.writeTextAtomic(this.filePath(id, name), content);
  }

  /**
   * 批量写入 Markdown 文件
   * @param id 人设标识
   * @param files 文件集合
   */
  async writeFiles(id: string, files: PersonaFileSet): Promise<void> {
    await this.ensurePersonaDir(id);
    await Promise.all(
      PERSONA_FILE_NAMES.map((name) => this.writeTextAtomic(this.filePath(id, name), files[name])),
    );
  }

  /**
   * 读取归一角色卡
   * @param id 人设标识
   * @returns 归一卡或 null
   */
  async readCard(id: string): Promise<unknown | null> {
    return this.readJson(this.cardPath(id));
  }

  /**
   * 写入归一角色卡
   * @param id 人设标识
   * @param card 归一卡
   */
  async writeCard(id: string, card: unknown): Promise<void> {
    await this.ensurePersonaDir(id);
    await this.writeJsonAtomic(this.cardPath(id), card);
  }

  /**
   * 读取世界书
   * @param id 人设标识
   * @returns 世界书或 null
   */
  async readLorebook(id: string): Promise<unknown | null> {
    return this.readJson(this.lorebookPath(id));
  }

  /**
   * 写入世界书
   * @param id 人设标识
   * @param lorebook 世界书
   */
  async writeLorebook(id: string, lorebook: unknown): Promise<void> {
    await this.ensurePersonaDir(id);
    await this.writeJsonAtomic(this.lorebookPath(id), lorebook);
  }

  /**
   * 读取世界书运行状态
   * @param id 人设标识
   * @returns 状态文件或 null
   */
  async readLorebookState(id: string): Promise<unknown | null> {
    return this.readJson(this.lorebookStatePath(id));
  }

  /**
   * 写入世界书运行状态
   * @param id 人设标识
   * @param value 状态文件
   */
  async writeLorebookState(id: string, value: unknown): Promise<void> {
    await this.ensurePersonaDir(id);
    await this.writeJsonAtomic(this.lorebookStatePath(id), value);
  }

  /**
   * 写入原始角色卡容器
   * @param id 人设标识
   * @param ext 容器扩展名
   * @param bytes 原始字节
   */
  async writeOriginalCard(
    id: string,
    ext: 'json' | 'png' | 'charx',
    bytes: Uint8Array,
  ): Promise<void> {
    await this.ensurePersonaDir(id);
    await this.writeBinaryAtomic(this.originalCardPath(id, ext), bytes);
  }

  /**
   * 读取原始角色卡容器
   * @param id 人设标识
   * @returns 容器扩展名与字节；不存在时 null
   */
  async readOriginalCard(
    id: string,
  ): Promise<{ ext: 'json' | 'png' | 'charx'; bytes: Uint8Array } | null> {
    for (const ext of ['json', 'png', 'charx'] as const) {
      const bytes = await this.readBinary(this.originalCardPath(id, ext));
      if (bytes) {
        return { ext, bytes };
      }
    }
    return null;
  }

  /**
   * 删除人设目录
   * @param id 人设标识
   */
  async deletePersonaDir(id: string): Promise<void> {
    await fs.rm(this.personaDir(id), { recursive: true, force: true });
  }

  /**
   * 列出磁盘上的人设目录
   * @returns 合法人设标识列表
   */
  async listPersonaIds(): Promise<string[]> {
    try {
      const entries = await fs.readdir(this.root, { withFileTypes: true });
      return entries
        .filter((entry) => entry.isDirectory() && isValidPersonaId(entry.name))
        .map((entry) => entry.name);
    } catch {
      return [];
    }
  }

  /**
   * 备份损坏的注册表
   * @returns 备份路径；无文件时 null
   */
  async backupRegistry(): Promise<string | null> {
    const source = this.registryPath();
    const exists = await fs
      .access(source)
      .then(() => true)
      .catch(() => false);
    if (!exists) {
      return null;
    }
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const target = `${source}.bak-${stamp}`;
    try {
      await fs.copyFile(source, target);
      return target;
    } catch {
      return null;
    }
  }

  /**
   * 读取 JSON 文件
   * @param filePath 文件路径
   * @returns 解析值或 null
   */
  private async readJson(filePath: string): Promise<unknown | null> {
    try {
      const raw = await fs.readFile(filePath, 'utf8');
      return JSON.parse(raw) as unknown;
    } catch {
      return null;
    }
  }

  /**
   * 读取文本文件
   * @param filePath 文件路径
   * @returns 文本或空串
   */
  private async readText(filePath: string): Promise<string> {
    try {
      return await fs.readFile(filePath, 'utf8');
    } catch {
      return '';
    }
  }

  /**
   * 读取二进制文件
   * @param filePath 文件路径
   * @returns 字节或 null
   */
  private async readBinary(filePath: string): Promise<Uint8Array | null> {
    try {
      const buffer = await fs.readFile(filePath);
      return new Uint8Array(buffer);
    } catch {
      return null;
    }
  }

  /**
   * 原子写入二进制
   * @param filePath 目标路径
   * @param bytes 字节
   */
  private async writeBinaryAtomic(filePath: string, bytes: Uint8Array): Promise<void> {
    await fs.mkdir(path.dirname(filePath), { recursive: true });
    const tempPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
    await fs.writeFile(tempPath, bytes);
    try {
      await fs.rename(tempPath, filePath);
    } catch {
      await fs.rm(filePath, { force: true });
      await fs.rename(tempPath, filePath);
    }
  }

  /**
   * 原子写入 JSON
   * @param filePath 目标路径
   * @param value 写入值
   */
  private async writeJsonAtomic(filePath: string, value: unknown): Promise<void> {
    await this.writeTextAtomic(filePath, `${JSON.stringify(value, null, 2)}\n`);
  }

  /**
   * 原子写入文本
   * @param filePath 目标路径
   * @param content 文本内容
   */
  private async writeTextAtomic(filePath: string, content: string): Promise<void> {
    await fs.mkdir(path.dirname(filePath), { recursive: true });
    const tempPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
    await fs.writeFile(tempPath, content, 'utf8');
    try {
      await fs.rename(tempPath, filePath);
    } catch {
      // info Windows 目标已存在时 rename 可能失败，回退为删除后重命名
      await fs.rm(filePath, { force: true });
      await fs.rename(tempPath, filePath);
    }
  }

  /**
   * 校验人设标识
   * @param id 人设标识
   */
  private assertId(id: string): void {
    if (!isValidPersonaId(id)) {
      throw new Error(`invalid-persona-id:${id}`);
    }
  }

  /**
   * 校验文件键
   * @param name 文件键
   */
  private assertFile(name: PersonaFileName): void {
    if (!PERSONA_FILE_NAMES.includes(name)) {
      throw new Error(`invalid-persona-file:${String(name)}`);
    }
  }
}

/** 默认人设存储（应用数据目录） */
export const defaultPersonaStore = new PersonaStore();
