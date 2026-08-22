// info 编码 CLI SQLite 持久层
// info 单行模式（id=1）存储 CodeCliConfigs per-tool map，兼容旧 tools[] 结构迁移

import { StoreStorageKey } from '../../../../consts';
import { ListModel } from '../listModel';
import type {
  CliToolConfig,
  CodeCliConfigs,
  CodeCliStoreConfig,
  CodeCliToolState,
  InstallStatus,
} from '../../../../../shared/types/codeCli';

// info 数据库行结构
interface CodeCliConfigRow {
  id: number;
  config: string;
  createTime: number;
  updateTime: number;
}

// info 空配置：所有工具未安装
export function createEmptyConfigs(): CodeCliConfigs {
  return {};
}

// info 旧状态 → 新安装状态映射
function mapLegacyStatus(status: CliToolConfig['status']): InstallStatus {
  if (status === 'installed') {
    return 'installed';
  }
  if (status === 'updating') {
    return 'installing';
  }
  return 'not-installed';
}

// info 旧结构 → 新结构迁移（纯函数，便于单测）
export function migrateLegacyConfig(legacy: CodeCliStoreConfig): CodeCliConfigs {
  const configs: CodeCliConfigs = {};
  for (const tool of legacy.tools ?? []) {
    const providers: Record<string, { modelId: string | null }> = {};
    if (tool.providerId) {
      providers[tool.providerId] = { modelId: tool.modelId ?? null };
    }
    const state: CodeCliToolState = {
      providers,
      current: tool.providerId ?? null,
      version: tool.version,
      installStatus: mapLegacyStatus(tool.status),
    };
    configs[tool.id as keyof CodeCliConfigs] = state;
  }
  return configs;
}

// info 判断是否为旧结构（含 tools 数组）
export function isLegacyConfigShape(raw: unknown): raw is CodeCliStoreConfig {
  if (typeof raw !== 'object' || raw === null) {
    return false;
  }
  const candidate = raw as { tools?: unknown };
  return Array.isArray(candidate.tools);
}

// info 校验 parse 结果是否为合法的 per-tool map（顶层对象 + 各 toolId 值为对象）
function isValidConfigsShape(raw: unknown): raw is CodeCliConfigs {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return false;
  }
  return Object.values(raw).every(
    (state) =>
      typeof state === 'object' && state !== null && !Array.isArray(state),
  );
}

/**
 * 编码 CLI 配置 SQLite 存储（降级为一次性兼容读）
 * 业务读写已全部迁移至 BinaryPreferenceStore（Task 4.3）
 * 本类仅保留 getConfigs 作为迁移源（migrateFromCodeCliStoreIfNeeded）
 * saveConfigs 仅供 getConfigs 内部 legacy 自改写与测试种子数据使用
 */
class CodeCliStoreClass extends ListModel {
  modelKey = StoreStorageKey.CodeCliStore;

  // info store 级写队列：串行化 legacy 迁移回写等读-改-写序列，防止与并发写交叉覆盖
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

  /** 获取配置（兼容迁移旧结构并回写） */
  async getConfigs(): Promise<CodeCliConfigs> {
    const result = await this.querySql<CodeCliConfigRow>({
      name: this.modelKey,
      where: ['id', 1],
      page: 1,
      pageSize: 1,
    });
    if (result.list.length === 0) {
      return createEmptyConfigs();
    }
    let raw: unknown;
    try {
      raw = JSON.parse(result.list[0].config);
    } catch {
      // info 磁盘数据损坏时返回空配置，避免 getConfigs 崩溃阻塞后续写回自愈
      return createEmptyConfigs();
    }
    if (isLegacyConfigShape(raw)) {
      const migrated = migrateLegacyConfig(raw);
      // info 迁移回写纳入 store 写队列，避免与并发迁移/写操作交叉覆盖
      await this.enqueueWrite(() => this.saveConfigs(migrated));
      return migrated;
    }
    if (!isValidConfigsShape(raw)) {
      // info parse 成功但结构非法（数组/字符串/字段类型错误）：按损坏路径返回空配置，避免前端崩溃
      return createEmptyConfigs();
    }
    return raw as CodeCliConfigs;
  }

  /** 保存配置（单条 upsert：INSERT ... ON CONFLICT(id) DO UPDATE，消除读-改-写竞态） */
  async saveConfigs(configs: CodeCliConfigs): Promise<void> {
    const now = +new Date();
    const configJson = JSON.stringify(configs);
    await this.transaction(async (trx) => {
      await trx<CodeCliConfigRow>(this.modelKey)
        .insert({ id: 1, config: configJson, createTime: now, updateTime: now })
        .onConflict('id')
        .merge({ config: configJson, updateTime: now });
    });
  }
}

export const CodeCliStore = new CodeCliStoreClass();
