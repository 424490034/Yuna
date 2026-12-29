// info 诊断引擎路由映射
import { NodeIPCServerUrl } from '../../consts/router';
import {
  runDoctorHandler,
  getDoctorStateHandler,
  cancelDoctorHandler,
  fixDoctorHandler,
  exportDoctorReportHandler,
  exportDoctorBundleHandler,
} from '../../server/ai/doctor';
import {
  readPerfWatchdogRawSamplesHandler,
  readPerfWatchdogSnapshotHandler,
} from '../../server/ai/perfWatchdog';

export default {
  [NodeIPCServerUrl.DoctorRun]: runDoctorHandler,
  [NodeIPCServerUrl.DoctorState]: getDoctorStateHandler,
  [NodeIPCServerUrl.DoctorCancel]: cancelDoctorHandler,
  [NodeIPCServerUrl.DoctorFix]: fixDoctorHandler,
  [NodeIPCServerUrl.DoctorReport]: exportDoctorReportHandler,
  [NodeIPCServerUrl.DoctorExport]: exportDoctorBundleHandler,
  [NodeIPCServerUrl.DoctorPerfWatchdogSnapshot]: readPerfWatchdogSnapshotHandler,
  [NodeIPCServerUrl.DoctorPerfWatchdogSamples]: readPerfWatchdogRawSamplesHandler,
};
