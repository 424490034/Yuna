import { StoreStorageKey } from '../../../../consts';
import { ListModel } from '../listModel';

/* 公司SQL数据类型 */
interface CompanySql {
  /* 自增主键 */
  id: number;
  /* 公司唯一ID */
  companyId: string;
  /* 公司名称 */
  name: string;
  /* 公司描述 */
  description: string | null;
  /* 公司状态 */
  status: string;
  /* 公司图标 */
  icon: string | null;
  /* 模板ID */
  templateId: string | null;
  /* 关联房间ID列表JSON */
  roomIds: string | null;
  /* 创建者 */
  createdBy: string | null;
  /* 创建时间 */
  createTime: number;
  /* 更新时间 */
  updateTime: number;
}

/* 公司策略SQL数据类型 */
interface CompanyPolicySql {
  /* 自增主键 */
  id: number;
  /* 关联公司主表ID */
  main_id: number;
  /* 最大并发Agent数 */
  maxConcurrentAgents: number | null;
  /* 任务超时时间(ms) */
  taskTimeoutMs: number | null;
  /* 是否允许自主决策 */
  allowAutonomousDecision: number | null;
  /* 消息审核策略 */
  messageReviewPolicy: string | null;
  /* 知识范围 */
  knowledgeScope: string | null;
  /* 协作模式 */
  collaborationMode: string | null;
  /* 最大任务分解深度 */
  maxTaskDecompositionDepth: number | null;
  /* 系统提示词 */
  systemPrompt: string | null;
  /* 创建时间 */
  createTime: number;
  /* 更新时间 */
  updateTime: number;
}

/* 创建公司SQL参数 */
interface CreateCompanySql {
  /* 公司唯一ID */
  companyId: string;
  /* 公司名称 */
  name: string;
  /* 公司描述 */
  description: string | null;
  /* 公司状态 */
  status: string;
  /* 公司图标 */
  icon: string | null;
  /* 模板ID */
  templateId: string | null;
  /* 关联房间ID列表JSON */
  roomIds: string | null;
  /* 创建者 */
  createdBy: string | null;
  /* 创建时间 */
  createTime: number;
  /* 更新时间 */
  updateTime: number;
}

/* 创建策略SQL参数 */
interface CreatePolicySql {
  /* 关联公司主表ID */
  main_id: number;
  /* 最大并发Agent数 */
  maxConcurrentAgents: number | null;
  /* 任务超时时间(ms) */
  taskTimeoutMs: number | null;
  /* 是否允许自主决策 */
  allowAutonomousDecision: number | null;
  /* 消息审核策略 */
  messageReviewPolicy: string | null;
  /* 知识范围 */
  knowledgeScope: string | null;
  /* 协作模式 */
  collaborationMode: string | null;
  /* 最大任务分解深度 */
  maxTaskDecompositionDepth: number | null;
  /* 系统提示词 */
  systemPrompt: string | null;
  /* 创建时间 */
  createTime: number;
  /* 更新时间 */
  updateTime: number;
}

/* 默认策略值 */
const DEFAULT_POLICY = {
  maxConcurrentAgents: 5,
  taskTimeoutMs: 300000,
  allowAutonomousDecision: 0,
  messageReviewPolicy: 'none',
  knowledgeScope: 'global',
  collaborationMode: 'sprint',
  maxTaskDecompositionDepth: 3,
  systemPrompt: '',
};

class CompanyModelClass extends ListModel {
  /* 公司主表名 */
  modelKey = StoreStorageKey.GroupChatCompanyStore;
  /* 策略子表名 */
  modelPolicyKey = StoreStorageKey.GroupChatCompanyPolicyStore;

  constructor() {
    super();
    /* 注册建表函数 */
    this.registerSqlCreate(async () => {
      await this.init();
    });
  }

  /* 初始化建表 */
  async init() {
    /* 公司主表创建 */
    await this.create({
      name: this.modelKey,
      callback: (table) => {
        /* 自增主键 */
        table.increments('id').primary();
        /* 公司唯一ID */
        table.string('companyId').notNullable().unique();
        /* 公司名称 */
        table.string('name').notNullable();
        /* 公司描述 */
        table.string('description').nullable();
        /* 公司状态 */
        table.string('status').notNullable().defaultTo('active');
        /* 公司图标 */
        table.string('icon').nullable();
        /* 模板ID */
        table.string('templateId').nullable();
        /* 关联房间ID列表JSON */
        table.text('roomIds').nullable();
        /* 创建者 */
        table.string('createdBy').nullable();
        /* 创建时间 */
        table.integer('createTime').notNullable();
        /* 更新时间 */
        table.integer('updateTime').notNullable();
      },
    });

    /* 公司策略子表创建 */
    await this.create({
      name: this.modelPolicyKey,
      callback: (table) => {
        /* 自增主键 */
        table.increments('id').primary();
        /* 关联公司主表ID */
        table.integer('main_id').notNullable();
        /* 最大并发Agent数 */
        table.integer('maxConcurrentAgents').nullable();
        /* 任务超时时间(ms) */
        table.integer('taskTimeoutMs').nullable();
        /* 是否允许自主决策 */
        table.boolean('allowAutonomousDecision').nullable();
        /* 消息审核策略 */
        table.string('messageReviewPolicy').nullable();
        /* 知识范围 */
        table.string('knowledgeScope').nullable();
        /* 协作模式 */
        table.string('collaborationMode').nullable();
        /* 最大任务分解深度 */
        table.integer('maxTaskDecompositionDepth').nullable();
        /* 系统提示词 */
        table.text('systemPrompt').nullable();
        /* 创建时间 */
        table.integer('createTime').notNullable();
        /* 更新时间 */
        table.integer('updateTime').notNullable();
      },
    });
  }

  /* 创建公司 */
  public async createCompany(data: CreateCompanySql) {
    return await this.insertSql<CreateCompanySql>({ name: this.modelKey, data });
  }

  /* 创建策略 */
  public async createPolicy(data: CreatePolicySql) {
    return await this.insertSql<CreatePolicySql>({ name: this.modelPolicyKey, data });
  }

  /* 查询公司列表 */
  public async queryCompanies(keyword: string | null, status: string | null, page: number, pageSize: number) {
    const andWhere: (string | number | boolean)[][] = [];
    if (keyword) {
      andWhere.push(['name', 'like', `%${keyword}%`]);
    }
    if (status) {
      andWhere.push(['status', status]);
    }
    return await this.querySql<CompanySql>({
      name: this.modelKey as StoreStorageKey,
      andWhere: andWhere.length > 0 ? andWhere : undefined,
      pageSize,
      page,
      orderBy: ['createTime', 'desc'],
    });
  }

  /* 根据companyId查询公司 */
  public async queryCompanyById(companyId: string) {
    const result = await this.querySql<CompanySql>({
      name: this.modelKey as StoreStorageKey,
      where: ['companyId', companyId],
      pageSize: 1,
      page: 1,
    });
    return result.list[0] ?? null;
  }

  /* 根据主表ID查询策略 */
  public async queryPolicyByMainId(mainId: number) {
    const result = await this.querySql<CompanyPolicySql>({
      name: this.modelPolicyKey as StoreStorageKey,
      where: ['main_id', mainId],
      pageSize: 1,
      page: 1,
    });
    return result.list[0] ?? null;
  }

  /* 更新公司 */
  public async updateCompany(companyId: string, data: Record<string, unknown>) {
    const record = await this.queryCompanyById(companyId);
    if (!record) return false;
    return await this.updateSql({
      name: this.modelKey as StoreStorageKey,
      data,
      id: record.id,
    });
  }

  /* 更新策略 */
  public async updatePolicy(mainId: number, data: Record<string, unknown>) {
    const policy = await this.queryPolicyByMainId(mainId);
    if (!policy) return false;
    return await this.updateSql({
      name: this.modelPolicyKey as StoreStorageKey,
      data,
      id: policy.id,
    });
  }

  /* 删除公司（软删除） */
  public async deleteCompany(companyId: string) {
    return await this.updateCompany(companyId, { status: 'deleted', updateTime: Date.now() });
  }
}

/* 默认导出单例模式 */
export const CompanyModel = new CompanyModelClass();
export { DEFAULT_POLICY };
export type { CompanySql, CompanyPolicySql, CreateCompanySql, CreatePolicySql };
