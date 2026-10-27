/**
 * 门审批续跑思考落库集成测试（P1-17b）：
 * 恢复态门续跑经回放 reasoning 后序列化落库，assistant 消息必须带 thinking 字段；
 * 旧记录无 reasoning 时保持缺省。
 */

import './helpers/messagePortPolyfill';
// info mock 必须先于 chatRpc 引入
import './helpers/chatRpcMockEnv';

import chatRpc, { clearIdeChatStore, readChatSnapshotReadonly, readSnapshot } from '../chatRpc';
import {
  isIdeChatRunning,
  resumeIdeTurnFromGate,
} from '../../../../aiRuntime/ide/chat/ideChatService';
import { replayPartsIntoBuilder } from '../../../../aiRuntime/ide/chat/gateResumeCore';
import type { PendingGateRecord } from '../../../../aiRuntime/ide/chat/gateResumeCore';
import {
  createStructuredTurnBuilder,
  parseAgentAssistantPayload,
} from '../../../../aiRuntime/ide/chat/structuredAssistantCore';

type ChatProps = Parameters<typeof chatRpc>[0];

/** 续跑入口参数最小形状（只覆盖落库回调断言所需字段） */
interface ResumeParams {
  persistResumedTurn: (structuredContent: string, flattenedText: string) => void;
}

/** 构造 chatRpc 入参（与 nodeServer 请求信封同构） */
function makeChatProps(action: string, args: unknown[]): ChatProps {
  return {
    requestBody: { body: { action, args } },
  } as unknown as ChatProps;
}

/** 构造门挂起时刻的轮次快照（含未完成的待续工具块） */
function buildPartialTurn(options: { reasoning: boolean }): string {
  const builder = createStructuredTurnBuilder();
  if (options.reasoning) {
    builder.appendReasoning({ text: '先分析' });
    builder.appendText('准备写入');
    // info 第二次响应：跨 step 的思考与待续工具块
    builder.markStepBoundary();
    builder.appendReasoning({ text: '再执行' });
  }
  builder.pushTool('tool-1', 'write_file', { relPath: 'a.txt' });
  return builder.serialize();
}

/** 写入恢复态门记录（快照内存权威，respondRestoredGate 按 id 全表定位） */
function seedRestoredGate(threadId: string, partialTurn: string): PendingGateRecord {
  const id = `ta:${threadId}:1:0`;
  const record: PendingGateRecord = {
    kind: 'tool_approval',
    id,
    threadId,
    createdAt: Date.now(),
    request: { approvalId: id, toolName: 'write_file' },
    partialTurn,
    turnMeta: { mode: 'chat' },
  };
  readSnapshot().pendingInteractions[threadId] = [record];
  return record;
}

/** 取最近一次续跑入口参数 */
function lastResumeParams(): ResumeParams {
  const call = (resumeIdeTurnFromGate as jest.Mock).mock.calls.at(-1);
  return call?.[0] as ResumeParams;
}

/** 读取线程末条 assistant 消息 */
function lastAssistantMessage(threadId: string) {
  const messages = readChatSnapshotReadonly().messages[threadId] ?? [];
  return [...messages].reverse().find((message) => message.role === 'assistant');
}

let threadId = '';

beforeEach(async () => {
  clearIdeChatStore();
  jest.clearAllMocks();
  // info 缺省非运行态（clearAllMocks 保留 impl，显式复位防跨用例泄漏）
  (isIdeChatRunning as jest.Mock).mockReturnValue(false);
  (resumeIdeTurnFromGate as jest.Mock).mockResolvedValue({ ok: true });
  const created = (await chatRpc(makeChatProps('threads:create', []))) as unknown as {
    id: string;
  };
  threadId = created.id;
});

describe('门续跑思考落库', () => {
  it('续跑落库消息含 thinking（reasoning 回放后序列化）', async () => {
    const partialTurn = buildPartialTurn({ reasoning: true });
    const record = seedRestoredGate(threadId, partialTurn);

    const result = await chatRpc(
      makeChatProps('agent:toolApprovalRespond', [
        { approvalId: record.id, approved: true },
      ]),
    );
    expect(result).toEqual({ ok: true });

    // info 模拟续跑收尾：回放 partialTurn 后序列化落库
    const builder = createStructuredTurnBuilder();
    replayPartsIntoBuilder(builder, parseAgentAssistantPayload(partialTurn));
    const structuredContent = builder.serialize();
    lastResumeParams().persistResumedTurn(structuredContent, builder.flattenText());

    const message = lastAssistantMessage(threadId);
    expect(message?.content).toBe(structuredContent);
    expect(message?.thinking).toBe('先分析\n\n再执行');
  });

  it('无 reasoning 的旧记录不写 thinking 字段', async () => {
    const partialTurn = buildPartialTurn({ reasoning: false });
    const record = seedRestoredGate(threadId, partialTurn);

    await chatRpc(
      makeChatProps('agent:toolApprovalRespond', [
        { approvalId: record.id, approved: true },
      ]),
    );

    const builder = createStructuredTurnBuilder();
    replayPartsIntoBuilder(builder, parseAgentAssistantPayload(partialTurn));
    const structuredContent = builder.serialize();
    lastResumeParams().persistResumedTurn(structuredContent, builder.flattenText());

    const message = lastAssistantMessage(threadId);
    expect(message?.content).toBe(structuredContent);
    expect(message?.thinking).toBeUndefined();
  });
});
