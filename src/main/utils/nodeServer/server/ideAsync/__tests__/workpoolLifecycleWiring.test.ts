/**
 * @jest-environment node
 */
// info 生命周期接线契约：线程删除/中止释放 workpool、workpool 绑定轮次中止信号、
// info 队列失败保留与 goal 续跑短重试接线。核心行为由真实类单测覆盖，此处锁定接线点。
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

// info IDE 会话服务源码（线程生命周期与 workpool 接线源）
const chatServiceSource = readFileSync(
  join(__dirname, '..', '..', '..', '..', 'aiRuntime', 'ide', 'chat', 'ideChatService.ts'),
  'utf8',
);
// info chat RPC 源码（线程删除与队列/续跑接线源）
const chatRpcSource = readFileSync(join(__dirname, '..', 'chatRpc.ts'), 'utf8');

/** 取函数体片段（从锚点起到下一个顶层注释/函数声明前，截取固定窗口足够断言） */
function sliceFrom(anchor: string, length = 1600): string {
  const index = chatServiceSource.indexOf(anchor);
  expect(index).toBeGreaterThanOrEqual(0);
  return chatServiceSource.slice(index, index + length);
}

describe('workpool 线程生命周期接线', () => {
  it('abortIdeChat 无条件释放属主全部池', () => {
    const body = sliceFrom('export function abortIdeChat(threadId: string): void {');
    expect(body).toContain('WorkPoolRegistry.global().releaseOwner(threadId);');
  });

  it('onIdeThreadEnded 统一回收属主全部池', () => {
    const body = sliceFrom('export function onIdeThreadEnded(threadId: string): void {');
    expect(body).toContain('WorkPoolRegistry.global().releaseOwner(threadId);');
  });

  it('workpool 创建绑定本轮中止信号', () => {
    expect(chatServiceSource).toContain(
      '...(interaction?.signal ? { signal: interaction.signal } : {}),',
    );
  });

  it('threads:delete 走 abortIdeChat 与 onIdeThreadEnded 清理链', () => {
    const deleteIdx = chatRpcSource.indexOf("case 'threads:delete': {");
    expect(deleteIdx).toBeGreaterThanOrEqual(0);
    const block = chatRpcSource.slice(deleteIdx, deleteIdx + 1200);
    expect(block).toContain('abortIdeChat(threadId);');
    expect(block).toContain('onIdeThreadEnded(threadId);');
  });
});

describe('队列失败与 goal 续跑接线', () => {
  it('attemptDrain 对 chat-in-flight 保留队首并延迟重试', () => {
    expect(chatRpcSource).toContain("if (result.error === 'chat-in-flight') {");
    expect(chatRpcSource).toContain('scheduleQueueDrainAfterInflight(threadId);');
    // info chat-in-flight 分支必须位于移除队首/推失败事件之前
    const inflightIdx = chatRpcSource.indexOf("if (result.error === 'chat-in-flight') {");
    const failIdx = chatRpcSource.indexOf("type: 'queue_item_failed'");
    expect(inflightIdx).toBeGreaterThanOrEqual(0);
    expect(failIdx).toBeGreaterThan(inflightIdx);
  });

  it('onSettled failed 非用户中止保留队列并重试出队', () => {
    expect(chatRpcSource).toContain(
      "if (outcome === 'failed' && abortPolicy !== 'flush') {",
    );
    const keepIdx = chatRpcSource.indexOf(
      "if (outcome === 'failed' && abortPolicy !== 'flush') {",
    );
    const flushIdx = chatRpcSource.indexOf('flushQueueToComposer(threadId);', keepIdx);
    expect(keepIdx).toBeGreaterThanOrEqual(0);
    expect(flushIdx).toBeGreaterThan(keepIdx);
  });

  it('goal 续跑在运行态摘除后短重试再派发', () => {
    expect(chatRpcSource).toContain('function scheduleGoalContinuationDispatch(');
    expect(chatRpcSource).toContain('const onlyRunningBlocked =');
    expect(chatRpcSource).toContain('GOAL_CONTINUATION_RETRY_MAX');
    // info onSettled completed 仍走统一调度入口
    expect(chatRpcSource).toContain('scheduleGoalContinuationTurn(yunaWinId, threadId);');
  });
});
