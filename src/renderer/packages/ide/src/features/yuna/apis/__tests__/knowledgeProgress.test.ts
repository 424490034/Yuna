// info 知识库进度响应归一化测试（旧式响应信封与直接数据两种形态）
import {
  normalizeProgressItem,
  normalizeProgressList,
} from '../knowledgeProgress';
import type { KnowledgeJobProgress } from '../knowledgeTypes';

/** 进度夹具 */
const job: KnowledgeJobProgress = {
  jobId: 'job-1',
  type: 'scan',
  baseId: 38,
  status: 'running',
  progress: 50,
  updatedAt: 1,
};

describe('knowledgeProgress 响应归一化', () => {
  it('直接数组原样返回', () => {
    expect(normalizeProgressList([job])).toEqual([job]);
  });

  it('解包旧式数组响应信封', () => {
    expect(normalizeProgressList({ code: 200, data: [job] })).toEqual([job]);
  });

  it('异常列表结构回退空数组', () => {
    expect(normalizeProgressList({ code: 200, data: null })).toEqual([]);
    expect(normalizeProgressList(undefined)).toEqual([]);
  });

  it('直接进度对象原样返回', () => {
    expect(normalizeProgressItem(job)).toEqual(job);
  });

  it('解包旧式单对象响应信封', () => {
    expect(normalizeProgressItem({ code: 200, data: job })).toEqual(job);
  });

  it('空进度与异常结构回退 null', () => {
    expect(normalizeProgressItem({ code: 200, data: null })).toBeNull();
    expect(normalizeProgressItem(undefined)).toBeNull();
  });
});
