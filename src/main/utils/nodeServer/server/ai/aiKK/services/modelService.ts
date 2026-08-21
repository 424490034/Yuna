import { AIKKEventBroadcastService } from '../../../../../aiKK/services/AIKKEventBroadcastService';
import { getGatewayManager } from '../../../openclaw/instance';
import {
  mutateOpenClawConfig,
  readOpenClawConfigSnapshot,
} from '../../../../../openclaw/gateway/config-delivery';
import type { ModelInfo, ModelSwitchResult } from '../../../../types/ai/aikkTypes';

/** 模型切换服务 - 单例模式，负责与 Gateway 通信进行模型切换和查询 */
export class ModelSwitchService {
  /** 单例实例 */
  private static instance: ModelSwitchService;
  /** 当前模型 */
  private currentModel: ModelInfo | null = null;
  /** 可用模型列表 */
  private modelList: ModelInfo[] = [];

  /** 私有构造函数，禁止外部实例化 */
  private constructor() {}

  /** 获取单例实例 */
  static getInstance(): ModelSwitchService {
    if (!ModelSwitchService.instance) {
      ModelSwitchService.instance = new ModelSwitchService();
    }
    return ModelSwitchService.instance;
  }

  /** 获取当前模型 */
  async getCurrent(): Promise<ModelSwitchResult> {
    try {
      /** 获取 Gateway 管理器 */
      const manager = getGatewayManager();
      /** 检查 Gateway 连接状态 */
      if (!manager.isConnected()) {
        return { success: false, model: null, error: 'Gateway 未连接' };
      }
      /** 从配置读取默认模型引用 */
      const { config } = await readOpenClawConfigSnapshot();
      const primary = this.getPrimaryModelRef(config);
      /** 未设置默认模型时返回错误 */
      if (!primary) {
        return { success: false, model: null, error: '未设置默认模型' };
      }
      /** 从模型列表匹配当前模型 */
      const model = await this.resolveModelByRef(primary);
      /** 缓存当前模型 */
      this.currentModel = model;
      return { success: true, model, error: null };
    } catch (error) {
      /** 提取错误信息 */
      const errorMessage = error instanceof Error ? error.message : String(error);
      return { success: false, model: null, error: errorMessage };
    }
  }

  /** 切换到指定模型 */
  async switchTo(modelId: string): Promise<ModelSwitchResult> {
    try {
      /** 获取 Gateway 管理器 */
      const manager = getGatewayManager();
      /** 检查 Gateway 连接状态 */
      if (!manager.isConnected()) {
        return { success: false, model: null, error: 'Gateway 未连接' };
      }
      /** 校验模型 ID 非空 */
      if (!modelId) {
        return { success: false, model: null, error: '模型 ID 不能为空' };
      }
      /** 解析目标模型的 provider/model 引用 */
      const modelRef = this.resolveModelRef(modelId);
      /** 写入配置默认模型 */
      await mutateOpenClawConfig((config) => {
        const agents = (config.agents || {}) as Record<string, unknown>;
        const defaults = (agents.defaults || {}) as Record<string, unknown>;
        const modelConfig =
          defaults.model && typeof defaults.model === 'object'
            ? (defaults.model as Record<string, unknown>)
            : {};
        modelConfig.primary = modelRef;
        defaults.model = modelConfig;
        agents.defaults = defaults;
        config.agents = agents;
      });
      /** 刷新模型列表缓存 */
      await this.list();
      /** 解析目标模型信息 */
      const model = await this.resolveModelByRef(modelRef);
      /** 缓存当前模型 */
      this.currentModel = model;
      /** 通知渲染进程模型变更 */
      this.notifyModelChanged(model);
      return { success: true, model, error: null };
    } catch (error) {
      /** 提取错误信息 */
      const errorMessage = error instanceof Error ? error.message : String(error);
      return { success: false, model: null, error: errorMessage };
    }
  }

  /** 切换到下一个模型 */
  async next(): Promise<ModelSwitchResult> {
    try {
      /** 如果模型列表为空，先获取列表 */
      if (this.modelList.length === 0) {
        await this.list();
      }
      /** 如果模型列表仍为空，返回错误 */
      if (this.modelList.length === 0) {
        return { success: false, model: null, error: '没有可用模型' };
      }
      /** 查找当前模型索引 */
      const currentIndex = this.modelList.findIndex(
        (m) => m.id === this.currentModel?.id,
      );
      /** 计算下一个模型索引（循环） */
      const nextIndex = (currentIndex + 1) % this.modelList.length;
      /** 获取下一个模型 */
      const nextModel = this.modelList[nextIndex];
      /** 切换到下一个模型 */
      return this.switchTo(nextModel.id);
    } catch (error) {
      /** 提取错误信息 */
      const errorMessage = error instanceof Error ? error.message : String(error);
      return { success: false, model: null, error: errorMessage };
    }
  }

  /** 获取模型列表 */
  async list(): Promise<{ success: boolean; models: ModelInfo[]; error: string | null }> {
    try {
      /** 获取 Gateway 管理器 */
      const manager = getGatewayManager();
      /** 检查 Gateway 连接状态 */
      if (!manager.isConnected()) {
        return { success: false, models: [], error: 'Gateway 未连接' };
      }
      /** 调用 RPC 获取模型列表 */
      const result = await manager.rpc('models.list', {});
      /** 解析模型列表 */
      const models = this.parseModelList(result);
      /** 缓存模型列表 */
      this.modelList = models;
      return { success: true, models, error: null };
    } catch (error) {
      /** 提取错误信息 */
      const errorMessage = error instanceof Error ? error.message : String(error);
      return { success: false, models: [], error: errorMessage };
    }
  }

  /** 从配置中读取默认模型引用 */
  private getPrimaryModelRef(config: Record<string, unknown>): string | undefined {
    /** 解析 agents.defaults.model 配置 */
    const agents = config.agents as Record<string, unknown> | undefined;
    const defaults = agents?.defaults as Record<string, unknown> | undefined;
    const modelConfig = defaults?.model as Record<string, unknown> | undefined;
    /** 返回 primary 字段 */
    return typeof modelConfig?.primary === 'string' ? modelConfig.primary : undefined;
  }

  /** 将模型 ID 规范化为 provider/model 引用 */
  private resolveModelRef(modelId: string): string {
    /** 已含 provider 前缀时直接返回 */
    if (modelId.includes('/')) return modelId;
    /** 从模型列表查找匹配项并拼接 provider 前缀 */
    const item = this.modelList.find((m) => m.id === modelId);
    if (item && item.provider && item.provider !== 'unknown') {
      return `${item.provider}/${modelId}`;
    }
    return modelId;
  }

  /** 根据模型引用从列表匹配模型信息，未匹配时构造最小信息 */
  private async resolveModelByRef(ref: string): Promise<ModelInfo> {
    /** 模型列表为空时先加载 */
    if (this.modelList.length === 0) {
      await this.list();
    }
    /** 拆分 provider 与裸模型 ID */
    const slash = ref.indexOf('/');
    const provider = slash > 0 ? ref.slice(0, slash) : '';
    const bareId = slash > 0 ? ref.slice(slash + 1) : ref;
    /** 优先精确匹配 provider + id */
    const found = this.modelList.find(
      (m) => m.provider === provider && m.id === bareId,
    );
    if (found) return found;
    /** 兜底匹配裸 id */
    const byBare = this.modelList.find((m) => m.id === bareId);
    if (byBare) return byBare;
    /** 构造最小模型信息 */
    return {
      id: ref,
      shortName: bareId || ref,
      icon: (bareId || ref).substring(0, 2).toUpperCase(),
      color: '#888',
      provider: provider || 'unknown',
    };
  }

  /** 解析模型信息 */
  private parseModelInfo(data: unknown): ModelInfo {
    /** 检查数据有效性 */
    if (!data || typeof data !== 'object') {
      return { id: 'unknown', shortName: '??', icon: '??', color: '#888', provider: 'unknown' };
    }
    /** 将数据转为对象 */
    const obj = data as Record<string, unknown>;
    return {
      id: String(obj.id ?? obj.modelId ?? 'unknown'),
      shortName: String(obj.shortName ?? obj.name ?? '??'),
      icon: String(obj.icon ?? obj.shortName ?? '??').substring(0, 2).toUpperCase(),
      color: String(obj.color ?? '#888'),
      provider: String(obj.provider ?? 'unknown'),
    };
  }

  /** 解析模型列表 */
  private parseModelList(data: unknown): ModelInfo[] {
    /** 如果数据是数组，直接映射解析 */
    if (Array.isArray(data)) {
      return data.map((item) => this.parseModelInfo(item));
    }
    /** 如果数据是对象，尝试从 models 或 data 字段提取 */
    if (data && typeof data === 'object') {
      const obj = data as Record<string, unknown>;
      /** 尝试从 models 字段提取 */
      if (Array.isArray(obj.models)) {
        return obj.models.map((item: unknown) => this.parseModelInfo(item));
      }
      /** 尝试从 data 字段提取 */
      if (Array.isArray(obj.data)) {
        return obj.data.map((item: unknown) => this.parseModelInfo(item));
      }
    }
    return [];
  }

  /** 推送模型变更到渲染进程 */
  private notifyModelChanged(model: ModelInfo): void {
    AIKKEventBroadcastService.getInstance().broadcast('aikk-model-changed', { model });
  }
}
