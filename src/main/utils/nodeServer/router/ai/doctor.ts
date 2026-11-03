// info 诊断引擎路由映射
import { NodeIPCServerUrl } from '../../consts/router';
import {
  runDoctorHandler,
  getDoctorStateHandler,
  cancelDoctorHandler,
  fixDoctorHandler,
} from '../../server/ai/doctor';

export default {
  [NodeIPCServerUrl.DoctorRun]: runDoctorHandler,
  [NodeIPCServerUrl.DoctorState]: getDoctorStateHandler,
  [NodeIPCServerUrl.DoctorCancel]: cancelDoctorHandler,
  [NodeIPCServerUrl.DoctorFix]: fixDoctorHandler,
};
