// src/main/utils/nodeServer/router/ai/binaryPreference.ts
// info 二进制偏好存储路由映射
import { NodeIPCServerUrl } from '../../consts/router';
import {
  queryBinaryPreferenceHandler,
  editBinaryPreferenceHandler,
  resetBinaryPreferenceHandler,
  getBinaryToolSnapshotsHandler,
  addBinaryCustomToolHandler,
  removeBinaryCustomToolHandler,
  getBinaryToolDependentsHandler,
} from '../../server/ai/binaryPreference';

export default {
  [NodeIPCServerUrl.BinaryPreferenceQuery]: queryBinaryPreferenceHandler,
  [NodeIPCServerUrl.BinaryPreferenceEdit]: editBinaryPreferenceHandler,
  [NodeIPCServerUrl.BinaryPreferenceReset]: resetBinaryPreferenceHandler,
  [NodeIPCServerUrl.BinaryToolSnapshots]: getBinaryToolSnapshotsHandler,
  [NodeIPCServerUrl.BinaryCustomToolAdd]: addBinaryCustomToolHandler,
  [NodeIPCServerUrl.BinaryCustomToolRemove]: removeBinaryCustomToolHandler,
  [NodeIPCServerUrl.BinaryToolDependents]: getBinaryToolDependentsHandler,
};
