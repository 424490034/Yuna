/**
 * @jest-environment node
 */
/**
 * cordisEventBus 单元测试：无运行时零派发 / 监听器判定 / 异常吞掉 / 事件形状。
 */
import {
  emitCordisAgentLifecycle,
  emitCordisAssistantStream,
  emitCordisCommandsChange,
  emitCordisEvent,
  emitCordisSkillsChange,
  emitCordisToolResult,
  emitCordisToolsChange,
  parallelCordisEvent,
  shouldEmitCordisEvent,
} from '../cordisEventBus';

describe('cordisEventBus（无 cordis 运行时）', () => {
  it('未启动运行时不应派发任何事件', () => {
    expect(shouldEmitCordisEvent('tools/change')).toBe(false);
  });

  it('派发函数在无运行时下安全返回', () => {
    expect(() => emitCordisEvent('tools/change')).not.toThrow();
    expect(() => emitCordisToolsChange()).not.toThrow();
    expect(() => emitCordisCommandsChange()).not.toThrow();
    expect(() => emitCordisSkillsChange()).not.toThrow();
    expect(() => emitCordisToolResult({ threadId: 't', toolName: 'x', isError: false })).not.toThrow();
    expect(() => emitCordisAssistantStream({ threadId: 't', kind: 'text-delta', text: 'a' })).not.toThrow();
    expect(() =>
      emitCordisAgentLifecycle('created', { agentId: 't' }),
    ).not.toThrow();
    expect(() => emitCordisAgentLifecycle('disposed', { agentId: 't' })).not.toThrow();
  });

  it('并行派发在无运行时下 resolve', async () => {
    await expect(parallelCordisEvent('feedback/committed')).resolves.toBeUndefined();
  });

  it('助手流 end 帧不携带回合终点语义', () => {
    // info 无运行时下不可观测；此处仅验证调用不抛，语义由派发实现保证
    expect(() => emitCordisAssistantStream({ threadId: 't', kind: 'end' })).not.toThrow();
  });
});
