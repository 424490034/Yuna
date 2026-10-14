// info CliDialect 测试：默认 forward / absorb 注册命中 / 未识别 forward

import { createCliDialect } from '../dialect';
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
});
