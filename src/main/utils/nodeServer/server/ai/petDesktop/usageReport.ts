import { LogicFuncProps } from '../../../router';
import { pushUsageReport } from '../../../../petDesktop/petIdeEventBridge';
import type { PetUsageReportPayload } from '../../../../petDesktop/petIdeEventBridge';

type PetDesktopUsageReportProps = LogicFuncProps<
  PetUsageReportPayload,
  undefined
>;

/** 用量报表即时构建（右键看板打开时刷新；挂载拉取共用同一构建器） */
export default async (_requestData: PetDesktopUsageReportProps) => {
  // info 复用事件桥构建器并同步推送窗口事件（打开中看板实时刷新）
  pushUsageReport();
  return null;
};
