// info 本地 LLM 管理路由映射
import { NodeIPCServerUrl } from '../../consts/router';
import {
  localLlmClearModuleHandler,
  localLlmLoadInstanceHandler,
  localLlmScanModelsHandler,
  localLlmSelectModuleHandler,
  localLlmSnapshotHandler,
  localLlmUnloadInstanceHandler,
} from '../../server/localLlm';

export default {
  [NodeIPCServerUrl.LocalLlmSnapshot]: localLlmSnapshotHandler,
  [NodeIPCServerUrl.LocalLlmSelectModule]: localLlmSelectModuleHandler,
  [NodeIPCServerUrl.LocalLlmClearModule]: localLlmClearModuleHandler,
  [NodeIPCServerUrl.LocalLlmScanModels]: localLlmScanModelsHandler,
  [NodeIPCServerUrl.LocalLlmLoadInstance]: localLlmLoadInstanceHandler,
  [NodeIPCServerUrl.LocalLlmUnloadInstance]: localLlmUnloadInstanceHandler,
};
