/**
 * @jest-environment node
 */
// info 活动尾流 nodeServer 处理器单测：按 threadId/agentId 解析 transcript 并返回行窗口
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

const mockUserDataDir = { value: '' };
jest.mock('electron', () => ({
  app: {
    getPath: jest.fn(() => mockUserDataDir.value),
  },
}));

import getActivityTail from '../getTail';
import { getAgentTranscriptPath } from '../../../../../aiRuntime/ide/chat/subAgentTranscriptCore';
import type { GetActivityTailRequest } from '../getTail';

// info 构造 LogicFuncProps 形状的请求
function createRequest(body: GetActivityTailRequest) {
  return {
    requestBody: { body },
  } as unknown as Parameters<typeof getActivityTail>[0];
}

describe('getActivityTail', () => {
  // info 临时 userData 目录
  let userDataDir = '';

  beforeEach(async () => {
    userDataDir = await mkdtemp(path.join(tmpdir(), 'activity-tail-'));
    mockUserDataDir.value = userDataDir;
  });

  afterEach(async () => {
    await rm(userDataDir, { recursive: true, force: true });
  });

  // info 返回指定子 agent transcript 的最近行窗口
  it('返回 transcript 行窗口与新增行数', async () => {
    const transcriptPath = getAgentTranscriptPath(userDataDir, 't1', 'a1');
    expect(transcriptPath).not.toBeNull();
    await mkdir(path.dirname(transcriptPath as string), { recursive: true });
    await writeFile(transcriptPath as string, '步骤一\n步骤二\n', 'utf8');

    const result = await getActivityTail(
      createRequest({ threadId: 't1', agentId: 'a1' }),
    );

    expect(result.transcriptPath).toBe(transcriptPath);
    expect(result.lines).toEqual(['步骤一', '步骤二']);
    expect(result.added).toBe(2);
  });

  // info transcript 不存在时返回空窗口
  it('transcript 不存在时返回空结果', async () => {
    const result = await getActivityTail(
      createRequest({ threadId: 't-missing', agentId: 'a-missing' }),
    );

    expect(result.lines).toEqual([]);
    expect(result.added).toBe(0);
  });
});
