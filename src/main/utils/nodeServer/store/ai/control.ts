import { StoreStorageKey } from '../../../../consts';
import { ListModel } from '../listModel';
import { AIControl } from '../../types/ai/controlType';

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

    // info 不存在默认数据 默认生成
    if (!config || !config.apiKey) {
      const initData: AIControl = {
        apiKey: '',
        modelId: 'deepseek-v3.2',
        maxSteps: 15,
        createTime: +new Date(),
        aiUrl: 'https://api.deepseek.com',
        aiHelperUrl: '',
        aiHelperApiKey: '',
        modelProvider: 'openai',
        authProfileId: '',
        piProvider: 'openai',
        piModelId: '',
        piWorkspace: '',
        zhipuCodingPlan: false,
        imageModelId: '',
        videoModelId: '',
        musicModelId: '',
      };

      this.updateAIControlStore(initData);
    } else {
      // info 检查对应参数是否存在
      const defaults: AIControl = {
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

      let needsUpdate = false;
      const newConfig = { ...config };

      if (!newConfig.apiKey) {
        newConfig.apiKey = defaults.apiKey;
        needsUpdate = true;
      }
      if (!newConfig.modelId) {
        newConfig.modelId = defaults.modelId;
        needsUpdate = true;
      }
      if (newConfig.maxSteps === undefined) {
        newConfig.maxSteps = defaults.maxSteps;
        needsUpdate = true;
      }

      if (newConfig.aiUrl === undefined) {
        newConfig.aiUrl = defaults.aiUrl;
        needsUpdate = true;
      }

      if (newConfig.aiHelperUrl === undefined) {
        newConfig.aiHelperUrl = defaults.aiHelperUrl;
        needsUpdate = true;
      }

      if (newConfig.aiHelperApiKey === undefined) {
        newConfig.aiHelperApiKey = defaults.aiHelperApiKey;
        needsUpdate = true;
      }

      if (newConfig.modelProvider === undefined) {
        newConfig.modelProvider = defaults.modelProvider;
        needsUpdate = true;
      }

      if (newConfig.authProfileId === undefined) {
        newConfig.authProfileId = defaults.authProfileId;
        needsUpdate = true;
      }
      if (newConfig.piProvider === undefined) {
        newConfig.piProvider = defaults.piProvider;
        needsUpdate = true;
      }
      if (newConfig.piModelId === undefined) {
        newConfig.piModelId = defaults.piModelId;
        needsUpdate = true;
      }
      if (newConfig.piWorkspace === undefined) {
        newConfig.piWorkspace = defaults.piWorkspace;
        needsUpdate = true;
      }
      if (newConfig.zhipuCodingPlan === undefined) {
        newConfig.zhipuCodingPlan = defaults.zhipuCodingPlan;
        needsUpdate = true;
      }

      if (newConfig.imageModelId === undefined) {
        newConfig.imageModelId = defaults.imageModelId;
        needsUpdate = true;
      }

      if (newConfig.videoModelId === undefined) {
        newConfig.videoModelId = defaults.videoModelId;
        needsUpdate = true;
      }

      if (newConfig.musicModelId === undefined) {
        newConfig.musicModelId = defaults.musicModelId;
        needsUpdate = true;
      }

      if (needsUpdate) {
        this.updateAIControlStore({
          ...newConfig,
          updateTime: +new Date(),
        });
      }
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
