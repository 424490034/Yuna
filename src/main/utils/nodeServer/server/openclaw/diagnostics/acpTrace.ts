/**
 * 诊断 ACP 链路追踪接口
 * 渲染侧上报 trace 条目与查询快照，与主进程 acp-trace 服务保持一致
 */
import type { LogicFuncProps } from '../../../router';
import type { AcpTraceRecordPayload } from '../../../../openclaw/shared/host-api/contract';
import { getAcpTraceSnapshot, recordRendererAcpTrace } from '../../../../openclaw/services/acp/acp-trace';

/** 渲染侧上报一条 ACP trace 条目 */
export async function record({ requestBody }: LogicFuncProps<Record<string, unknown>, unknown>) {
  const payload = (requestBody.body || requestBody) as AcpTraceRecordPayload;
  return recordRendererAcpTrace(payload);
}

/** 查询当前 ACP trace 快照 */
export async function snapshot(): Promise<ReturnType<typeof getAcpTraceSnapshot>> {
  return getAcpTraceSnapshot();
}

export default record;