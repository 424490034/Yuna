// info error-eviction 测试：session_not_found 清 sid；模型不可用清 model；其余不动

import { planEviction } from '../error-eviction';

describe('planEviction', () => {
  it('session_not_found 清除会话 id', () => {
    const plan = planEviction({ code: -32002, message: 'Session not found: abc' });
    expect(plan.kind).toBe('session_not_found');
    expect(plan.clearSessionId).toBe(true);
    expect(plan.clearModel).toBe(false);
  });

  it('模型不可用清除 model 与种子', () => {
    const plan = planEviction({ code: -32000, message: 'model gpt-5 not found' });
    expect(plan.clearModel).toBe(true);
    expect(plan.clearSessionId).toBe(false);
  });

  it('unsupported model 亦清除 model', () => {
    expect(planEviction({ message: 'unsupported model: x' }).clearModel).toBe(true);
  });

  it('普通错误不清除任何持久化状态', () => {
    const plan = planEviction({ code: -32603, message: 'agent internal boom' });
    expect(plan.clearSessionId).toBe(false);
    expect(plan.clearModel).toBe(false);
  });

  it('auth_required 不清除持久化状态', () => {
    const plan = planEviction({ code: -32000, message: 'Authentication required' });
    expect(plan.clearSessionId).toBe(false);
    expect(plan.clearModel).toBe(false);
  });
});
