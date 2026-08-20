/**
 * 会话管理与消息操作测试
 *
 * 会话：create/list/get/rename/getTraceId/clear 全链（featureType=edge）
 * 消息：edit/fork/undo-edit（未知 messageId 幂等路径）
 * 特殊字符标题/内容往返
 */

import { resolveServerPort } from './helpers/serverEnv';
import { postApi } from './helpers/http';
import { SOLO_INPUTS } from './helpers/fixtures';

const FEATURE_TYPE = 'edge';

describe('会话管理 /ai/sessions', () => {
  let port: number | null = null;
  let serviceDown = false;
  const createdIds: string[] = [];

  beforeAll(async () => {
    port = await resolveServerPort();
    serviceDown = port === null;
    if (serviceDown) {
      console.warn(
        '[05] nodeServer 不可用，会话管理测试整组跳过。请启动应用后重试。',
      );
    }
  }, 130_000);

  afterAll(async () => {
    if (serviceDown || port === null) {
      return;
    }
    // 清理测试会话
    for (const id of createdIds) {
      await postApi(port, '/ai/sessions/clear', {
        featureType: FEATURE_TYPE,
        conversationId: id,
      }, 10_000);
    }
  }, 60_000);

  it('create → get → rename → getTraceId → clear 全链', async () => {
    if (serviceDown || port === null) {
      return;
    }
    // 创建（特殊字符标题）
    const created = await postApi(port, '/ai/sessions/create', {
      featureType: FEATURE_TYPE,
      title: `TEST_会话_${SOLO_INPUTS[3]}`,
    }, 15_000);
    expect(created.status).toBe(200);
    const session = (created.data as { data?: { session?: { id?: string; title?: string } } })?.data?.session;
    expect(session?.id).toBeTruthy();
    const id = session?.id as string;
    createdIds.push(id);

    // get
    const got = await postApi(port, '/ai/sessions/get', {
      featureType: FEATURE_TYPE,
      conversationId: id,
    }, 15_000);
    expect(got.status).toBe(200);
    expect((got.data as { data?: { meta?: { id?: string } } })?.data?.meta?.id).toBe(id);

    // rename（特殊字符）
    const renamed = await postApi(port, '/ai/sessions/rename', {
      featureType: FEATURE_TYPE,
      conversationId: id,
      title: 'TEST_重命名_@#$+',
    }, 15_000);
    expect(renamed.status).toBe(200);
    expect((renamed.data as { data?: { success?: boolean } })?.data?.success).toBe(true);

    // getTraceId
    const trace = await postApi(port, '/ai/sessions/getTraceId', {
      conversationId: id,
    }, 15_000);
    expect(trace.status).toBe(200);

    // clear（清理，afterAll 亦兜底）
    const cleared = await postApi(port, '/ai/sessions/clear', {
      featureType: FEATURE_TYPE,
      conversationId: id,
    }, 15_000);
    expect(cleared.status).toBe(200);
  }, 90_000);

  it('list 返回会话数组结构', async () => {
    if (serviceDown || port === null) {
      return;
    }
    const { status, data } = await postApi(port, '/ai/sessions/list', {
      featureType: FEATURE_TYPE,
    }, 15_000);
    expect(status).toBe(200);
    const sessions = (data as { data?: { sessions?: unknown[] } })?.data?.sessions;
    expect(Array.isArray(sessions)).toBe(true);
  }, 20_000);

  it('clearAll 幂等返回结构', async () => {
    if (serviceDown || port === null) {
      return;
    }
    const { status, data } = await postApi(port, '/ai/sessions/clearAll', {
      featureType: FEATURE_TYPE,
    }, 15_000);
    expect(status).toBe(200);
    expect((data as { data?: { success?: boolean } })?.data).toHaveProperty('success');
  }, 20_000);
});

describe('消息操作 /ai/messages 与 /edge/ai/messages', () => {
  let port: number | null = null;
  let serviceDown = false;

  beforeAll(async () => {
    port = await resolveServerPort();
    serviceDown = port === null;
  }, 130_000);

  // 未知 messageId 幂等路径（端点不崩溃）
  it('edit 未知 messageId 返回结构（不崩溃）', async () => {
    if (serviceDown || port === null) {
      return;
    }
    const { status, data } = await postApi(port, '/ai/messages/edit', {
      messageId: 'test-unknown-msg-0001',
      newContent: 'TEST_@#$+',
      topicId: 'test-topic',
    }, 15_000);
    expect(status).toBeLessThan(500);
    expect(typeof data).toBe('object');
  }, 20_000);

  it('fork 未知 messageId 返回结构（不崩溃）', async () => {
    if (serviceDown || port === null) {
      return;
    }
    const { status, data } = await postApi(port, '/ai/messages/fork', {
      messageId: 'test-unknown-msg-0001',
      topicId: 'test-topic',
    }, 15_000);
    expect(status).toBeLessThan(500);
    expect(typeof data).toBe('object');
  }, 20_000);

  it('undo-edit 未知 messageId 返回结构（不崩溃）', async () => {
    if (serviceDown || port === null) {
      return;
    }
    const { status, data } = await postApi(port, '/ai/messages/undo-edit', {
      messageId: 'test-unknown-msg-0001',
    }, 15_000);
    expect(status).toBeLessThan(500);
    expect(typeof data).toBe('object');
  }, 20_000);

  it('edge createSibling 未知 topic 返回结构（不崩溃）', async () => {
    if (serviceDown || port === null) {
      return;
    }
    const { status, data } = await postApi(port, '/edge/ai/messages/createSibling', {
      topicId: 'test-unknown-topic',
      messageId: 'test-unknown-msg',
    }, 15_000);
    expect(status).toBeLessThan(500);
    expect(typeof data).toBe('object');
  }, 20_000);

  it('edge setActiveBranch 未知 topic 返回结构（不崩溃）', async () => {
    if (serviceDown || port === null) {
      return;
    }
    const { status, data } = await postApi(port, '/edge/ai/messages/setActiveBranch', {
      topicId: 'test-unknown-topic',
      branchId: 'test-unknown-branch',
    }, 15_000);
    expect(status).toBeLessThan(500);
    expect(typeof data).toBe('object');
  }, 20_000);
});
