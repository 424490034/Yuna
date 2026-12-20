// info 本地 LLM 管理路由映射
import { NodeIPCServerUrl } from '../../consts/router';
import {
  localLlmClearModuleHandler,
  localLlmDistributionListHandler,
  localLlmInstallModuleHandler,
  localLlmLoadInstanceHandler,
  localLlmLogTailHandler,
  localLlmGatewayRequestLogHandler,
  localLlmDiscoverModelsHandler,
  localLlmDiscoverFilesHandler,
  localLlmDiscoverDownloadHandler,
  localLlmDiscoverDownloadStatusHandler,
  localLlmDiscoverDownloadCancelHandler,
  localLlmModelsEstimateHandler,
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
  [NodeIPCServerUrl.LocalLlmModelsEstimate]: localLlmModelsEstimateHandler,
  [NodeIPCServerUrl.LocalLlmLoadInstance]: localLlmLoadInstanceHandler,
  [NodeIPCServerUrl.LocalLlmUnloadInstance]: localLlmUnloadInstanceHandler,
  [NodeIPCServerUrl.LocalLlmDistributionList]: localLlmDistributionListHandler,
  [NodeIPCServerUrl.LocalLlmInstallModule]: localLlmInstallModuleHandler,
  [NodeIPCServerUrl.LocalLlmLogTail]: localLlmLogTailHandler,
  [NodeIPCServerUrl.LocalLlmGatewayRequestLog]: localLlmGatewayRequestLogHandler,
  [NodeIPCServerUrl.LocalLlmDiscoverModels]: localLlmDiscoverModelsHandler,
  [NodeIPCServerUrl.LocalLlmDiscoverFiles]: localLlmDiscoverFilesHandler,
  [NodeIPCServerUrl.LocalLlmDiscoverDownload]: localLlmDiscoverDownloadHandler,
  [NodeIPCServerUrl.LocalLlmDiscoverDownloadStatus]: localLlmDiscoverDownloadStatusHandler,
  [NodeIPCServerUrl.LocalLlmDiscoverDownloadCancel]: localLlmDiscoverDownloadCancelHandler,
};
