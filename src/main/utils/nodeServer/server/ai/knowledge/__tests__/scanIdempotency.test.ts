// info 知识库建库首扫与手动扫描共用幂等键，避免活跃 scan 重复创建并并发导入同一目录

jest.mock('../../../../store/ai/knowledge', () => ({
  AIKnowledgeStore: {
    createKnowledge: jest.fn(),
  },
}));
jest.mock('../../../../../ai/tools/repository/JobManager', () => ({
  jobManager: { enqueueJob: jest.fn() },
}));
jest.mock('../../../../../logger', () => ({
  aiLogger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() },
}));

import createKnowledge from '../create';
import scanDirectory from '../scanDirectory';
import { AIKnowledgeStore } from '../../../../store/ai/knowledge';
import { jobManager } from '../../../../../ai/tools/repository/JobManager';

/** 构造 nodeServer handler 入参 */
function buildRequest<T>(body: T) {
  return { requestBody: { body } };
}

describe('知识库目录扫描幂等键', () => {
  const createKnowledgeMock = AIKnowledgeStore.createKnowledge as jest.Mock;
  const enqueueJobMock = jobManager.enqueueJob as jest.Mock;

  beforeEach(() => {
    jest.clearAllMocks();
    createKnowledgeMock.mockResolvedValue({ id: 7 });
    enqueueJobMock.mockResolvedValue({ id: 'job-scan-7' });
  });

  it('建库首扫与手动扫描使用同一幂等键', async () => {
    await createKnowledge(buildRequest({ name: '验收库', rootPath: 'C:/kb' }) as never);
    await scanDirectory(buildRequest({ baseId: 7 }) as never);

    expect(enqueueJobMock).toHaveBeenCalledTimes(2);
    expect(enqueueJobMock.mock.calls[0].slice(0, 4)).toEqual(['scan', 7, undefined, 'scan-7']);
    expect(enqueueJobMock.mock.calls[1].slice(0, 4)).toEqual(['scan', 7, undefined, 'scan-7']);
  });
});
