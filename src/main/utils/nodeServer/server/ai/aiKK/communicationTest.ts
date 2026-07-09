import {
  getAIKKChatQueueService,
  getAIKKDiagnosticService,
} from '../../../../aiKK';
import type { LogicFuncProps } from '../../../router';
import type {
  AIKKCommunicationTestRequest,
  AIKKCommunicationTestResponse,
  AIKKCommunicationTestResult,
  AIKKCommunicationTestSource,
  AIKKDiagnosticSnapshot,
} from '../../../../aiKK';

/** 通信测试请求类型 */
type CommunicationTestProps = LogicFuncProps<
  AIKKCommunicationTestResponse,
  AIKKCommunicationTestRequest
>;

/** 通信测试来源 */
const COMMUNICATION_TEST_SOURCE: AIKKCommunicationTestSource = 'settings-test';

/** 获取诊断快照 */
async function getDiagnosticSnapshot(): Promise<AIKKDiagnosticSnapshot> {
  try {
    return await getAIKKDiagnosticService().getStatus();
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error);
    return getAIKKDiagnosticService().getFallbackStatus(errorMessage);
  }
}

/** 构建通信测试响应数据 */
function buildCommunicationTestResult(
  snapshot: AIKKDiagnosticSnapshot,
  value: Pick<AIKKCommunicationTestResult, 'reply' | 'emotion' | 'elapsedMs' | 'requestId'>,
): AIKKCommunicationTestResult {
  return {
    ...value,
    source: COMMUNICATION_TEST_SOURCE,
    agent: snapshot.agent,
    gateway: snapshot.gateway,
    queue: snapshot.queue,
  };
}

/** 测试 aiKK 与 OpenClaw 通信 */
export default async function (
  requestData: CommunicationTestProps,
): Promise<AIKKCommunicationTestResponse> {
  const {
    requestBody: { body },
  } = requestData;

  try {
    const result = await getAIKKChatQueueService().enqueue({
      message: body.message,
      source: COMMUNICATION_TEST_SOURCE,
    });
    const snapshot = await getDiagnosticSnapshot();
    return {
      success: true,
      data: buildCommunicationTestResult(snapshot, {
        reply: result.reply,
        emotion: result.emotion,
        elapsedMs: result.elapsedMs,
        requestId: result.requestId,
      }),
    };
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error);
    const snapshot = await getDiagnosticSnapshot();
    return {
      success: false,
      data: buildCommunicationTestResult(snapshot, {
        reply: null,
        emotion: null,
        elapsedMs: null,
        requestId: null,
      }),
      error: errorMessage,
    };
  }
}
