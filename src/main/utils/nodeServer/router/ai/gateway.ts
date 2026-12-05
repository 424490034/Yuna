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
import {
  localModelGatewayListHandler,
  localModelGatewayCreateHandler,
  localModelGatewayUpdateHandler,
  localModelGatewayRemoveHandler,
  localModelGatewayStartHandler,
  localModelGatewayStopHandler,
  localModelGatewayResetProviderHandler,
} from '../../server/ai/localModelGateway';

export default {
  [NodeIPCServerUrl.GatewayApiKeyList]: apiKeyList,
  [NodeIPCServerUrl.GatewayApiKeyCreate]: apiKeyCreate,
  [NodeIPCServerUrl.GatewayApiKeyRevoke]: apiKeyRevoke,
  [NodeIPCServerUrl.GatewayModelAliasList]: modelAliasList,
  [NodeIPCServerUrl.GatewayModelAliasUpsert]: modelAliasUpsert,
  [NodeIPCServerUrl.GatewayModelAliasDelete]: modelAliasDelete,
  [NodeIPCServerUrl.GatewayUsageQuery]: usageQuery,
  // info 本地模型网关管理路由
  [NodeIPCServerUrl.LocalModelGatewayList]: localModelGatewayListHandler,
  [NodeIPCServerUrl.LocalModelGatewayCreate]: localModelGatewayCreateHandler,
  [NodeIPCServerUrl.LocalModelGatewayUpdate]: localModelGatewayUpdateHandler,
  [NodeIPCServerUrl.LocalModelGatewayRemove]: localModelGatewayRemoveHandler,
  [NodeIPCServerUrl.LocalModelGatewayStart]: localModelGatewayStartHandler,
  [NodeIPCServerUrl.LocalModelGatewayStop]: localModelGatewayStopHandler,
  [NodeIPCServerUrl.LocalModelGatewayResetProvider]:
    localModelGatewayResetProviderHandler,
};
