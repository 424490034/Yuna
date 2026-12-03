// src/main/utils/nodeServer/store/ai/binaryPreference.ts
// info 二进制工具偏好存储（独立 SQLite ListModel，承载 customTools / toolStates）
// info 不用废弃的 AIControlModel；仿 OpenClawSettings 的 query/edit/reset + 写队列串行化
import { StoreStorageKey } from '../../../../consts';
import { ListModel } from '../listModel';
import { CodeCliStore } from './codeCli';
import type { CustomToolDefinition } from '../../../../../shared/types/binary';
import type { CodeCliAcpAdapterState, CodeCliToolState } from '../../../../../shared/types/codeCli';

// info 数据库行结构（单行 id=1 存 JSON）
interface BinaryPreferenceRow {
  id: number;
  config: string;
  createTime: number;
  updateTime: number;
}

// info 存储整体结构
export interface BinaryPreferenceData {
  customTools: CustomToolDefinition[];
  toolStates: Record<string, CodeCliToolState>;
}

// info 空数据兜底
function createEmptyData(): BinaryPreferenceData {
  return { customTools: [], toolStates: {} };
}

// info 合并 per-tool ACP 接入开关（纯函数，便于单测）
// info 目标工具状态缺失时新建最小条目（not-installed 兜底，不阻塞开关写入）
export function mergeAcpEnabled(
  toolStates: Record<string, CodeCliToolState>,
  name: string,
  enabled: boolean,
): Record<string, CodeCliToolState> {
  const existing = toolStates[name];
  const base: CodeCliToolState = existing ?? {
    providers: {},
    current: null,
    installStatus: 'not-installed',
  };
  return { ...toolStates, [name]: { ...base, acpEnabled: enabled } };
}

// info 合并 per-tool ACP adapter 状态（纯函数，避免与 acpEnabled 写交叉覆盖）
export function mergeAcpAdapterState(
  toolStates: Record<string, CodeCliToolState>,
  name: string,
  adapter: CodeCliAcpAdapterState,
): Record<string, CodeCliToolState> {
  const existing = toolStates[name];
  const base: CodeCliToolState = existing ?? {
    providers: {},
    current: null,
    installStatus: 'not-installed',
  };
  return { ...toolStates, [name]: { ...base, acpAdapter: adapter } };
}

// info 校验 parse 结果（顶层对象 + 字段类型），非法返回 null
function parseData(raw: unknown): BinaryPreferenceData | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null;
  const candidate = raw as Partial<BinaryPreferenceData>;
  if (!Array.isArray(candidate.customTools)) return null;
  if (typeof candidate.toolStates !== 'object' || candidate.toolStates === null || Array.isArray(candidate.toolStates)) {
    return null;
  }
  return {
    customTools: candidate.customTools,
    toolStates: candidate.toolStates as Record<string, CodeCliToolState>,
  };
}

// info store 级写队列：串行化读-改-写序列
class BinaryPreferenceStoreClass extends ListModel {
  modelKey = StoreStorageKey.BinaryPreferenceStore;

  private writeQueue: Promise<unknown> = Promise.resolve();

  private enqueueWrite<T>(task: () => Promise<T>): Promise<T> {
    const run = this.writeQueue.then(task, task);
    this.writeQueue = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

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
        table.text('config').notNullable();
        table.integer('createTime').nullable();
        table.integer('updateTime').nullable();
      },
    });
  }

  // info 读取全量数据（损坏/非法兜底为空数据，不阻塞后续写回自愈）
  async query(): Promise<BinaryPreferenceData> {
    const result = await this.querySql<BinaryPreferenceRow>({
      name: this.modelKey,
      where: ['id', 1],
      page: 1,
      pageSize: 1,
    });
    if (result.list.length === 0) return createEmptyData();
    try {
      const raw: unknown = JSON.parse(result.list[0].config);
      const parsed = parseData(raw);
      return parsed ?? createEmptyData();
    } catch {
      return createEmptyData();
    }
  }

  // info 全量覆盖写入（单条 upsert）
  async save(data: BinaryPreferenceData): Promise<void> {
    const now = +new Date();
    const configJson = JSON.stringify(data);
    await this.transaction(async (trx) => {
      await trx<BinaryPreferenceRow>(this.modelKey)
        .insert({ id: 1, config: configJson, createTime: now, updateTime: now })
        .onConflict('id')
        .merge({ config: configJson, updateTime: now });
    });
  }

  // info 读自定义工具
  async getCustomTools(): Promise<CustomToolDefinition[]> {
    return (await this.query()).customTools;
  }

  // info 写自定义工具（整体覆盖）
  async setCustomTools(tools: CustomToolDefinition[]): Promise<void> {
    await this.enqueueWrite(async () => {
      const data = await this.query();
      await this.save({ ...data, customTools: tools });
    });
  }

  // info 读工具状态 map（前置幂等迁移：保证 getConfigHandler 等新读取路径可读到存量 CodeCliStore 数据；
  // info migrate 内部用 query 不走 getToolStates，无循环）
  async getToolStates(): Promise<Record<string, CodeCliToolState>> {
    await this.migrateFromCodeCliStoreIfNeeded();
    return (await this.query()).toolStates;
  }

  // info 写单工具状态（字段级合并）
  async setToolState(name: string, state: CodeCliToolState): Promise<void> {
    await this.enqueueWrite(async () => {
      const data = await this.query();
      await this.save({ ...data, toolStates: { ...data.toolStates, [name]: state } });
    });
  }

  // info 写单工具 ACP 接入开关（复用 mergeAcpEnabled 纯函数，走写队列防交叉覆盖）
  async setAcpEnabled(name: string, enabled: boolean): Promise<void> {
    await this.enqueueWrite(async () => {
      const data = await this.query();
      const toolStates = mergeAcpEnabled(data.toolStates, name, enabled);
      await this.save({ ...data, toolStates });
    });
  }

  // info 读单工具 ACP 接入开关（未写入过视为关闭）
  async getAcpEnabled(name: string): Promise<boolean> {
    const states = await this.getToolStates();
    return states[name]?.acpEnabled === true;
  }

  // info 写单工具 ACP adapter 状态（与 acpEnabled 同走写队列，字段级合并）
  async setAcpAdapterState(
    name: string,
    adapter: CodeCliAcpAdapterState,
  ): Promise<void> {
    await this.enqueueWrite(async () => {
      const data = await this.query();
      const toolStates = mergeAcpAdapterState(data.toolStates, name, adapter);
      await this.save({ ...data, toolStates });
    });
  }

  // info patch 编辑（只更新传入字段）
  async edit(patch: Partial<BinaryPreferenceData>): Promise<void> {
    await this.enqueueWrite(async () => {
      const data = await this.query();
      await this.save({
        customTools: patch.customTools ?? data.customTools,
        toolStates: patch.toolStates ?? data.toolStates,
      });
    });
  }

  // info 重置为默认空数据
  async reset(): Promise<void> {
    await this.enqueueWrite(async () => {
      await this.save(createEmptyData());
    });
  }

  // info 幂等迁移：仅当 binary.toolStates 为空时从 CodeCliStore 读取 CodeCliConfigs 写入并回写标记
  async migrateFromCodeCliStoreIfNeeded(): Promise<void> {
    await this.enqueueWrite(async () => {
      const data = await this.query();
      // info 已有数据（非空）则跳过，保证幂等
      if (Object.keys(data.toolStates).length > 0) return;
      let migrated = false;
      try {
        const configs = await CodeCliStore.getConfigs();
        const toolStates: Record<string, CodeCliToolState> = {};
        for (const [toolId, state] of Object.entries(configs)) {
          if (state) toolStates[toolId] = { ...state };
        }
        if (Object.keys(toolStates).length > 0) {
          await this.save({ customTools: data.customTools, toolStates });
          migrated = true;
        }
      } catch {
        // info 损坏兜底：读取失败不阻塞，保持空数据
      }
      // info 源为空/损坏时回写当前数据（计划约定行为，保持写路径一致）
      if (!migrated) {
        await this.save({ ...data, toolStates: data.toolStates });
      }
    });
  }
}

export const BinaryPreferenceStore = new BinaryPreferenceStoreClass();
