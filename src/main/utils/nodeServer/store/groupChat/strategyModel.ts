import { StoreStorageKey } from '../../../../consts';
import { ListModel } from '../listModel';

/* 策略SQL数据类型 */
interface StrategySql {
  id: number;
  roomId: string;
  strategyId: string;
  strategyName: string;
  displayName: string | null;
  description: string | null;
  icon: string | null;
  type: string;
  defaultMaxConcurrency: number | null;
  supportsManualTrigger: number | null;
  supportsDynamicSwitch: number | null;
  params: string | null;
  applicableScenarios: string | null;
  runtimeParams: string | null;
  effectiveSince: number | null;
  createTime: number;
  updateTime: number;
}

/* 策略变更历史SQL数据类型 */
interface StrategyHistorySql {
  id: number;
  roomId: string;
  fromStrategyId: string | null;
  fromStrategyName: string | null;
  toStrategyId: string;
  toStrategyName: string;
  switchMode: string | null;
  changedAt: number | null;
  changedBy: string | null;
  reason: string | null;
  createTime: number;
  updateTime: number;
}

/* 创建策略SQL参数 */
interface CreateStrategySql {
  roomId: string;
  strategyId: string;
  strategyName: string;
  displayName: string | null;
  description: string | null;
  icon: string | null;
  type: string;
  defaultMaxConcurrency: number | null;
  supportsManualTrigger: number | null;
  supportsDynamicSwitch: number | null;
  params: string | null;
  applicableScenarios: string | null;
  runtimeParams: string | null;
  effectiveSince: number | null;
  createTime: number;
  updateTime: number;
}

/* 创建变更历史SQL参数 */
interface CreateHistorySql {
  roomId: string;
  fromStrategyId: string | null;
  fromStrategyName: string | null;
  toStrategyId: string;
  toStrategyName: string;
  switchMode: string | null;
  changedAt: number | null;
  changedBy: string | null;
  reason: string | null;
  createTime: number;
  updateTime: number;
}

class StrategyModelClass extends ListModel {
  modelKey = StoreStorageKey.GroupChatStrategyStore;
  modelHistoryKey = StoreStorageKey.GroupChatStrategyHistoryStore;

  constructor() {
    super();
    this.registerSqlCreate(async () => {
      await this.init();
    });
  }

  async init() {
    await this.create({
      name: this.modelKey,
      callback: (table) => {
        table.increments('id').primary();
        table.string('roomId').notNullable();
        table.string('strategyId').notNullable();
        table.string('strategyName').notNullable();
        table.string('displayName').nullable();
        table.string('description').nullable();
        table.string('icon').nullable();
        table.string('type').notNullable();
        table.integer('defaultMaxConcurrency').nullable();
        table.boolean('supportsManualTrigger').nullable();
        table.boolean('supportsDynamicSwitch').nullable();
        table.text('params').nullable();
        table.text('applicableScenarios').nullable();
        table.text('runtimeParams').nullable();
        table.integer('effectiveSince').nullable();
        table.integer('createTime').notNullable();
        table.integer('updateTime').notNullable();
        table.index(['roomId', 'strategyId']);
      },
    });

    await this.create({
      name: this.modelHistoryKey,
      callback: (table) => {
        table.increments('id').primary();
        table.string('roomId').notNullable();
        table.string('fromStrategyId').nullable();
        table.string('fromStrategyName').nullable();
        table.string('toStrategyId').notNullable();
        table.string('toStrategyName').notNullable();
        table.string('switchMode').nullable();
        table.integer('changedAt').nullable();
        table.string('changedBy').nullable();
        table.text('reason').nullable();
        table.integer('createTime').notNullable();
        table.integer('updateTime').notNullable();
        table.index(['roomId', 'changedAt']);
      },
    });
  }

  /* 查询房间当前策略 */
  public async queryCurrentStrategy(roomId: string) {
    const result = await this.querySql<StrategySql>({
      name: this.modelKey as StoreStorageKey,
      where: ['roomId', roomId],
      pageSize: 1,
      page: 1,
      orderBy: ['effectiveSince', 'desc'],
    });
    return result.list[0] ?? null;
  }

  /* 创建或更新策略 */
  public async upsertStrategy(data: CreateStrategySql) {
    const existing = await this.queryCurrentStrategy(data.roomId);
    if (existing) {
      return await this.updateSql({
        name: this.modelKey as StoreStorageKey,
        data: {
          strategyId: data.strategyId,
          strategyName: data.strategyName,
          type: data.type,
          effectiveSince: data.effectiveSince,
          updateTime: data.updateTime,
        },
        id: existing.id,
      });
    }
    return await this.insertSql<CreateStrategySql>({ name: this.modelKey, data });
  }

  /* 创建变更历史记录 */
  public async createHistory(data: CreateHistorySql) {
    return await this.insertSql<CreateHistorySql>({ name: this.modelHistoryKey, data });
  }

  /* 查询变更历史 */
  public async queryHistory(roomId: string, page: number, pageSize: number) {
    return await this.querySql<StrategyHistorySql>({
      name: this.modelHistoryKey as StoreStorageKey,
      where: ['roomId', roomId],
      pageSize,
      page,
      orderBy: ['changedAt', 'desc'],
    });
  }
}

export const StrategyModel = new StrategyModelClass();
export type { StrategySql, StrategyHistorySql, CreateStrategySql, CreateHistorySql };
