// info API 网关管理路由映射
import { NodeIPCServerUrl } from '../../consts/router';
import {
  apiKeyList,
  apiKeyCreate,
  apiKeyRevoke,
  modelAliasList,
  modelAliasUpsert,
  modelAliasDelete,
  usageQuery,
} from '../../server/gateway';

export default {
  [NodeIPCServerUrl.GatewayApiKeyList]: apiKeyList,
  [NodeIPCServerUrl.GatewayApiKeyCreate]: apiKeyCreate,
  [NodeIPCServerUrl.GatewayApiKeyRevoke]: apiKeyRevoke,
  [NodeIPCServerUrl.GatewayModelAliasList]: modelAliasList,
  [NodeIPCServerUrl.GatewayModelAliasUpsert]: modelAliasUpsert,
  [NodeIPCServerUrl.GatewayModelAliasDelete]: modelAliasDelete,
  [NodeIPCServerUrl.GatewayUsageQuery]: usageQuery,
};