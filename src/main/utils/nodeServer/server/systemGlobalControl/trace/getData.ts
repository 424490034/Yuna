// info 查询指定 topic/trace 下的所有 span 数据
// info 供 renderer trace viewer 轮询展示（合并磁盘历史 + 内存实时）
import { z } from 'zod';
import { LogicFuncProps } from '../../../router';
import { fieldVerify } from '../../../utils/fieldVerify';
import { getNodeTraceService } from '../../../../aiRuntime/observability';
import type { SpanEntity } from '../../../../aiRuntime/observability';

export type GetTraceDataRequest = {
  // info 会话 ID
  topicId: string;
  // info 链路 ID
  traceId: string;
};

// info 响应：span 列表（合并历史 + 实时）
export type GetTraceDataResponse = SpanEntity[];

type GetTraceDataProps = LogicFuncProps<GetTraceDataResponse, GetTraceDataRequest>;

// info 字段校验 — topicId/traceId 必须是非空字符串
const fieldGetTraceData = z.object({
  topicId: z.string().min(1),
  traceId: z.string().min(1),
});

export default async function (requestData: GetTraceDataProps) {
  const {
    requestBody: { body },
  } = requestData;

  const verifyData = fieldVerify<GetTraceDataRequest>(fieldGetTraceData, body);

  // info 通过 NodeTraceService 委托方法查询（合并磁盘历史 + 内存实时数据）
  // info 不直接持有 TraceStorageService 实例，遵循接口隔离原则
  const spans = await getNodeTraceService().getSpans(verifyData.topicId, verifyData.traceId);

  return spans;
}
