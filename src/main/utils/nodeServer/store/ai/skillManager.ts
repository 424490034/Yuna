// info Skills 管理器 SQLite 持久层
// info 继承 ListModel，与其他 Store 类模式一致
import { StoreStorageKey } from '../../../../consts';
import { ListModel } from '../listModel';

// info Skills 本地偏好记录
interface SkillPreferenceRecord {
  // info 自增主键
  id: number;
  // info Skill slug
  slug: string;
  // info 是否启用（本地偏好覆盖）
  enabled: number;
  // info 创建时间
  createTime: number;
  // info 更新时间
  updateTime: number;
}

// info 继承开关记录（单行，slug = '__inherit__'）
interface InheritRecord {
  // info 自增主键
  id: number;
  // info 继承开关值（1=开启, 0=关闭）
  inheritValue: number;
  // info 创建时间
  createTime: number;
  // info 更新时间
  updateTime: number;
}

// info Skills 管理器存储类
class SkillManagerStoreClass extends ListModel {
  // info 主表 key（Skills 本地偏好）
  modelKey = StoreStorageKey.SkillManagerStore;
  // info 继承开关表 key
  inheritKey = 'SKILL_MANAGER_INHERIT';

  constructor() {
    super();
    this.registerSqlCreate(async () => {
      await this.init();
    });
  }

  // info 初始化建表
  private async init(): Promise<void> {
    // info Skills 偏好表（slug + enabled）
    await this.create({
      name: this.modelKey,
      callback: (table) => {
        table.increments('id').primary();
        table.string('slug').notNullable();
        table.integer('enabled').notNullable().defaultTo(1);
        table.integer('createTime').nullable();
        table.integer('updateTime').nullable();
      },
      // info 偏好按 slug 等值查询，补索引避免全表扫描
      indexes: [{ name: 'idx_skill_manager_slug', columns: ['slug'] }],
    });

    // info 继承开关表（单行配置）
    await this.create({
      name: this.inheritKey,
      callback: (table) => {
        table.increments('id').primary();
        table.integer('inheritValue').notNullable().defaultTo(1);
        table.integer('createTime').nullable();
        table.integer('updateTime').nullable();
      },
    });
  }

  // info 获取所有 Skill 偏好
  async getAllPreferences(): Promise<Array<{ slug: string; enabled: boolean }>> {
    const result = await this.querySql<SkillPreferenceRecord>({
      name: this.modelKey,
      page: 1,
      pageSize: 10000,
    });
    return result.list.map((row) => ({
      slug: row.slug,
      enabled: row.enabled === 1,
    }));
  }

  // info 获取单个 Skill 偏好
  async getPreference(
    slug: string,
  ): Promise<{ enabled: boolean } | null> {
    const result = await this.querySql<SkillPreferenceRecord>({
      name: this.modelKey,
      where: ['slug', slug],
      page: 1,
      pageSize: 1,
    });
    if (result.list.length === 0) return null;
    return { enabled: result.list[0].enabled === 1 };
  }

  // info 设置 Skill 偏好（upsert：存在则更新，不存在则插入）
  async setPreference(slug: string, enabled: boolean): Promise<void> {
    const existing = await this.getPreference(slug);
    const now = +new Date();

    if (existing) {
      // info 更新已有记录
      await this.updateSql({
        name: this.modelKey,
        where: ['slug', slug],
        data: { enabled: enabled ? 1 : 0, updateTime: now },
      });
    } else {
      // info 插入新记录
      await this.insertSql({
        name: this.modelKey,
        data: { slug, enabled: enabled ? 1 : 0, createTime: now, updateTime: now },
      });
    }
  }

  // info 获取继承开关状态
  async getInherit(): Promise<boolean> {
    const result = await this.querySql<InheritRecord>({
      name: this.inheritKey,
      page: 1,
      pageSize: 1,
    });
    if (result.list.length === 0) {
      // info 默认返回 true
      return true;
    }
    return result.list[0].inheritValue === 1;
  }

  // info 设置继承开关
  async setInherit(value: boolean): Promise<void> {
    const now = +new Date();
    const result = await this.querySql<InheritRecord>({
      name: this.inheritKey,
      page: 1,
      pageSize: 1,
    });

    if (result.list.length > 0) {
      await this.updateSql({
        name: this.inheritKey,
        id: result.list[0].id,
        data: { inheritValue: value ? 1 : 0, updateTime: now },
      });
    } else {
      await this.insertSql({
        name: this.inheritKey,
        data: { inheritValue: value ? 1 : 0, createTime: now, updateTime: now },
      });
    }
  }
}

// info 全局单例
export const SkillManagerStore = new SkillManagerStoreClass();
