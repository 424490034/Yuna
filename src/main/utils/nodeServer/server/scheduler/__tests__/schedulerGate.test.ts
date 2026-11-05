/**
 * @jest-environment node
 */
// info 自主任务无头工具门测试
// info 只读场景必须拒绝所有工具调用

import { createSchedulerHeadlessGate } from '../schedulerGate';

describe('schedulerGate', () => {
  it('所有工具调用均被拒绝并携带说明', async () => {
    const gate = createSchedulerHeadlessGate();
    const bash = await gate('bash', {});
    expect(bash.proceed).toBe(false);
    if (!bash.proceed) {
      expect(bash.rejectionMessage).toContain('bash');
    }

    const webSearch = await gate('web_search', {});
    expect(webSearch.proceed).toBe(false);
    if (!webSearch.proceed) {
      expect(webSearch.rejectionMessage).toContain('web_search');
    }
  });
});
