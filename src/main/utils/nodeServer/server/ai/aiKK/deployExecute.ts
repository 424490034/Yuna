import { LogicFuncProps } from '../../../router';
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

  return deployResult;
}
