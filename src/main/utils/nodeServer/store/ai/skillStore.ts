// info Skills 安装器 SQLite 持久层
import { StoreStorageKey } from '../../../../consts';
import { ListModel } from '../listModel';

// info 已安装技能行
interface SkillRow {
  id: number;
  // info 唯一标识
  skillId: string;
  // info 显示名称
  name: string;
  // info 描述
  description: string | null;
  // info 目录名（sanitized）
  folderName: string;
  // info 来源: marketplace / builtin / zip / directory
  source: string;
  // info 来源 URL
  sourceUrl: string | null;
  // info 命名空间
  namespace: string | null;
  // info 作者
  author: string | null;
  // info 标签（JSON 文本）
  tags: string | null;
  // info SKILL.md 内容 SHA-256
  contentHash: string;
  // info 是否启用
  enabled: number;
  // info 创建时间
  createTime: number;
  // info 更新时间
  updateTime: number;
}

// info Agent 技能关联行
interface SkillAgentRow {
  id: number;
  // info Agent ID
  agentId: string;
  // info Skill ID
  skillId: string;
  // info 是否启用
  enabled: number;
  // info 创建时间
  createTime: number;
  // info 更新时间
  updateTime: number;
}

// info 已安装技能（对外）
export interface InstalledSkill {
  id: string;
  name: string;
  description: string | null;
  folderName: string;
  source: string;
  sourceUrl: string | null;
  namespace: string | null;
  author: string | null;
  tags: string[];
  contentHash: string;
  isEnabled: boolean;
  createdAt: number;
  updatedAt: number;
}

// info 技能安装器存储类
class SkillStoreClass extends ListModel {
  modelKey = StoreStorageKey.SkillStore;
  agentKey = StoreStorageKey.SkillAgentStore;

  constructor() {
    super();
    this.registerSqlCreate(async () => {
      await this.init();
    });
  }

  private async init(): Promise<void> {
    // info 技能主表
    await this.create({
      name: this.modelKey,
      callback: (table) => {
        table.increments('id').primary();
        table.string('skillId').notNullable();
        table.string('name').notNullable();
        table.text('description').nullable();
        table.string('folderName').notNullable();
        table.string('source').notNullable();
        table.string('sourceUrl').nullable();
        table.string('namespace').nullable();
        table.string('author').nullable();
        table.text('tags').nullable();
        table.string('contentHash').notNullable();
        table.integer('enabled').notNullable().defaultTo(0);
        table.integer('createTime').nullable();
        table.integer('updateTime').nullable();
      },
      // info skillId/folderName 为高频等值查询键，补索引避免全表扫描
      indexes: [
        { name: 'idx_skill_skill_id', columns: ['skillId'] },
        { name: 'idx_skill_folder_name', columns: ['folderName'] },
      ],
    });

    // info Agent 技能关联表
    await this.create({
      name: this.agentKey,
      callback: (table) => {
        table.increments('id').primary();
        table.string('agentId').notNullable();
        table.string('skillId').notNullable();
        table.integer('enabled').notNullable().defaultTo(0);
        table.integer('createTime').nullable();
        table.integer('updateTime').nullable();
      },
      // info Agent 维度列表与 agent+skill 等值查询补索引
      indexes: [
        { name: 'idx_skill_agent_agent_id', columns: ['agentId'] },
        { name: 'idx_skill_agent_agent_skill', columns: ['agentId', 'skillId'] },
      ],
    });
  }

  private rowToSkill(row: SkillRow): InstalledSkill {
    return {
      id: row.skillId,
      name: row.name,
      description: row.description,
      folderName: row.folderName,
      source: row.source,
      sourceUrl: row.sourceUrl,
      namespace: row.namespace,
      author: row.author,
      tags: row.tags ? safeJsonParse<string[]>(row.tags, []) : [],
      contentHash: row.contentHash,
      isEnabled: row.enabled === 1,
      createdAt: row.createTime,
      updatedAt: row.updateTime,
    };
  }

  // info 获取所有技能
  async getAll(): Promise<InstalledSkill[]> {
    const result = await this.querySql<SkillRow>({
      name: this.modelKey,
      orderBy: ['createTime', 'asc'],
      page: 1,
      pageSize: 10000,
    });
    return result.list.map((r) => this.rowToSkill(r));
  }

  // info 按 skillId 获取
  async getBySkillId(skillId: string): Promise<InstalledSkill | null> {
    const result = await this.querySql<SkillRow>({
      name: this.modelKey,
      where: ['skillId', skillId],
      page: 1,
      pageSize: 1,
    });
    return result.list.length > 0 ? this.rowToSkill(result.list[0]) : null;
  }

  // info 按 folderName 获取
  async getByFolderName(folderName: string): Promise<InstalledSkill | null> {
    const result = await this.querySql<SkillRow>({
      name: this.modelKey,
      where: ['folderName', folderName],
      page: 1,
      pageSize: 1,
    });
    return result.list.length > 0 ? this.rowToSkill(result.list[0]) : null;
  }

  // info 插入技能
  async insert(skill: InstalledSkill): Promise<void> {
    const now = +new Date();
    await this.insertSql({
      name: this.modelKey,
      data: {
        skillId: skill.id,
        name: skill.name,
        description: skill.description,
        folderName: skill.folderName,
        source: skill.source,
        sourceUrl: skill.sourceUrl,
        namespace: skill.namespace,
        author: skill.author,
        tags: skill.tags.length > 0 ? JSON.stringify(skill.tags) : null,
        contentHash: skill.contentHash,
        enabled: skill.isEnabled ? 1 : 0,
        createTime: now,
        updateTime: now,
      },
    });
  }

  // info 更新技能
  async update(skillId: string, patch: Partial<InstalledSkill>): Promise<void> {
    const now = +new Date();
    const data: Record<string, unknown> = { updateTime: now };
    if (patch.name !== undefined) data.name = patch.name;
    if (patch.description !== undefined) data.description = patch.description;
    if (patch.contentHash !== undefined) data.contentHash = patch.contentHash;
    if (patch.isEnabled !== undefined) data.enabled = patch.isEnabled ? 1 : 0;
    if (patch.author !== undefined) data.author = patch.author;
    if (patch.tags !== undefined)
      data.tags = patch.tags.length > 0 ? JSON.stringify(patch.tags) : null;
    if (patch.sourceUrl !== undefined) data.sourceUrl = patch.sourceUrl;
    if (patch.namespace !== undefined) data.namespace = patch.namespace;
    await this.updateSql({
      name: this.modelKey,
      where: ['skillId', skillId],
      data,
    });
  }

  // info 删除技能
  async deleteBySkillId(skillId: string): Promise<void> {
    // info 级联删除 agent 关联
    await this.deleteSql({ name: this.agentKey, where: ['skillId', skillId] });
    await this.deleteSql({ name: this.modelKey, where: ['skillId', skillId] });
  }

  // info 检查同名技能是否存在
  async existsByFolderName(folderName: string): Promise<boolean> {
    const result = await this.querySql<SkillRow>({
      name: this.modelKey,
      where: ['folderName', folderName],
      page: 1,
      pageSize: 1,
    });
    return result.list.length > 0;
  }
}

// info Agent 技能关联管理
class SkillAgentStoreClass extends ListModel {
  modelKey = StoreStorageKey.SkillAgentStore;

  constructor() {
    super();
    this.registerSqlCreate(async () => {
      await this.init();
    });
  }

  private async init(): Promise<void> {
    await this.create({
      name: this.modelKey,
      callback: (table) => {
        table.increments('id').primary();
        table.string('agentId').notNullable();
        table.string('skillId').notNullable();
        table.integer('enabled').notNullable().defaultTo(0);
        table.integer('createTime').nullable();
        table.integer('updateTime').nullable();
      },
      // info 与技能安装器共用关联表：保证存量库同样具备 agent/skill 索引
      indexes: [
        { name: 'idx_skill_agent_agent_id', columns: ['agentId'] },
        { name: 'idx_skill_agent_agent_skill', columns: ['agentId', 'skillId'] },
      ],
    });
  }

  // info 插入或更新关联
  async upsert(
    agentId: string,
    skillId: string,
    enabled: boolean,
  ): Promise<void> {
    const now = +new Date();
    const existing = await this.querySql<SkillAgentRow>({
      name: this.modelKey,
      where: ['agentId', agentId, 'skillId', skillId],
      page: 1,
      pageSize: 1,
    });
    if (existing.list.length > 0) {
      await this.updateSql({
        name: this.modelKey,
        where: ['agentId', agentId, 'skillId', skillId],
        data: { enabled: enabled ? 1 : 0, updateTime: now },
      });
    } else {
      await this.insertSql({
        name: this.modelKey,
        data: {
          agentId,
          skillId,
          enabled: enabled ? 1 : 0,
          createTime: now,
          updateTime: now,
        },
      });
    }
  }

  // info 获取 Agent 的所有技能关联
  async listByAgent(
    agentId: string,
  ): Promise<Array<{ skillId: string; enabled: boolean }>> {
    const result = await this.querySql<SkillAgentRow>({
      name: this.modelKey,
      where: ['agentId', agentId],
      page: 1,
      pageSize: 10000,
    });
    return result.list.map((r) => ({
      skillId: r.skillId,
      enabled: r.enabled === 1,
    }));
  }

  // info 删除 Agent 关联
  async deleteByAgentAndSkill(agentId: string, skillId: string): Promise<void> {
    await this.deleteSql({
      name: this.modelKey,
      where: ['agentId', agentId, 'skillId', skillId],
    });
  }
}

// info 安全 JSON 解析
function safeJsonParse<T>(raw: string, fallback: T): T {
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

// info 全局单例
export const SkillStore = new SkillStoreClass();
export const SkillAgentStore = new SkillAgentStoreClass();
