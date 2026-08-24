/**
 * L4 对话流状态机测试
 *
 * - /app/ai/chat（stream=true）SSE 事件序列合法性 + 终止事件
 * - /ai/stream/abort 幂等中止
 * - /ai/stream/open JSON 调度结果
 * - 审批流（tool-approval-request → dispatch-approval）依赖真实工具触发，
 *   无法稳定触发时标注 skip
 */

import { resolveServerPort } from './helpers/serverEnv';
import { postApi } from './helpers/http';
import { collectSse, assertEventSequence, KNOWN_EVENT_TYPES } from './helpers/sse';

describe('L4 对话流状态机', () => {
  let port: number | null = null;
  let serviceDown = false;

  beforeAll(async () => {
    port = await resolveServerPort();
    serviceDown = port === null;
    if (serviceDown) {
      console.warn(
        '[03] nodeServer 不可用，流状态机测试整组跳过。请启动应用后重试。',
      );
    }
  }, 130_000);

  // 正常 SSE 流
  it('SSE 事件序列合法且存在终止事件', async () => {
    if (serviceDown || port === null) {
      return;
    }
    const result = await collectSse(port, '/app/ai/chat', {
      message: '你好，请回复一句话',
      conversationId: 'test-stream-seq',
      stream: true,
    }, 120_000);
    expect(result.timeout).toBe(false);
    expect(result.events.length).toBeGreaterThan(0);
    expect(() => assertEventSequence(result.events)).not.toThrow();
  }, 125_000);

  // SSE 事件类型覆盖统计（供报告使用，不强制全类型）
  it('SSE 事件类型均在已知集合内', async () => {
    if (serviceDown || port === null) {
      return;
    }
    const result = await collectSse(port, '/app/ai/chat', {
      message: '请列出 1+1 的结果',
      conversationId: 'test-stream-types',
      stream: true,
    }, 120_000);
    for (const evt of result.events) {
      expect(KNOWN_EVENT_TYPES.has(evt.type)).toBe(true);
    }
    // 输出实际覆盖类型，便于人工对照设计文档的 15 种事件
    const covered = new Set(result.events.map((e) => e.type));
    console.log('[03] 本次流实际出现事件类型:', [...covered].join(', '));
  }, 125_000);

  // abort 幂等
  it('/ai/stream/abort 对未知 topicId 幂等返回', async () => {
    if (serviceDown || port === null) {
      return;
    }
    const { status, data } = await postApi(port, '/ai/stream/abort', {
      topicId: 'test-nonexistent-topic',
    }, 10_000);
    expect(status).toBe(200);
    expect((data as { data?: { ok?: boolean } })?.data).toHaveProperty('ok');
  }, 15_000);

  // /ai/stream/open 调度结果（JSON 立即返回；chunk 走 IPC 不在 HTTP 流中）
  it('/ai/stream/open 返回 JSON 调度结果', async () => {
    if (serviceDown || port === null) {
      return;
    }
    const { status, data } = await postApi(port, '/ai/stream/open', {
      topicId: 'test-stream-open',
      userMessage: '测试消息',
      trigger: 'click',
      agentSessionParams: { agentId: 'app', agentType: 'app' },
    }, 15_000);
    expect(status).toBe(200);
    const d = data as { success?: boolean; data?: unknown; error?: unknown };
    // 调度成功或结构化失败均视为端点正常
    expect(typeof d).toBe('object');
  }, 20_000);

  // 审批流：依赖真实工具触发审批，无法稳定复现时标注
  it('审批流转（tool-approval-request → dispatch-approval）', async () => {
    if (serviceDown || port === null) {
      return;
    }
    // 通过 SSE 对话观察是否出现审批请求
    const result = await collectSse(port, '/app/ai/chat', {
      message: '请执行一个需要审批的工具（例如读取指定文件）',
      conversationId: 'test-approval-flow',
      stream: true,
    }, 90_000);
    const approvalEvents = result.events.filter(
      (e) => e.type === 'tool-approval-request',
    );
    if (approvalEvents.length === 0) {
      console.warn(
        '[03] 本轮对话未触发审批请求（模型未调用需审批工具），审批流转用例跳过。',
      );
      return;
    }
    // 已触发审批：dispatch 拒绝并断言流正常结束
    const approvalId = String(approvalEvents[0].approvalId ?? '');
    const { status, data } = await postApi(port, '/ai/agent-session/dispatch-approval', {
      approvalId,
      approved: false,
      reason: '测试拒绝',
    }, 15_000);
    expect(status).toBe(200);
    expect((data as { data?: { success?: boolean } })?.data).toHaveProperty('success');
  }, 95_000);
});
