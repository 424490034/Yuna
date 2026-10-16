// info CliDialect 测试：默认 forward / absorb 注册命中 / 未识别 forward

import { createCliDialect, classifyStructuralLine } from '../dialect';
import { CodeCli } from '../../../../shared/types/codeCli';

describe('createCliDialect', () => {
  // info 默认：任何 CLI 未注册规则一律 forward
  it('未注册规则的 CLI 一律 forward', () => {
    const dialect = createCliDialect();
    expect(dialect.classify(CodeCli.CLAUDE_CODE, '{"jsonrpc":"2.0"}')).toEqual({ action: 'forward' });
    expect(dialect.classify(CodeCli.OPEN_CODE, 'some plain text noise')).toEqual({ action: 'forward' });
  });

  // info 注册 absorb 规则后命中返回 absorb 信号
  it('注册 absorb 规则后命中返回 absorb 信号', () => {
    const dialect = createCliDialect({
      [CodeCli.CLAUDE_CODE]: [{ match: '"session_end"', signal: 'session_end' }],
    });
    expect(dialect.classify(CodeCli.CLAUDE_CODE, 'data: {"type":"session_end"}')).toEqual({
      action: 'absorb',
      signal: 'session_end',
    });
  });

  // info absorb 规则按 CLI 隔离
  it('规则按 CLI 隔离，不影响其他 CLI', () => {
    const dialect = createCliDialect({
      [CodeCli.CLAUDE_CODE]: [{ match: 'compact-maxtoken', signal: 'compact_maxtoken' }],
    });
    expect(dialect.classify(CodeCli.QWEN_CODE, 'compact-maxtoken reached')).toEqual({ action: 'forward' });
    expect(dialect.classify(CodeCli.CLAUDE_CODE, 'compact-maxtoken reached')).toEqual({
      action: 'absorb',
      signal: 'compact_maxtoken',
    });
  });

  // info 同 CLI 多规则按注册顺序首个命中生效
  it('多规则时首个命中生效', () => {
    const dialect = createCliDialect({
      [CodeCli.CLAUDE_CODE]: [
        { match: 'session_end', signal: 'session_end' },
        { match: 'session_end_extra', signal: 'session_end' },
      ],
    });
    expect(dialect.classify(CodeCli.CLAUDE_CODE, 'x session_end_extra y')).toEqual({
      action: 'absorb',
      signal: 'session_end',
    });
  });

  // info 默认分类器对任意 CLI 回退结构化判定
  it('默认分类器回退结构化判定（session_end 吸收）', () => {
    const dialect = createCliDialect();
    const line = JSON.stringify({
      jsonrpc: '2.0',
      method: 'session/update',
      params: { sessionId: 's1', update: { sessionUpdate: 'session_end', stopReason: 'end_turn' } },
    });
    expect(dialect.classify(CodeCli.KIMI_CODE, line)).toEqual({ action: 'absorb', signal: 'session_end' });
  });
});

describe('classifyStructuralLine', () => {
  it('session_end 变体吸收为 session_end 信号', () => {
    const line = JSON.stringify({
      jsonrpc: '2.0',
      method: 'session/update',
      params: { sessionId: 's1', update: { sessionUpdate: 'session_end' } },
    });
    expect(classifyStructuralLine(line)).toEqual({ action: 'absorb', signal: 'session_end' });
  });

  it('compact 由 _meta 标记识别为 compact_maxtoken', () => {
    const line = JSON.stringify({
      jsonrpc: '2.0',
      method: 'session/update',
      params: { sessionId: 's1', update: { sessionUpdate: 'agent_message_chunk', _meta: { 'codebuddy.ai/compactType': 'emergency-auto' } } },
    });
    expect(classifyStructuralLine(line)).toEqual({ action: 'absorb', signal: 'compact_maxtoken' });
  });

  it('compact 由 messageId 前缀识别为 compact_maxtoken', () => {
    const line = JSON.stringify({
      jsonrpc: '2.0',
      method: 'session/update',
      params: { sessionId: 's1', update: { sessionUpdate: 'agent_message_chunk', messageId: 'compact-maxtoken-s1-1' } },
    });
    expect(classifyStructuralLine(line)).toEqual({ action: 'absorb', signal: 'compact_maxtoken' });
  });

  it('普通 message chunk forward', () => {
    const line = JSON.stringify({
      jsonrpc: '2.0',
      method: 'session/update',
      params: { sessionId: 's1', update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'hi' } } },
    });
    expect(classifyStructuralLine(line)).toEqual({ action: 'forward' });
  });

  it('未知变体 forward（交 SDK 报错）', () => {
    const line = JSON.stringify({
      jsonrpc: '2.0',
      method: 'session/update',
      params: { sessionId: 's1', update: { sessionUpdate: 'future_unknown' } },
    });
    expect(classifyStructuralLine(line)).toEqual({ action: 'forward' });
  });

  it('非 session/update 方法与畸形输入 forward', () => {
    expect(classifyStructuralLine(JSON.stringify({ jsonrpc: '2.0', id: 7, method: 'session/request_permission' }))).toEqual({ action: 'forward' });
    expect(classifyStructuralLine('not json at all')).toEqual({ action: 'forward' });
    expect(classifyStructuralLine('{"method":')).toEqual({ action: 'forward' });
  });
});
