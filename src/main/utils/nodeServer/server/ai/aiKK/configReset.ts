import { LogicFuncProps } from '../../../router';
import type { AIKKConfig } from '../../../types/ai/aikkTypes';
import { ConfigService } from './services/configService';

/** 重置 aiKK 配置 */
export default async function (_requestData: LogicFuncProps<AIKKConfig, void>) {
  const configService = ConfigService.getInstance();
  return configService.resetConfig();
}
