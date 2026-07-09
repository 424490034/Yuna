import { ModelSwitchService } from '../../nodeServer/server/ai/aiKK/services/modelService';

export class AIKKModelFacade {
  /** 单例实例 */
  private static instance: AIKKModelFacade;

  private constructor() {}

  /** 获取单例实例 */
  static getInstance(): AIKKModelFacade {
    if (!AIKKModelFacade.instance) {
      AIKKModelFacade.instance = new AIKKModelFacade();
    }
    return AIKKModelFacade.instance;
  }

  /** 获取当前模型 */
  async getCurrent(): ReturnType<ModelSwitchService['getCurrent']> {
    return ModelSwitchService.getInstance().getCurrent();
  }

  /** 切换到指定模型 */
  async switchTo(modelId: string): ReturnType<ModelSwitchService['switchTo']> {
    return ModelSwitchService.getInstance().switchTo(modelId);
  }

  /** 切换到下一个模型 */
  async next(): ReturnType<ModelSwitchService['next']> {
    return ModelSwitchService.getInstance().next();
  }

  /** 获取模型列表 */
  async list(): ReturnType<ModelSwitchService['list']> {
    return ModelSwitchService.getInstance().list();
  }
}
