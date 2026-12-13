/**
 * 内置斜杠命令解析单测（规范名、别名、参数）
 */

import { listBuiltinSlashCommands, resolveBuiltinSlashCommand } from '../builtinSlashCommands';

describe('resolveBuiltinSlashCommand', () => {
  it('识别规范名与别名', () => {
    expect(resolveBuiltinSlashCommand('/compact')?.name).toBe('compact');
    expect(resolveBuiltinSlashCommand('/context')?.name).toBe('context');
    expect(resolveBuiltinSlashCommand('/上下文')?.name).toBe('context');
    expect(resolveBuiltinSlashCommand('/export')?.name).toBe('export');
    expect(resolveBuiltinSlashCommand('/导出')?.name).toBe('export');
    expect(resolveBuiltinSlashCommand('/share')?.name).toBe('share');
    expect(resolveBuiltinSlashCommand('/分享')?.name).toBe('share');
    expect(resolveBuiltinSlashCommand('/speak')?.name).toBe('speak');
    expect(resolveBuiltinSlashCommand('/朗读')?.name).toBe('speak');
    expect(resolveBuiltinSlashCommand('/transcribe a.mp3')?.name).toBe('transcribe');
    expect(resolveBuiltinSlashCommand('/转写 a.wav')?.name).toBe('transcribe');
    expect(resolveBuiltinSlashCommand('/review')?.name).toBe('review');
    expect(resolveBuiltinSlashCommand('/审查 认证模块')?.name).toBe('review');
    expect(resolveBuiltinSlashCommand('/guided-goal 做一个登录页')?.name).toBe('guided-goal');
    expect(resolveBuiltinSlashCommand('/引导目标 做一个登录页')?.name).toBe('guided-goal');
    expect(resolveBuiltinSlashCommand('/dirs')?.name).toBe('dirs');
  });

  it('保留参数并过滤空词元', () => {
    expect(resolveBuiltinSlashCommand('/export  json ')).toEqual({
      name: 'export',
      args: ['json'],
    });
    expect(resolveBuiltinSlashCommand('/compact  ')).toEqual({ name: 'compact', args: [] });
    expect(resolveBuiltinSlashCommand('/compact soft 保留接口')).toEqual({
      name: 'compact',
      args: ['soft', '保留接口'],
    });
  });

  it('非内置命令返回 null', () => {
    expect(resolveBuiltinSlashCommand('/unknown')).toBeNull();
    expect(resolveBuiltinSlashCommand('compact')).toBeNull();
    expect(resolveBuiltinSlashCommand('/')).toBeNull();
    expect(resolveBuiltinSlashCommand('   ')).toBeNull();
  });

  it('大小写不敏感', () => {
    expect(resolveBuiltinSlashCommand('/EXPORT json')?.name).toBe('export');
  });

  it('loop 命令主进程本地注册（含参数透传）', () => {
    expect(resolveBuiltinSlashCommand('/loop 10 修复测试')).toEqual({
      name: 'loop',
      args: ['10', '修复测试'],
    });
    expect(resolveBuiltinSlashCommand('/LOOP')?.name).toBe('loop');
    expect(resolveBuiltinSlashCommand('/loop stop')).toEqual({ name: 'loop', args: ['stop'] });
    expect(resolveBuiltinSlashCommand('/loop停止')).toBeNull();
  });

  it('冒号命名空间等同空白分隔', () => {
    expect(resolveBuiltinSlashCommand('/compact:soft')).toEqual({
      name: 'compact',
      args: ['soft'],
    });
    expect(resolveBuiltinSlashCommand('/review:认证模块')).toEqual({
      name: 'review',
      args: ['认证模块'],
    });
  });

  it('声明不接受参数的命令带参返回拒绝信息', () => {
    const rejected = resolveBuiltinSlashCommand('/context now');
    expect(rejected?.name).toBe('context');
    expect(rejected?.rejection?.code).toBe('args-not-allowed');
    expect(resolveBuiltinSlashCommand('/context')?.rejection).toBeUndefined();
  });
});

describe('listBuiltinSlashCommands', () => {
  it('按规范名升序返回', () => {
    expect(listBuiltinSlashCommands().map((item) => item.name)).toEqual([
      'btw',
      'cleanse',
      'compact',
      'context',
      'debugbundle',
      'dirs',
      'export',
      'guided-goal',
      'loop',
      'pause',
      'resume',
      'review',
      'rewind',
      'share',
      'speak',
      'transcribe',
    ]);
  });

  it('暴露参数提示与子命令元数据', () => {
    const list = listBuiltinSlashCommands();
    const loop = list.find((item) => item.name === 'loop');
    const compact = list.find((item) => item.name === 'compact');
    expect(loop?.inlineHint).toContain('stop');
    expect(loop?.subcommands?.map((item) => item.name)).toContain('stop');
    expect(compact?.inlineHint).toContain('soft');
  });
});
