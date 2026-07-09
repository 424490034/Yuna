import { LogicFuncProps } from '../../../router';
import type { AIKKConfig } from '../../../types/ai/aikkTypes';
import { ConfigService } from './services/configService';
import { DeployService } from './services/deployService';
import { getGatewayManager } from '../../openclaw/instance';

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
    const deployResult = await deployService.deploy({ force: true });

    /** 部署成功后触发 Gateway reload，让 Agent 加载最新人设文件 */
    if (deployResult.success) {
      try {
        const manager = getGatewayManager();
        if (manager.isConnected()) {
          manager.debouncedReload(1000);
        } else {
          /** Gateway 未连接时，监听连接成功后补 reload */
          manager.once('status', (status: { state: string }) => {
            if (status.state === 'running') {
              manager.debouncedReload(1000);
            }
          });
        }
      } catch {
        /* Gateway reload 失败不阻塞配置保存 */
      }
    }
  } catch {
    /* 部署失败不阻塞配置保存，用户可稍后手动重新部署 */
  }

  return newConfig;
}
