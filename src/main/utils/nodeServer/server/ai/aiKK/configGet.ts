import { LogicFuncProps } from '../../../router';
import type { AIKKConfig } from '../../../types/ai/aikkTypes';
import { ConfigService } from './services/configService';

/** 获取 aiKK 配置 */
export default async function (_requestData: LogicFuncProps<AIKKConfig, void>) {
  const configService = ConfigService.getInstance();
  return configService.getConfig();
}
