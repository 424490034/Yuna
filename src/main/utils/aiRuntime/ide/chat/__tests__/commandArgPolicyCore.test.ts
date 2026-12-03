/**
 * 命令参数策略核心单测：斜杠调用解析、参数校验与子命令补全门控
 */

import {
  parseSlashInvocation,
  shouldOfferSubcommandCompletion,
  validateCommandArgs,
} from '../commandArgPolicyCore';

describe('parseSlashInvocation', () => {
  it('空白分隔解析命令与参数', () => {
    expect(parseSlashInvocation('/foo bar baz')).toEqual({
      name: 'foo',
      args: 'bar baz',
      colonNamespaced: false,
    });
  });

  it('冒号命名空间解析为命令名与参数', () => {
    expect(parseSlashInvocation('/foo:bar')).toEqual({
      name: 'foo',
      args: 'bar',
      colonNamespaced: true,
    });
    expect(parseSlashInvocation('/foo:bar baz')).toEqual({
      name: 'foo',
      args: 'bar baz',
      colonNamespaced: true,
    });
  });

  it('裸命令参数为空串', () => {
    expect(parseSlashInvocation('/foo')).toEqual({
      name: 'foo',
      args: '',
      colonNamespaced: false,
    });
  });

  it('非斜杠、空正文与空命令名返回 null', () => {
    expect(parseSlashInvocation('foo bar')).toBeNull();
    expect(parseSlashInvocation('/')).toBeNull();
    expect(parseSlashInvocation('/:bar')).toBeNull();
  });
});

describe('validateCommandArgs', () => {
  it('声明不接受参数时带参被拒', () => {
    expect(validateCommandArgs({ allowArgs: false, args: 'extra' })).toEqual({
      ok: false,
      reason: 'args-not-allowed',
      message: '该命令不接受参数，请检查用法。',
    });
  });

  it('不接受参数但无参或纯空白时通过', () => {
    expect(validateCommandArgs({ allowArgs: false, args: '' }).ok).toBe(true);
    expect(validateCommandArgs({ allowArgs: false, args: '   ' }).ok).toBe(true);
  });

  it('缺省或显式允许参数时通过', () => {
    expect(validateCommandArgs({ args: 'extra' }).ok).toBe(true);
    expect(validateCommandArgs({ allowArgs: true, args: 'extra' }).ok).toBe(true);
  });
});

describe('shouldOfferSubcommandCompletion', () => {
  it('无子命令时不提供补全', () => {
    expect(shouldOfferSubcommandCompletion({ subcommands: [], query: '' })).toBe(false);
    expect(shouldOfferSubcommandCompletion({ query: 's' })).toBe(false);
  });

  it('普通子命令在空前缀时提供补全', () => {
    expect(
      shouldOfferSubcommandCompletion({
        subcommands: [{ name: 'stop' }],
        query: '',
      }),
    ).toBe(true);
  });

  it('subcommandOptional 时空前缀不提供补全，输入前缀后恢复', () => {
    const input = {
      subcommands: [{ name: 'stop' }],
      subcommandOptional: true,
    };
    expect(shouldOfferSubcommandCompletion({ ...input, query: '' })).toBe(false);
    expect(shouldOfferSubcommandCompletion({ ...input, query: 's' })).toBe(true);
  });
});
