// info 编码 CLI SQLite 持久层
import { StoreStorageKey } from '../../../../consts';
import { ListModel } from '../listModel';

// 编码 CLI 工具配置
export interface CliToolConfig {
  id: string;
  name: string;
  description: string;
  status: 'installed' | 'not-installed' | 'updating';
  version?: string;
  provider: string;
  providerId?: string;
  modelId?: string;
  enabled: boolean;
  path?: string;
  parameters?: string;
}

// 编码 CLI 全局配置
export interface CodeCliStoreConfig {
  tools: CliToolConfig[];
  globalProvider: string;
}

// 数据库行结构
interface CodeCliConfigRow {
  id: number;
  config: string;
  createTime: number;
  updateTime: number;
}

const DEFAULT_TOOLS: CliToolConfig[] = [
  { id: 'claude-code', name: 'Claude Code', description: 'Anthropic 官方编码助手', status: 'not-installed', provider: 'anthropic', enabled: true },
  { id: 'codex-cli', name: 'Codex CLI', description: 'OpenAI 编码助手', status: 'not-installed', provider: 'openai', enabled: false },
  { id: 'opencode', name: 'OpenCode', description: '开源编码助手', status: 'not-installed', provider: 'custom', enabled: false },
];

const DEFAULT_CONFIG: CodeCliStoreConfig = {
  tools: DEFAULT_TOOLS,
  globalProvider: 'anthropic',
};

/**
 * 编码 CLI 配置 SQLite 存储
 * 使用单行模式（id=1）存储整个配置对象
 */
class CodeCliStoreClass extends ListModel {
  modelKey = StoreStorageKey.CodeCliStore;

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

  /** 获取配置 */
  async getConfig(): Promise<CodeCliStoreConfig> {
    const result = await this.querySql<CodeCliConfigRow>({
      name: this.modelKey,
      where: ['id', 1],
      page: 1,
      pageSize: 1,
    });
    if (result.list.length === 0) {
      return { ...DEFAULT_CONFIG, tools: DEFAULT_CONFIG.tools.map((t) => ({ ...t })) };
    }
    return JSON.parse(result.list[0].config) as CodeCliStoreConfig;
  }

  /** 保存配置 */
  async saveConfig(config: CodeCliStoreConfig): Promise<void> {
    const now = +new Date();
    const configJson = JSON.stringify(config);

    const existing = await this.querySql<CodeCliConfigRow>({
      name: this.modelKey,
      where: ['id', 1],
      page: 1,
      pageSize: 1,
    });

    if (existing.list.length === 0) {
      await this.insertSql({
        name: this.modelKey,
        data: { id: 1, config: configJson, createTime: now, updateTime: now },
      });
    } else {
      await this.updateSql({
        name: this.modelKey,
        where: ['id', 1],
        data: { config: configJson, updateTime: now },
      });
    }
  }
}

export const CodeCliStore = new CodeCliStoreClass();