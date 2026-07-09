import { DeployService } from '../../nodeServer/server/ai/aiKK/services/deployService';

export class AIKKDeployFacade {
  /** 单例实例 */
  private static instance: AIKKDeployFacade;

  private constructor() {}

  /** 获取单例实例 */
  static getInstance(): AIKKDeployFacade {
    if (!AIKKDeployFacade.instance) {
      AIKKDeployFacade.instance = new AIKKDeployFacade();
    }
    return AIKKDeployFacade.instance;
  }

  /** 获取部署状态 */
  async getDeployStatus(): ReturnType<DeployService['getDeployStatus']> {
    return DeployService.getInstance().getDeployStatus();
  }

  /** 执行部署 */
  async deploy(options?: { force?: boolean }): ReturnType<DeployService['deploy']> {
    return DeployService.getInstance().deploy(options);
  }
}
