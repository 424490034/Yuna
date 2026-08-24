import { StoreStorageKey } from '../../../../consts';
import { ListModel } from '../listModel';
import { AIControl } from '../../types/ai/controlType';

// info AI 全局配置默认字段值
const AICONTROL_DEFAULTS: AIControl = {
  apiKey: '',
  modelId: 'deepseek-v3.2',
  maxSteps: 15,
  aiUrl: 'https://api.deepseek.com',
  aiHelperUrl: '',
  aiHelperApiKey: '',
  modelProvider: 'openai',
  authProfileId: '',
  piProvider: 'openai',
  piModelId: '',
  piWorkspace: '',
  zhipuCodingPlan: false,
  imageModelId: 'gpt-4o-image-vip',
  videoModelId: 'sora-2',
  musicModelId: 'suno-v3',
};

// info 计算补齐默认字段后的完整 AI 配置
// info 仅补充缺失字段，已有键（含下载源设置等扩展配置）一律保留，防止 init 整体覆盖丢配置
export function mergeAIControlDefaults(config?: AIControl): AIControl {
  const merged: AIControl = { ...AICONTROL_DEFAULTS, ...config };

  if (merged.createTime === undefined) {
    merged.createTime = +new Date();
  }

  return merged;
}

/**
 * @deprecated AIControl 全局配置已废弃，请使用 OpenClaw Provider 配置。
 * 模型选择现在通过输入框选择模型 → 匹配 Provider Account → 解析 API 地址。
 * 此遗留配置仅作为 aiAssistantModelRef 未设置时的兜底回退。
 */
class AIControlModelClass extends ListModel {
  modelKey = StoreStorageKey.AIControlStore;

  constructor() {
    super();
    this.init();
  }

  // info 初始化AI全局配置
  public init() {
    const config = this.getAIControl();

    // info 计算补齐默认字段后的完整配置
    const merged = mergeAIControlDefaults(config);

    // info 仅当存在缺失字段时写回，已有键（含下载源设置等扩展配置）一律保留
    if (JSON.stringify(merged) !== JSON.stringify(config)) {
      this.updateAIControlStore({
        ...merged,
        updateTime: +new Date(),
      });
    }

    return;
  }

  // info 查询AI全局相关配置
  public query(): AIControl {
    return this.getAIControl() as AIControl;
  }

  // info 修改AI全局相关配置
  public update(data: Partial<AIControl>) {
    const config = this.getAIControl();

    const newConfig = {
      ...config,
      ...data,
      updateTime: +new Date(),
    } as AIControl;

    this.updateAIControlStore(newConfig);
  }

  //info 全量更新AI配置
  private updateAIControlStore(aiDatas: AIControl) {
    const { modelKey } = this;

    this.setStore<AIControl>(modelKey, aiDatas);
  }

  // info 获取所有AI配置
  private getAIControl(): AIControl {
    const { modelKey } = this;

    return this.getStore<AIControl>(modelKey) || ({} as AIControl);
  }
}

// info 默认导出单例模式
export const AIControlModel = new AIControlModelClass();
