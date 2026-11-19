/**
 * 钩子附加上下文队列测试：去重、消费清空与作用域上限。
 */
import {
  buildHookContextScopeKey,
  clearHookAdditionalContext,
  enqueueHookAdditionalContext,
  HOOK_CONTEXT_MAX_SCOPES,
  takeHookAdditionalContext,
} from '../hookContextCore';

describe('hookContextCore', () => {
  beforeEach(() => {
    clearHookAdditionalContext();
  });

  it('同作用域按到达顺序去重，空白值忽略', () => {
    const key = buildHookContextScopeKey({ threadId: 't' });
    enqueueHookAdditionalContext(key, ['甲', '  ', '乙', '甲']);
    expect(takeHookAdditionalContext(key)).toEqual(['甲', '乙']);
    expect(takeHookAdditionalContext(key)).toEqual([]);
  });

  it('主轮与子代理作用域互不串扰', () => {
    const main = buildHookContextScopeKey({ threadId: 't' });
    const sub = buildHookContextScopeKey({ threadId: 't', agentId: 'a' });
    enqueueHookAdditionalContext(main, ['主轮']);
    enqueueHookAdditionalContext(sub, ['子代理']);
    expect(takeHookAdditionalContext(main)).toEqual(['主轮']);
    expect(takeHookAdditionalContext(sub)).toEqual(['子代理']);
  });

  it('作用域数量超上限时淘汰最早条目', () => {
    for (let i = 0; i < HOOK_CONTEXT_MAX_SCOPES + 1; i += 1) {
      enqueueHookAdditionalContext(buildHookContextScopeKey({ threadId: `t${i}` }), [`c${i}`]);
    }
    expect(takeHookAdditionalContext(buildHookContextScopeKey({ threadId: 't0' }))).toEqual([]);
    expect(
      takeHookAdditionalContext(
        buildHookContextScopeKey({ threadId: `t${HOOK_CONTEXT_MAX_SCOPES}` }),
      ),
    ).toEqual([`c${HOOK_CONTEXT_MAX_SCOPES}`]);
  });
});
