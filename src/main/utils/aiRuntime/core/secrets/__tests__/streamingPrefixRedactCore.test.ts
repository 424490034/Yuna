/**
 * 流式半截凭据前缀脱敏：跨帧拆分不落屏，普通文本原样透传。
 */
import { createStreamingPrefixRedactor } from '../streamingPrefixRedactCore';

describe('streamingPrefixRedactCore', () => {
  it('完整前缀 token 在帧尾整体脱敏并吞掉后续正文', () => {
    const redactor = createStreamingPrefixRedactor();
    expect(redactor.push('调用 sk-abc')).toBe('调用 ***');
    expect(redactor.push('def 继续')).toBe(' 继续');
  });

  it('前缀本身跨帧拆分时先脱敏片段，下一帧吞掉正文', () => {
    const redactor = createStreamingPrefixRedactor();
    expect(redactor.push('token glpat-')).toBe('token ***');
    expect(redactor.push('abcdef tail')).toBe(' tail');
  });

  it('前缀被拆成片段时按片段起点脱敏', () => {
    const redactor = createStreamingPrefixRedactor();
    expect(redactor.push('access ghp')).toBe('access ***');
    expect(redactor.push('_123456789 tail')).toBe(' tail');
  });

  it('普通文本不误伤且不改变引用语义', () => {
    const redactor = createStreamingPrefixRedactor();
    expect(redactor.push('普通的 markdown 文本')).toBe('普通的 markdown 文本');
    expect(redactor.push('代码 task-runner 正常')).toBe('代码 task-runner 正常');
  });

  it('分隔符结束后恢复透传，flush 清空吞掉状态', () => {
    const redactor = createStreamingPrefixRedactor();
    expect(redactor.push('sk-secret')).toBe('***');
    expect(redactor.flush()).toBe('');
    expect(redactor.push(' new line')).toBe(' new line');
  });
});
