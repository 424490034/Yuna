// info 诊断报告/诊断包导出前端 API（统一走 nodeServer POST 通道）
import { NodeIPCServerUrl } from '../vendor/renderer/packages/ide/src/consts/request';
import { useRequest } from '../vendor/renderer/packages/ide/src/hooks/useRequest';
import type {
  DoctorBundleExportResult,
  DoctorReportExportResult,
} from '../vendor/shared/types/doctor';

// info 导出脱敏报告文本（可复制）
export const useDoctorReport = () =>
  useRequest<{ data: DoctorReportExportResult }, { runId?: string }>(
    {
      url: NodeIPCServerUrl.DoctorReport,
      method: 'post',
    },
    { manual: true },
  );

// info 导出诊断包（tar.gz 落盘）
export const useDoctorExport = () =>
  useRequest<{ data: DoctorBundleExportResult }, { runId?: string }>(
    {
      url: NodeIPCServerUrl.DoctorExport,
      method: 'post',
    },
    { manual: true },
  );
