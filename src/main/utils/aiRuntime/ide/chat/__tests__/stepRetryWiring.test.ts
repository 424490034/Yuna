/**
 * @jest-environment node
 */
// info step 级瞬态失败重试接线测试：
// info 1) 传输类普通 Error（无 retryable）经错误对象重建 + 统一分类兜底为可重试；
// info 2) 响应头 Retry-After 接入安全门裁决（超本地封顶拒绝本次重试）；
// info 3) ideChatService 接线契约：安全门、零输出判据、取消收尾、saga 收口与重建流参数透传。
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { rebuildErrorFromStreamEvent } from '../../../core/inBandStreamErrorCore';
import { getRetryAfterMsFromHeaders } from '../../../core/retryAfterCore';
import { describeStreamError } from '../../../core/streamErrorHandler';
import { decideStepRetry } from '../stepRetryGateCore';

// info ideChatService 源码（接线契约断言数据源）
const chatServiceSource = readFileSync(
  join(__dirname, '..', 'ideChatService.ts'),
  'utf8',
);

// info 定位 step 重试错误分支（注释锚点唯一）
function stepRetryErrorBranch(): string {
  const start = chatServiceSource.indexOf(
    '// info step 级瞬态失败重试：当前失败 step 自身零输出',
  );
  expect(start).toBeGreaterThanOrEqual(0);
  const end = chatServiceSource.indexOf(
    '// info 畸形工具调用纠正续跑（模型服务拒绝文本化调用时）',
    start,
  );
  expect(end).toBeGreaterThan(start);
  return chatServiceSource.slice(start, end);
}

describe('step 重试错误分类兜底', () => {
  it('普通 headers timeout Error（无 retryable）经重建二次分类为可重试', () => {
    const classified = describeStreamError(
      rebuildErrorFromStreamEvent({
        message: 'LLM response headers timeout after 300000ms',
      }),
      'openai-completions',
    );
    expect(classified.retryable).toBe(true);
    expect(classified.code).toBe('AIRUNTIME_NETWORK_ERROR');
    // info 同一兜底结论下安全门放行首个重试
    const decision = decideStepRetry({
      timedOut: false,
      aborted: false,
      retryable: classified.retryable === true,
      stepHadOutput: false,
      hasOpenToolCalls: false,
      malformedFunctionCall: false,
      usageLimit: false,
      signedContentRejection: false,
      transportRetriesExhausted: false,
      failedAttempts: 0,
      random: () => 0.5,
    });
    expect(decision).toEqual({ retry: true, delayMs: 500 });
  });

  it('响应头 Retry-After 超本地封顶时安全门拒绝本次 step 重试', () => {
    const retryAfterMs = getRetryAfterMsFromHeaders(new Headers({ 'retry-after': '30' }));
    expect(retryAfterMs).toBe(30_000);
    const decision = decideStepRetry({
      timedOut: false,
      aborted: false,
      retryable: true,
      stepHadOutput: false,
      hasOpenToolCalls: false,
      malformedFunctionCall: false,
      usageLimit: false,
      signedContentRejection: false,
      transportRetriesExhausted: false,
      failedAttempts: 0,
      ...(retryAfterMs !== undefined ? { retryAfterMs } : {}),
      random: () => 0.5,
    });
    expect(decision).toEqual({ retry: false, delayMs: 0, rejectReason: 'retry_after_exceeded' });
  });

  it('响应头 Retry-After 未超封顶时采用服务端建议等待时长', () => {
    const retryAfterMs = getRetryAfterMsFromHeaders(new Headers({ 'retry-after': '3' }));
    const decision = decideStepRetry({
      timedOut: false,
      aborted: false,
      retryable: true,
      stepHadOutput: false,
      hasOpenToolCalls: false,
      malformedFunctionCall: false,
      usageLimit: false,
      signedContentRejection: false,
      transportRetriesExhausted: false,
      failedAttempts: 0,
      ...(retryAfterMs !== undefined ? { retryAfterMs } : {}),
      random: () => 0.5,
    });
    expect(decision).toEqual({ retry: true, delayMs: 3000 });
  });
});

describe('step 重试接线契约（ideChatService）', () => {
  it('错误分支接入安全门并带分类兜底与响应头 Retry-After 解析', () => {
    const branch = stepRetryErrorBranch();
    expect(branch).toContain('const stepRetryError = rebuildErrorFromStreamEvent(evt);');
    expect(branch).toContain('describeStreamError(stepRetryError, resolution.config.apiProtocol)');
    expect(branch).toContain('classifyUsageLimitKind(');
    expect(branch).toContain('buildRpcEnvelopeText(stepRetryError)');
    expect(branch).toContain('isSignedContentRejection(');
    expect(branch).toContain("'transport_retry_exhausted'");
    expect(branch).toContain('getRetryAfterMsFromHeaders(evt.headers)');
    expect(branch).toContain('decideStepRetry({');
    expect(branch).toContain('stepHadOutput,');
    expect(branch).toContain('hasOpenToolCalls: openToolCalls.length > 0,');
    expect(branch).toContain('malformedFunctionCall: isMalformedFunctionCallError(salvageReasonText),');
    expect(branch).toContain('pendingStepRetry = { delayMs: stepRetryDecision.delayMs };');
  });

  it('本步产出判据：step-start 重置，文本/思考/工具参数/工具调用置位', () => {
    expect(chatServiceSource).toContain('stepHadOutput = false;');
    expect(chatServiceSource).toContain('stepHadOutput = true;');
    expect(chatServiceSource).toContain('failedStepRetryCount = 0;');
  });

  it('成功 step 收口 saga，重试被安全门拒绝后清残留 saga', () => {
    expect(chatServiceSource).toContain('settleRetrySaga(threadId);');
    const branch = stepRetryErrorBranch();
    expect(branch).toContain('if (failedStepRetryCount > 0) {');
    expect(branch).toContain('settleRetrySaga(threadId);');
  });

  it('重建流构造：基础历史 + 已完成步骤，且与首流同口径透传插件 controls', () => {
    expect(chatServiceSource).toContain('buildStepRetryReplayMessages(');
    expect(chatServiceSource).toContain('const stepRetryMessages: ModelMessage[] =');
    const stepRetryMsgIdx = chatServiceSource.indexOf('const stepRetryMessages: ModelMessage[] =');
    expect(stepRetryMsgIdx).toBeGreaterThanOrEqual(0);
    const retryIdx = chatServiceSource.indexOf('streamResult = streamText({', stepRetryMsgIdx);
    expect(retryIdx).toBeGreaterThanOrEqual(0);
    const retryBlock = chatServiceSource.slice(retryIdx, retryIdx + 900);
    expect(retryBlock).toContain('messages: stepRetryMessages,');
    expect(retryBlock).toContain('cordisRequestControls.temperature');
    expect(retryBlock).toContain('cordisRequestControls.maxOutputTokens');
    // info 重建点重装首包看门狗并回到 stepRetryLoop 继续消费新流
    const afterRetry = chatServiceSource.slice(retryIdx, retryIdx + 2600);
    expect(afterRetry).toContain('timeoutManager.rearmFirstChunk();');
    expect(afterRetry).toContain('continue stepRetryLoop;');
  });

  it('退避等待可被中止打断：取消优先收口 saga、清指示态并回落中止收尾', () => {
    const waitIdx = chatServiceSource.indexOf('if (pendingStepRetry !== null)');
    expect(waitIdx).toBeGreaterThanOrEqual(0);
    const waitBlock = chatServiceSource.slice(waitIdx, waitIdx + 3600);
    expect(waitBlock).toContain('armRetryWait(stepSaga)');
    expect(waitBlock).toContain('requestRetryCancel(stepSaga)');
    expect(waitBlock).toContain('endCancelledRetry(stepSaga)');
    expect(waitBlock).toContain("status: 'cleared'");
    expect(waitBlock).toContain('controller.abort();');
    expect(waitBlock).toContain('shouldRunRetryContinuation(stepSaga, stepContinuation)');
  });

  it('多流收尾容错：零输出失败流的 steps/text 拒绝不拖垮成功轮与用量统计', () => {
    const summaryIdx = chatServiceSource.indexOf('const allSummaries = await Promise.all(');
    expect(summaryIdx).toBeGreaterThanOrEqual(0);
    const summaryBlock = chatServiceSource.slice(summaryIdx, summaryIdx + 600);
    expect(summaryBlock).toContain('collectStreamResult(r).catch(() => ({');
    expect(summaryBlock).toContain("finishReason: 'error' as const");
    const usageIdx = chatServiceSource.indexOf('for (const roundResult of allStreamResults)');
    expect(usageIdx).toBeGreaterThanOrEqual(0);
    const usageBlock = chatServiceSource.slice(usageIdx, usageIdx + 700);
    expect(usageBlock).toContain('roundSteps = (await roundResult.steps) ?? [];');
    expect(usageBlock).toContain('continue;');
  });

  it('onStepFinish 失败结束的 step 跳过账本入账，成功 step 才累积已完成消息', () => {
    const finishIdx = chatServiceSource.indexOf('const stepFinishFailed = step.finishReason ===');
    expect(finishIdx).toBeGreaterThanOrEqual(0);
    const finishBlock = chatServiceSource.slice(finishIdx, finishIdx + 1600);
    expect(finishBlock).toContain("step.finishReason === 'error'");
    expect(finishBlock).toContain('completedStepMessages.length = stepStreamBaseCount;');
    expect(finishBlock).toContain('contextEntries = appendStepMessages(contextEntries, strippedStepMessages);');
  });
});
