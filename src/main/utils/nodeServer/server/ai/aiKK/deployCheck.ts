import { LogicFuncProps } from '../../../router';
import { DeployService } from './services/deployService';
import type { DeployStatus } from '../../../types/ai/aikkTypes';

/** 检查 aiKK 部署状态请求参数 */
type DeployCheckProps = LogicFuncProps<DeployStatus, void>;

/**
 * 检查 aiKK 部署状态
 * 返回当前部署状态、已部署时间、已生成的文件列表等信息
 */
export default async function (_requestData: DeployCheckProps) {
  const service = DeployService.getInstance();
  return service.getDeployStatus();
}
