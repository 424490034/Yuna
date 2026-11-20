import type {
  EvalHostApprovalSnapshot,
  EvalHostRunResult,
  EvalHostService,
} from '../../evalHostServiceTypes';
import type { EvalCellOutput } from '../../evalTypes';

// 断言宿主运行成功并返回输出
export function requireHostOutput(result: EvalHostRunResult): EvalCellOutput {
  expect(result.status).toBe('ok');
  if (!result.output) {
    throw new Error(`cell ${result.cellId} 缺少输出`);
  }
  return result.output;
}

// 轮询等待首个待审批记录，超时后抛错
export async function waitForPendingApproval(
  service: EvalHostService,
): Promise<EvalHostApprovalSnapshot> {
  // 最大轮询次数
  const maxAttempts = 200;
  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    // 当前待审批记录快照
    const records = service.pendingApprovals();
    if (records.length > 0) {
      return records[0];
    }
    await new Promise<void>((resolve) => setTimeout(resolve, 10));
  }
  throw new Error('等待待审批记录超时');
}
