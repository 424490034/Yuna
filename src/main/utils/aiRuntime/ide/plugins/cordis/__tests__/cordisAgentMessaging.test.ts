/**
 * @jest-environment node
 */
/**
 * cordisAgentMessaging 单元测试：三种投递方式入队行为与非法输入。
 */
import { takeThreadStepReports } from '../../../chat/taskStepReportInbox';
import { takeHookAdditionalContext, buildHookContextScopeKey } from '../../../hooks/hookContextCore';
import { deliverCordisAgentMessage } from '../cordisAgentMessaging';

afterEach(() => {
  takeThreadStepReports('thread-a');
  takeHookAdditionalContext(buildHookContextScopeKey({ threadId: 'thread-a' }));
});

describe('deliverCordisAgentMessage', () => {
  it('inject 投递到附加上下文队列', () => {
    const result = deliverCordisAgentMessage({ threadId: 'thread-a', mode: 'inject', text: 'hello' });
    expect(result.delivered).toBe(true);
    const contexts = takeHookAdditionalContext(buildHookContextScopeKey({ threadId: 'thread-a' }));
    expect(contexts.join('\n')).toContain('hello');
  });

  it('steer 投递到步骤报告队列', () => {
    const result = deliverCordisAgentMessage({ threadId: 'thread-a', mode: 'steer', text: '插话' });
    expect(result.delivered).toBe(true);
    expect(takeThreadStepReports('thread-a').join('\n')).toContain('插话');
  });

  it('followup 投递到步骤报告队列', () => {
    const result = deliverCordisAgentMessage({ threadId: 'thread-a', mode: 'followup', text: '后续' });
    expect(result.delivered).toBe(true);
    expect(takeThreadStepReports('thread-a').join('\n')).toContain('后续');
  });

  it('来源标注进入投递正文', () => {
    deliverCordisAgentMessage({
      threadId: 'thread-a',
      mode: 'followup',
      text: 'body',
      source: 'my-plugin',
    });
    expect(takeThreadStepReports('thread-a').join('\n')).toContain('my-plugin');
  });

  it('缺 threadId 时不投递', () => {
    expect(deliverCordisAgentMessage({ threadId: '', mode: 'inject', text: 'x' })).toEqual({
      delivered: false,
      reason: 'missing threadId',
    });
  });

  it('空正文不投递', () => {
    expect(deliverCordisAgentMessage({ threadId: 'thread-a', mode: 'inject', text: '   ' })).toEqual({
      delivered: false,
      reason: 'empty message',
    });
  });

  it('未知投递方式不投递', () => {
    const result = deliverCordisAgentMessage({
      threadId: 'thread-a',
      mode: 'nope' as 'inject',
      text: 'x',
    });
    expect(result.delivered).toBe(false);
    expect(result.reason).toContain('unknown delivery mode');
  });
});
