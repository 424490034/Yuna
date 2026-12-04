// info 编码 CLI ACP 握手能力缓存存储：单行 JSON 持久化 per-CLI 握手快照
// info 供渲染层在连接前渲染能力（模式/模型/配置项/可用命令），冷启动免等待握手

import { StoreStorageKey } from '../../../../consts';
import { ListModel } from '../listModel';
import { mergeHandshake } from '../../../codeCliAcp/catalog';
import type { AcpHandshakeSnapshot } from '../../../codeCliAcp/catalog';

// info 数据库行结构（单行 id=1 存 JSON）
interface AcpHandshakeRow {
  // info 主键（固定 1）
  id: number;
  // info JSON 载荷
  config: string;
  // info 创建时间
  createTime: number;
  // info 更新时间
  updateTime: number;
}

// info 能力目录（cliId → 握手快照）
export type AcpHandshakeCatalog = Record<string, AcpHandshakeSnapshot>;

// info 解析并校验目录（非法返回空对象）
function parseCatalog(raw: unknown): AcpHandshakeCatalog {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return {};
  }
  const out: AcpHandshakeCatalog = {};
  for (const [cliId, snapshot] of Object.entries(raw)) {
    if (typeof snapshot === 'object' && snapshot !== null && !Array.isArray(snapshot)) {
      out[cliId] = snapshot as AcpHandshakeSnapshot;
    }
  }
  return out;
}

// info 合并快照增量（后者覆盖同名字段；configOptions 按 id 合并）
function mergeSnapshot(base: AcpHandshakeSnapshot, partial: AcpHandshakeSnapshot): AcpHandshakeSnapshot {
  return mergeHandshake(base, partial);
}

// info ACP 握手能力缓存存储（SQLite ListModel，单行 JSON）
class AcpHandshakeCatalogStoreClass extends ListModel {
  // info 存储键
  modelKey = StoreStorageKey.AcpHandshakeCatalogStore;

  // info store 级写队列：串行化读-改-写序列
  private writeQueue: Promise<unknown> = Promise.resolve();

  // info 入队一次写任务（串行执行，错误不阻断后续）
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

  // info 建表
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

  // info 读取能力目录（无行/损坏返回空；表缺失时先补建自愈）
  async getCatalog(): Promise<AcpHandshakeCatalog> {
    // info 自愈兜底：本 store 注册晚于 DB connect 时建表任务可能未执行，读取前确保表存在
    if (!(await this.isHaveTable(this.modelKey))) {
      await this.init();
    }
    const result = await this.querySql<AcpHandshakeRow>({
      name: this.modelKey,
      where: ['id', 1],
      page: 1,
      pageSize: 1,
    });
    if (result.list.length === 0) {
      return {};
    }
    try {
      return parseCatalog(JSON.parse(result.list[0].config));
    } catch {
      // info 磁盘数据损坏：返回空目录，避免阻塞后续写回自愈
      return {};
    }
  }

  // info 合并写入单个 CLI 的快照增量（读-改-写串行化）
  async saveCliSnapshot(cliId: string, partial: AcpHandshakeSnapshot): Promise<void> {
    await this.enqueueWrite(async () => {
      const current = await this.getCatalog();
      const merged = mergeSnapshot(current[cliId] ?? {}, partial);
      await this.saveCatalog({ ...current, [cliId]: merged });
    });
  }

  // info 覆盖写入整份目录（单行 upsert，消除读-改-写竞态）
  async saveCatalog(catalog: AcpHandshakeCatalog): Promise<void> {
    const now = +new Date();
    const json = JSON.stringify(catalog);
    await this.transaction(async (trx) => {
      await trx<AcpHandshakeRow>(this.modelKey)
        .insert({ id: 1, config: json, createTime: now, updateTime: now })
        .onConflict('id')
        .merge({ config: json, updateTime: now });
    });
  }
}

// info 单例
export const AcpHandshakeCatalogStore = new AcpHandshakeCatalogStoreClass();
