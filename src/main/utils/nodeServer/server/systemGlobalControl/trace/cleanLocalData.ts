// info 清空本地 trace 数据（内存 + 磁盘文件）
// info 供 renderer trace viewer 「清空」按钮调用
import { LogicFuncProps } from '../../../router';
import { getNodeTraceService } from '../../../../aiRuntime/observability';

// info 无入参，返回成功标识
export type CleanTraceDataResponse = 'success';

type CleanTraceDataProps = LogicFuncProps<CleanTraceDataResponse, void>;

export default async function (_requestData: CleanTraceDataProps) {
  // info 通过 NodeTraceService 委托方法清空（内存 store + 磁盘 trace 目录）
  // info 不直接持有 TraceStorageService 实例，遵循接口隔离原则
  await getNodeTraceService().cleanLocalData();

  return 'success';
}
