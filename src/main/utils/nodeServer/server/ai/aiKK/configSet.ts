import { LogicFuncProps } from '../../../router';
import type { AIKKConfig } from '../../../types/ai/aikkTypes';
import { ConfigService } from './services/configService';
import { DeployService } from './services/deployService';

export type AIKKConfigSetRequest = Partial<AIKKConfig>;

type AIKKConfigSetProps = LogicFuncProps<AIKKConfig, AIKKConfigSetRequest>;

/** 设置 aiKK 配置 */
export default async function (requestData: AIKKConfigSetProps) {
  const {
    requestBody: { body },
  } = requestData;

  const configService = ConfigService.getInstance();
  const newConfig = configService.setConfig(body);

  /** 配置变更后自动重新部署到 Agent 工作目录（force: true 确保文件跟随配置更新） */
  try {
    const deployService = DeployService.getInstance();
    await deployService.deploy({ force: true });
  } catch {
    /* 部署失败不阻塞配置保存，用户可稍后手动重新部署 */
  }

  return newConfig;
}
