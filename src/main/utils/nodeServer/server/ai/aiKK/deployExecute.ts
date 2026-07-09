import { LogicFuncProps } from '../../../router';
import { getGatewayManager } from '../../openclaw/instance';
import { DeployService } from './services/deployService';
import type { DeployResult } from '../../../types/ai/aikkTypes';

/** 执行部署请求参数 */
interface DeployExecuteRequest {
  /** 是否强制重新部署 */
  force?: boolean;
}

/** 执行部署 Props 类型 */
type DeployExecuteProps = LogicFuncProps<DeployResult, DeployExecuteRequest>;

/**
 * 执行 aiKK 部署
 * 支持强制重新部署（force: true）
 */
export default async function (requestData: DeployExecuteProps) {
  const {
    requestBody: { body },
  } = requestData;

  const service = DeployService.getInstance();
  const deployResult = await service.deploy({ force: body.force });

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
      /** Gateway reload 失败不影响部署结果 */
    }
  }

  return deployResult;
}
