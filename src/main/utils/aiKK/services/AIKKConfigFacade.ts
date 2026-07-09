import type {
  AIKKConfig,
  PersonalityPreset,
  WriteResult,
} from '../../nodeServer/types/ai/aikkTypes';
import { ConfigService } from '../../nodeServer/server/ai/aiKK/services/configService';
import { FileGenerator } from '../../nodeServer/server/ai/aiKK/services/fileGenerator';
import {
  getPersonalityOptions,
  getPersonalityTemplate,
} from '../../nodeServer/server/ai/aiKK/constants/personalityTemplates';
import type {
  PersonalityOption,
  PersonalityTemplate,
} from '../../nodeServer/server/ai/aiKK/constants/personalityTemplates';

export class AIKKConfigFacade {
  /** 单例实例 */
  private static instance: AIKKConfigFacade;

  private constructor() {}

  /** 获取单例实例 */
  static getInstance(): AIKKConfigFacade {
    if (!AIKKConfigFacade.instance) {
      AIKKConfigFacade.instance = new AIKKConfigFacade();
    }
    return AIKKConfigFacade.instance;
  }

  /** 获取配置 */
  getConfig(): AIKKConfig {
    return ConfigService.getInstance().getConfig();
  }

  /** 设置配置 */
  setConfig(config: Partial<AIKKConfig>): AIKKConfig {
    return ConfigService.getInstance().setConfig(config);
  }

  /** 重置配置 */
  resetConfig(): AIKKConfig {
    return ConfigService.getInstance().resetConfig();
  }

  /** 获取人格选项 */
  getPersonalityOptions(): PersonalityOption[] {
    return getPersonalityOptions();
  }

  /** 获取人格模板 */
  getPersonalityTemplate(preset: PersonalityPreset): PersonalityTemplate {
    return getPersonalityTemplate(preset);
  }

  /** 获取已存在的人设文件 */
  async getExistingFiles(targetDir?: string): Promise<string[]> {
    return FileGenerator.getExistingFiles(targetDir);
  }

  /** 生成人设文件 */
  async generateFiles(
    config: AIKKConfig,
    options?: { overwrite?: boolean; backup?: boolean },
  ): Promise<WriteResult> {
    return FileGenerator.writeFiles(config, options);
  }
}
