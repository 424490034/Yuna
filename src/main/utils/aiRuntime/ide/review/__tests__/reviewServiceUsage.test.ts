/**
 * codeReviewService 用量回传 — 分片 usage 归集到审查结论，PR diff 带 fetchedAt
 */

import { generateText } from 'ai';

import type { AIAssistantRuntimeConfig } from '../../../core/types';
import { collectPrDiff, collectWorkspaceDiff } from '../reviewDiffCollectService';
import { runWorkspaceCodeReview } from '../codeReviewService';

jest.mock('ai', () => ({ generateText: jest.fn() }));
jest.mock('../../../core/modelFactory', () => ({
  createLanguageModel: jest.fn(() => ({})),
}));
jest.mock('../reviewDiffCollectService', () => ({
  collectWorkspaceDiff: jest.fn(),
  collectPrDiff: jest.fn(),
}));
jest.mock('../../advisors/advisorRosterLoader', () => ({
  loadAdvisorRoster: jest.fn(async () => ({ instructions: '', advisors: [], policy: {} })),
}));

/** 单文件样例 diff */
const SAMPLE_DIFF = [
  'diff --git a/a.ts b/a.ts',
  '--- a/a.ts',
  '+++ b/a.ts',
  '@@ -1 +1 @@',
  '-one',
  '+two',
].join('\n');

/** 审查模型配置桩 */
const MODEL_CONFIG: AIAssistantRuntimeConfig = {
  providerKey: 'provider-a',
  accountId: 'account-a',
  modelId: 'review-model',
  modelRef: 'provider-a/review-model',
  baseUrl: 'https://provider.example/v1',
  apiKey: 'test-key',
  apiProtocol: 'openai-completions',
  vendorId: 'openai',
};

/** 审查代理文本输出桩 */
const REVIEW_TEXT = '### Verdict: APPROVED\n\n全部通过。';

const generateTextMock = generateText as jest.MockedFunction<typeof generateText>;
const collectWorkspaceDiffMock = collectWorkspaceDiff as jest.MockedFunction<typeof collectWorkspaceDiff>;
const collectPrDiffMock = collectPrDiff as jest.MockedFunction<typeof collectPrDiff>;

describe('runWorkspaceCodeReview — 分片用量回传', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    generateTextMock.mockResolvedValue({
      text: REVIEW_TEXT,
      usage: {
        inputTokens: 20,
        outputTokens: 5,
        inputTokenDetails: { cacheReadTokens: 3, cacheWriteTokens: 1 },
      },
    } as unknown as Awaited<ReturnType<typeof generateText>>);
  });

  it('工作区审查回传分片用量与模型标识', async () => {
    collectWorkspaceDiffMock.mockResolvedValue({ diff: SAMPLE_DIFF, failed: false });
    const outcome = await runWorkspaceCodeReview({
      workspaceRoot: '/ws',
      threadId: 'thread-1',
      resolveModelConfig: () => MODEL_CONFIG,
    });
    expect(outcome.error).toBeUndefined();
    expect(outcome.ok).toBe(true);
    expect(outcome.diffFetchedAt).toBeUndefined();
    expect(outcome.shardUsages).toHaveLength(1);
    expect(outcome.shardUsages[0]).toMatchObject({
      shardIndex: 0,
      modelId: 'review-model',
      providerId: 'provider-a',
      usage: {
        inputTokens: 20,
        outputTokens: 5,
        cacheReadTokens: 3,
        cacheWriteTokens: 1,
      },
    });
  });

  it('PR 审查回传冻结代次 fetchedAt 供后续钉住', async () => {
    collectPrDiffMock.mockResolvedValue({ diff: SAMPLE_DIFF, failed: false, fetchedAt: 9_000 });
    const outcome = await runWorkspaceCodeReview({
      workspaceRoot: '/ws',
      threadId: 'thread-2',
      pr: { repo: 'acme/app', number: 7, baseSha: 'abc1234' },
      resolveModelConfig: () => MODEL_CONFIG,
    });
    expect(outcome.ok).toBe(true);
    expect(outcome.diffFetchedAt).toBe(9_000);
    expect(outcome.shardUsages).toHaveLength(1);
  });

  it('分片调用失败时不回传用量', async () => {
    collectWorkspaceDiffMock.mockResolvedValue({ diff: SAMPLE_DIFF, failed: false });
    generateTextMock.mockRejectedValue(new Error('model unavailable'));
    const outcome = await runWorkspaceCodeReview({
      workspaceRoot: '/ws',
      threadId: 'thread-3',
      resolveModelConfig: () => MODEL_CONFIG,
    });
    expect(outcome.ok).toBe(false);
    expect(outcome.shardUsages).toEqual([]);
  });
});
