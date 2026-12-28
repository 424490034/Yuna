// info MCP Server 配置 SQLite 持久层
// info 继承 ListModel，与其他 Store 类模式一致
import { StoreStorageKey } from '../../../../consts';
import { ListModel } from '../listModel';
import type { BuiltinSeedRow } from '../../../aiRuntime/mcp/builtins/types';
// info 复用 types.ts 的统一定义,消除双份定义(TD-L4-009)
export type {
  McpServerConfig,
  McpTransportType,
  CreateMcpServerParams,
  UpdateMcpServerParams,
  McpServerInstallSource,
} from '../../../aiRuntime/mcp/types';
import type {
  McpServerConfig,
  McpTransportType,
  CreateMcpServerParams,
} from '../../../aiRuntime/mcp/types';
// info 插件 MCP 贡献合并（getAll/getById 读取层追加插件托管 server，所有消费方自然生效）
// info import PluginManagerService 同时触发运行态 Provider 注册（roots/overrides）
import {
  collectPluginMcpServerConfigs,
  type PluginStoreMcpServerConfig,
} from '../../../aiRuntime/ide/plugins/pluginRuntimeService';
import { getUserPluginsRoot } from '../../../aiRuntime/ide/plugins/PluginManagerService';
import {
  discoverWorkspaceMcpServerConfigs,
  getRegisteredWorkspaceMcpConfig,
  mergeWorkspaceMcpConfigs,
  registerWorkspaceMcpConfigs,
} from '../../../aiRuntime/mcp/workspaceEffectiveMcp';

/** 判断 server id 是否为插件托管贡献（plugin-mcp: 前缀约定） */
function isPluginManagedServerId(serverId: string): boolean {
  return serverId.startsWith('plugin-mcp:');
}

// info MCP Server 配置记录（持久化行）
interface McpServerRow {
  // info 自增主键
  id: number;
  // info 唯一标识（uuid v4 或内置确定性 id）
  serverId: string;
  // info 用户可读名称
  name: string;
  // info 传输类型
  transport: McpTransportType;
  // info stdio 专用：可执行命令
  command: string | null;
  // info stdio 专用：命令参数（JSON 文本）
  args: string | null;
  // info stdio 专用：环境变量（JSON 文本）
  env: string | null;
  // info sse/streamableHttp 专用：基础 URL
  baseUrl: string | null;
  // info sse/streamableHttp 专用：请求头（JSON 文本）
  headers: string | null;
  // info 启动时自动连接
  autoStart: number;
  // info 自动批准工具白名单（JSON 文本）
  autoApproveTools: string | null;
  // info 被禁用的工具名列表（JSON 文本）
  disabledTools: string | null;
  // info 被禁用自动批准的工具名列表（JSON 文本）
  disabledAutoApproveTools: string | null;
  // info 是否已信任（stdio Server 安全门控）
  isTrusted: number;
  // info 排序权重
  sortOrder: number;
  // info 启用状态
  isActive: number;
  // info 是否共享给 OpenClaw
  shareWithOpenclaw: number;
  // info 连接超时（毫秒）
  timeout: number | null;
  // info 是否为长时运行 server（0/1，启用进度重置超时 + 10 分钟总超时）
  longRunning: number;
  // info 是否为内置 server（0/1）
  isBuiltin: number;
  // info 内置 server 稳定标识
  builtinId: string | null;
  // info server 来源(builtin/manual/imported/unknown)
  source: string | null;
  // info 创建时间戳
  createTime: number;
  // info 更新时间戳
  updateTime: number;
  // info 工具定义持久化缓存（JSON：版本+配置hash+保存时间+工具数组）
  toolsCache: string | null;
}

// info MCP Server 存储类
class McpServerStoreClass extends ListModel {
  // info 主表 key
  modelKey = StoreStorageKey.McpServerStore;

  constructor() {
    super();
    this.registerSqlCreate(async () => {
      await this.init();
      const seedRows = await loadBuiltinSeedRows();
      await this.ensureBuiltinServers(seedRows);
    });
  }

  // info 初始化建表(含 isBuiltin/builtinId 列,老库经 columns 自动迁移)
  private async init(): Promise<void> {
    await this.create({
      name: this.modelKey,
      callback: (table) => {
        table.increments('id').primary();
        table.string('serverId').notNullable().unique();
        table.string('name').notNullable();
        table.string('transport').notNullable().defaultTo('stdio');
        table.string('command').nullable();
        table.text('args').nullable();
        table.text('env').nullable();
        table.string('baseUrl').nullable();
        table.text('headers').nullable();
        table.integer('autoStart').notNullable().defaultTo(0);
        table.text('autoApproveTools').nullable();
        table.text('disabledTools').nullable();
        table.text('disabledAutoApproveTools').nullable();
        table.integer('isTrusted').notNullable().defaultTo(0);
        table.integer('sortOrder').notNullable().defaultTo(0);
        table.integer('isActive').notNullable().defaultTo(1);
        table.integer('shareWithOpenclaw').notNullable().defaultTo(1);
        table.integer('timeout').nullable();
        table.integer('longRunning').notNullable().defaultTo(0);
        table.integer('isBuiltin').notNullable().defaultTo(0);
        table.string('builtinId').nullable();
        table.string('source').nullable();
        table.integer('createTime').nullable();
        table.integer('updateTime').nullable();
        table.text('toolsCache').nullable();
      },
      // info 老库迁移:表已存在时自动补 isBuiltin/builtinId/source 列
      columns: [
        {
          name: this.modelKey,
          columnName: 'isBuiltin',
          type: 'integer',
          definition: (table) => {
            table.integer('isBuiltin').notNullable().defaultTo(0);
          },
        },
        {
          name: this.modelKey,
          columnName: 'builtinId',
          type: 'string',
          definition: (table) => {
            table.string('builtinId').nullable();
          },
        },
        {
          name: this.modelKey,
          columnName: 'source',
          type: 'string',
          definition: (table) => {
            table.string('source').nullable();
          },
        },
        {
          name: this.modelKey,
          columnName: 'disabledTools',
          type: 'text',
          definition: (table) => {
            table.text('disabledTools').nullable();
          },
        },
        {
          name: this.modelKey,
          columnName: 'disabledAutoApproveTools',
          type: 'text',
          definition: (table) => {
            table.text('disabledAutoApproveTools').nullable();
          },
        },
        {
          name: this.modelKey,
          columnName: 'isTrusted',
          type: 'integer',
          definition: (table) => {
            table.integer('isTrusted').notNullable().defaultTo(0);
          },
        },
        {
          name: this.modelKey,
          columnName: 'sortOrder',
          type: 'integer',
          definition: (table) => {
            table.integer('sortOrder').notNullable().defaultTo(0);
          },
        },
        {
          name: this.modelKey,
          columnName: 'longRunning',
          type: 'integer',
          definition: (table) => {
            table.integer('longRunning').notNullable().defaultTo(0);
          },
        },
        {
          name: this.modelKey,
          columnName: 'toolsCache',
          type: 'text',
          definition: (table) => {
            table.text('toolsCache').nullable();
          },
        },
      ],
    });
  }

  // info 行 → 前端配置对象
  private rowToConfig(row: McpServerRow): McpServerConfig {
    return {
      id: row.serverId,
      name: row.name,
      transport: row.transport,
      command: row.command || undefined,
      args: row.args ? safeJsonParse<string[]>(row.args) : undefined,
      env: row.env ? safeJsonParse<Record<string, string>>(row.env) : undefined,
      baseUrl: row.baseUrl || undefined,
      headers: row.headers ? safeJsonParse<Record<string, string>>(row.headers) : undefined,
      autoStart: row.autoStart === 1,
      autoApproveTools: (row.autoApproveTools ? safeJsonParse<string[]>(row.autoApproveTools) : undefined) ?? [],
      disabledTools: (row.disabledTools ? safeJsonParse<string[]>(row.disabledTools) : undefined) ?? [],
      disabledAutoApproveTools: (row.disabledAutoApproveTools ? safeJsonParse<string[]>(row.disabledAutoApproveTools) : undefined) ?? [],
      isTrusted: row.isTrusted === 1,
      sortOrder: row.sortOrder ?? 0,
      isActive: row.isActive === 1,
      shareWithOpenclaw: row.shareWithOpenclaw === 1,
      timeout: row.timeout || undefined,
      longRunning: row.longRunning === 1,
      isBuiltin: row.isBuiltin === 1,
      builtinId: row.builtinId || undefined,
      source: (row.source || undefined) as import('../../../aiRuntime/mcp/types').McpServerInstallSource | undefined,
      createdAt: row.createTime,
      updatedAt: row.updateTime,
    };
  }

  // info 获取所有 server 配置（SQLite 持久行 + 插件贡献 + 指定工作区的直连发现条目）
  // info 传 workspaceRoot 时按窗口/线程工作区解析；缺省仅返回已保存配置与用户级插件贡献
  async getAll(workspaceRoot?: string | null): Promise<McpServerConfig[]> {
    const result = await this.querySql<McpServerRow>({
      name: this.modelKey,
      orderBy: ['sortOrder', 'asc'],
      page: 1,
      pageSize: 10000,
    });
    // info 旧导入制遗留的 workspace 行不再作为全局配置返回：工作区 MCP 一律由直连发现按根供给
    const storedServers = result.list
      .map((row) => this.rowToConfig(row))
      .filter((config) => config.source !== 'workspace');
    const pluginServers = await this.getPluginContributedConfigs(workspaceRoot ?? null);
    const savedConfigs = [...storedServers, ...pluginServers];
    let workspaceConfigs: McpServerConfig[] = [];
    if (workspaceRoot && workspaceRoot.trim()) {
      try {
        workspaceConfigs = await discoverWorkspaceMcpServerConfigs(workspaceRoot);
      } catch {
        workspaceConfigs = [];
      }
    }
    // info 运行态按 id 解析：插件贡献（当前工作区）与工作区发现条目登记到进程内注册表
    registerWorkspaceMcpConfigs([...pluginServers, ...workspaceConfigs]);
    return mergeWorkspaceMcpConfigs(savedConfigs, workspaceConfigs);
  }

  // info 读取插件贡献的 MCP server（已应用 override 门控与缓存；失败降级为空列表）
  private async getPluginContributedConfigs(
    workspaceRoot: string | null = null,
  ): Promise<PluginStoreMcpServerConfig[]> {
    try {
      // info 触发用户根/overrides Provider（幂等）
      void getUserPluginsRoot();
      return await collectPluginMcpServerConfigs(workspaceRoot);
    } catch {
      return [];
    }
  }

  // info 获取单个 server 配置（SQLite 未命中时回落插件贡献）
  async getById(serverId: string, workspaceRoot?: string | null): Promise<McpServerConfig | null> {
    const result = await this.querySql<McpServerRow>({
      name: this.modelKey,
      where: ['serverId', serverId],
      page: 1,
      pageSize: 1,
    });
    if (result.list.length > 0) {
      return this.rowToConfig(result.list[0]);
    }
    // info 工作区直连发现/插件贡献的运行时登记优先于落库查询
    const registered = getRegisteredWorkspaceMcpConfig(serverId);
    if (registered) {
      return registered;
    }
    if (isPluginManagedServerId(serverId)) {
      const pluginServers = await this.getPluginContributedConfigs(workspaceRoot ?? null);
      return pluginServers.find((s) => s.id === serverId) ?? null;
    }
    return null;
  }

  // info 创建 server 配置
  async createConfig(params: CreateMcpServerParams): Promise<McpServerConfig> {
    const now = +new Date();
    // info 普通 server 使用随机 id
    const serverId = this.getId();
    const data = {
      serverId,
      name: params.name,
      transport: params.transport,
      command: params.command || null,
      args: params.args ? JSON.stringify(params.args) : null,
      env: params.env ? JSON.stringify(params.env) : null,
      baseUrl: params.baseUrl || null,
      headers: params.headers ? JSON.stringify(params.headers) : null,
      autoStart: params.autoStart ? 1 : 0,
      // info autoApproveTools 缺省为空数组，避免 undefined.length 抛错退化为 500
      autoApproveTools: (params.autoApproveTools ?? []).length > 0 ? JSON.stringify(params.autoApproveTools ?? []) : null,
      disabledTools: params.disabledTools && params.disabledTools.length > 0 ? JSON.stringify(params.disabledTools) : null,
      disabledAutoApproveTools: params.disabledAutoApproveTools && params.disabledAutoApproveTools.length > 0 ? JSON.stringify(params.disabledAutoApproveTools) : null,
      isTrusted: params.isTrusted ? 1 : 0,
      sortOrder: params.sortOrder ?? 0,
      isActive: params.isActive !== false ? 1 : 0,
      shareWithOpenclaw: params.shareWithOpenclaw !== false ? 1 : 0,
      timeout: params.timeout || null,
      longRunning: params.longRunning ? 1 : 0,
      isBuiltin: params.isBuiltin ? 1 : 0,
      builtinId: params.builtinId || null,
      source: params.source || null,
      createTime: now,
      updateTime: now,
    };

    await this.insertSql({ name: this.modelKey, data });

    return {
      ...params,
      id: serverId,
      createdAt: now,
      updatedAt: now,
    };
  }

  // info 读取工具定义持久化缓存原始载荷（解析校验由调用方完成）
  async getToolsCacheRaw(serverId: string): Promise<string | null> {
    const result = await this.querySql<Pick<McpServerRow, 'toolsCache'>>({
      name: this.modelKey,
      where: ['serverId', serverId],
      page: 1,
      pageSize: 1,
    });
    return result.list[0]?.toolsCache ?? null;
  }

  // info 写入工具定义持久化缓存（raw 为 null 时清除）
  async saveToolsCacheRaw(serverId: string, raw: string | null): Promise<void> {
    await this.updateSql({
      name: this.modelKey,
      where: ['serverId', serverId],
      data: { toolsCache: raw },
    });
  }

  // info 更新 server 配置
  async updateConfig(serverId: string, patch: Partial<CreateMcpServerParams>): Promise<void> {
    // info 内置 server 纵深防御：禁止修改核心字段
    // info 插件托管 server 纵深防御：配置由插件清单只读提供，启停走 pluginMcpOverrides
    const existing = await this.getById(serverId);
    if (existing?.isBuiltin || isPluginManagedServerId(serverId)) {
      throw new Error(existing?.isBuiltin ? '内置 server 不可修改' : '插件托管 server 不可修改');
    }

    const now = +new Date();
    const data: Record<string, unknown> = { updateTime: now };

    if (patch.name !== undefined) data.name = patch.name;
    if (patch.transport !== undefined) data.transport = patch.transport;
    if (patch.command !== undefined) data.command = patch.command || null;
    if (patch.args !== undefined) data.args = patch.args.length > 0 ? JSON.stringify(patch.args) : null;
    if (patch.env !== undefined) data.env = patch.env && Object.keys(patch.env).length > 0 ? JSON.stringify(patch.env) : null;
    if (patch.baseUrl !== undefined) data.baseUrl = patch.baseUrl || null;
    if (patch.headers !== undefined) data.headers = patch.headers && Object.keys(patch.headers).length > 0 ? JSON.stringify(patch.headers) : null;
    if (patch.autoStart !== undefined) data.autoStart = patch.autoStart ? 1 : 0;
    if (patch.autoApproveTools !== undefined) data.autoApproveTools = patch.autoApproveTools.length > 0 ? JSON.stringify(patch.autoApproveTools) : null;
    if (patch.disabledTools !== undefined) data.disabledTools = patch.disabledTools.length > 0 ? JSON.stringify(patch.disabledTools) : null;
    if (patch.disabledAutoApproveTools !== undefined) data.disabledAutoApproveTools = patch.disabledAutoApproveTools.length > 0 ? JSON.stringify(patch.disabledAutoApproveTools) : null;
    if (patch.isTrusted !== undefined) data.isTrusted = patch.isTrusted ? 1 : 0;
    if (patch.sortOrder !== undefined) data.sortOrder = patch.sortOrder;
    if (patch.isActive !== undefined) data.isActive = patch.isActive ? 1 : 0;
    if (patch.shareWithOpenclaw !== undefined) data.shareWithOpenclaw = patch.shareWithOpenclaw ? 1 : 0;
    if (patch.timeout !== undefined) data.timeout = patch.timeout || null;
    if (patch.longRunning !== undefined) data.longRunning = patch.longRunning ? 1 : 0;

    await this.updateSql({
      name: this.modelKey,
      where: ['serverId', serverId],
      data,
    });
  }

  // info 删除 server 配置
  async deleteConfig(serverId: string): Promise<void> {
    // info 内置 server 纵深防御：禁止删除
    // info 插件托管 server 纵深防御：随插件卸载自动消失，不在此删除
    const existing = await this.getById(serverId);
    if (existing?.isBuiltin || isPluginManagedServerId(serverId)) {
      throw new Error(existing?.isBuiltin ? '内置 server 不可删除' : '插件托管 server 不可删除');
    }

    await this.deleteSql({
      name: this.modelKey,
      where: ['serverId', serverId],
    });
  }

  // info 幂等写入内置 server 配置（与 roleModel.ensureBuiltinTemplates 一致）
  // info 仅当 builtinId 不存在时插入，使用确定性 serverId，保证 seed 幂等
  // info 修复:builtinId 已存在但 name/serverId 与 seed 不一致时更新(修复旧版内置 server 存量残留)
  async ensureBuiltinServers(defs: BuiltinSeedRow[]): Promise<string[]> {
    const existing = await this.getAll();
    const seedServerIds = new Set<string>(defs.map((def) => def.serverId));
    const seedBuiltinIds = new Set<string>(defs.map((def) => def.builtinId));
    // info 存量内置行索引：builtinId 为主键，serverId 为兜底键（覆盖 yuna-tools 等历史 builtinId 漂移行）
    const builtinRows = existing.filter((s) => s.isBuiltin);
    const existingByBuiltinId = new Map(
      builtinRows.map((s) => [s.builtinId, s] as const),
    );
    const existingByServerId = new Map(
      builtinRows.map((s) => [s.id, s] as const),
    );
    const added: string[] = [];
    const updated: string[] = [];
    const now = +new Date();

    for (const def of defs) {
      // info 优先按 builtinId 匹配，未命中再按确定性 serverId 兜底（历史行 builtinId 可能为旧值）
      const current = existingByBuiltinId.get(def.builtinId) ?? existingByServerId.get(def.serverId);
      if (!current) {
        // info builtinId 不存在:插入新行
        const data = {
          serverId: def.serverId,
          name: def.name,
          transport: 'inMemory' as McpTransportType,
          command: null,
          args: null,
          env: null,
          baseUrl: null,
          headers: null,
          // info 内置 server 默认自动连接(autoStart 缺省视为 true,显式 false 才不注册)
          autoStart: def.autoStart === undefined ? 1 : def.autoStart ? 1 : 0,
          autoApproveTools: def.autoApproveTools.length > 0 ? JSON.stringify(def.autoApproveTools) : null,
          disabledTools: null,
          disabledAutoApproveTools: null,
          isTrusted: 1, // info 内置 server 默认信任
          sortOrder: 0,
          isActive: 1,
          shareWithOpenclaw: 1,
          timeout: null,
          isBuiltin: 1,
          builtinId: def.builtinId,
          source: 'builtin',
          createTime: now,
          updateTime: now,
        };

        try {
          await this.insertSql({ name: this.modelKey, data });
          added.push(def.builtinId);
        } catch (err) {
          // info 唯一约束冲突(serverId 重复)忽略,保证启动幂等不阻塞
          const msg = err instanceof Error ? err.message : String(err);
          if (/unique|constraint|duplicate|SQLITE_CONSTRAINT/i.test(msg)) {
            continue;
          }
          // info 其他错误(磁盘满/表锁等)记录但不阻塞启动
          // eslint-disable-next-line no-console
          console.error(`[McpServerStore] 内置 server 插入失败 ${def.builtinId}: ${msg}`);
        }
        continue;
      }

      // info builtinId 已存在:校验 name/serverId/autoStart 是否与 seed 一致,不一致则修复
      // info 场景:旧版内置 server 名称与现名(yuna-tools)不一致,需迁移存量数据
      // info 场景:browser 等未实现控制器的内置 server 需同步为不注册(autoStart=0)
      // info 仅更新 name、serverId 与 autoStart,保留 builtinId 与用户自定义字段(autoApproveTools 等)
      // info 存量修复:autoStart 缺省视为 true,显式 false 才不注册(避免 undefined 误判为 true)
      const expectedAutoStart = def.autoStart === undefined ? 1 : def.autoStart ? 1 : 0;
      if (
        current.name !== def.name ||
        current.id !== def.serverId ||
        current.autoStart !== (expectedAutoStart === 1)
      ) {
        try {
          await this.updateSql({
            name: this.modelKey,
            where: ['serverId', current.id],
            data: {
              name: def.name,
              serverId: def.serverId,
              autoStart: expectedAutoStart,
              updateTime: now,
            },
          });
          updated.push(def.builtinId);
        } catch (err) {
          // info 更新失败(如新 serverId 唯一约束冲突)记录但不阻塞
          // eslint-disable-next-line no-console
          console.error(`[McpServerStore] 内置 server 更新失败 ${def.builtinId}: ${String(err)}`);
        }
      }
    }

    // info 废弃内置行物理删除：builtinId 与 serverId 均已不在当前 seed 的行没有工厂与连接路径，
    // info 内置保护又禁止手动连接/删除，只会以「未创建且不可连接」永久占据活跃名单逐轮告警
    // info（如 brave-search/dify-knowledge/didi-mcp 等已下线内置 server）。
    // info 保留规则（确定性清单推导，基于 seed 参数）：builtinId 命中 seed 即保留，
    // info 覆盖 yuna-tools 等历史 builtinId 与现值不一致的行；serverId 命中 seed 确定性 id 也保留，
    // info 覆盖 builtinId 丢失/漂移的存量行；非 builtin. 前缀确定性 id 的内置行视为废弃候选。
    // info seed 加载失败（defs 为空）时跳过，防误删全部内置行
    if (defs.length > 0) {
      for (const row of existing) {
        // info 非内置行（用户自建/导入）不参与清理
        if (!row.isBuiltin) {
          continue;
        }
        // info builtinId 命中当前 seed：正常行保留
        if (row.builtinId && seedBuiltinIds.has(row.builtinId)) {
          continue;
        }
        // info serverId 命中 seed 确定性 id：历史 builtinId 漂移行保留
        if (seedServerIds.has(row.id)) {
          continue;
        }
        try {
          await this.deleteSql({ name: this.modelKey, where: ['serverId', row.id] });
          // eslint-disable-next-line no-console
          console.info(
            `[McpServerStore] 已删除废弃内置 server: ${row.name} (${row.builtinId ?? '<无 builtinId>'})`,
          );
        } catch (err) {
          // eslint-disable-next-line no-console
          console.error(
            `[McpServerStore] 废弃内置 server 删除失败 ${row.name}: ${err instanceof Error ? err.message : String(err)}`,
          );
        }
      }
    }

    if (updated.length > 0) {
      // eslint-disable-next-line no-console
      console.info(`[McpServerStore] 已修复 ${updated.length} 个内置 server 名称: ${updated.join(', ')}`);
    }

    return added;
  }

  // info 批量更新排序（基于有序 ID 列表，按顺序分配 sortOrder）
  async reorderServers(orderedIds: string[]): Promise<void> {
    const now = +new Date();
    for (let i = 0; i < orderedIds.length; i++) {
      await this.updateSql({
        name: this.modelKey,
        where: ['serverId', orderedIds[i]],
        data: { sortOrder: i, updateTime: now },
      });
    }
  }
}

// info 安全 JSON 解析（失败回退 undefined 由调用方缺省语义兜底——
// 旧实现回退 [] 会让对象型字段（env/headers）解析失败时变成数组，下游展开成索引 key）
function safeJsonParse<T>(raw: string): T | undefined {
  try {
    return JSON.parse(raw) as T;
  } catch {
    return undefined;
  }
}

// info 内置 server seed 数据（纯数据,从 seed.ts 导入,零工厂依赖）
// info seed.ts 不引入 server 工厂,避免 store 初始化阶段加载 turndown/undici 等重依赖
const BUILTIN_SEED_ROWS: BuiltinSeedRow[] = [];

// info 加载内置 seed（延迟加载，避免模块初始化循环）
async function loadBuiltinSeedRows(): Promise<BuiltinSeedRow[]> {
  if (BUILTIN_SEED_ROWS.length > 0) {
    return BUILTIN_SEED_ROWS;
  }
  try {
    const { BUILTIN_SEED } = await import('../../../aiRuntime/mcp/builtins/seed');
    BUILTIN_SEED_ROWS.push(...BUILTIN_SEED);
  } catch {
    // info 加载失败不阻塞
  }
  return BUILTIN_SEED_ROWS;
}

// info 全局单例
export const McpServerStore = new McpServerStoreClass();
