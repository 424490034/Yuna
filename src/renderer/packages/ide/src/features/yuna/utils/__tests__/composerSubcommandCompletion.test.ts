/**
 * 斜杠命令子命令补全与输入法保护单测
 */

import type { SlashMenuEntry } from '../../../../../../agent-chat/src/utils/composerSlashCommands';
import {
  buildSubcommandCommandLine,
  filterSubcommandEntries,
  resolveSubcommandCompletion,
} from '../../../../../../agent-chat/src/utils/composerSubcommandCompletion';

/** 构造带子命令的菜单项 */
function loopEntry(): SlashMenuEntry {
  return {
    id: 'yuna-loop',
    name: 'loop',
    descriptionLiteral: '循环执行',
    inlineHint: '[count|duration] [prompt]',
    subcommands: [
      { name: 'stop', description: '停止循环', usage: '' },
      { name: 'status', description: '查看状态' },
    ],
    insert: { type: 'chip', chip: 'loop' },
    source: 'builtin',
  };
}

/** 构造无子命令的菜单项 */
function compactEntry(): SlashMenuEntry {
  return {
    id: 'yuna-compact',
    name: 'compact',
    descriptionLiteral: '压缩上下文',
    inlineHint: '[soft|remote|snapcompact] [focus]',
    insert: { type: 'chip', chip: 'compact' },
    source: 'builtin',
  };
}

describe('resolveSubcommandCompletion', () => {
  const entries = [loopEntry(), compactEntry()];

  it('命令名后的空格触发子命令补全（查询为空）', () => {
    expect(resolveSubcommandCompletion('/loop ', 6, entries)).toEqual({
      commandName: 'loop',
      query: '',
      start: 0,
      tokenStart: 6,
      tokenEnd: 6,
    });
  });

  it('子命令前缀过滤且支持中文输入法全角斜杠', () => {
    expect(resolveSubcommandCompletion('/loop st', 8, entries)).toMatchObject({
      commandName: 'loop',
      query: 'st',
      start: 0,
      tokenStart: 6,
      tokenEnd: 8,
    });
    expect(resolveSubcommandCompletion('／loop st', 8, entries)?.commandName).toBe('loop');
  });

  it('无子命令或非命令 token 不触发', () => {
    expect(resolveSubcommandCompletion('/compact ', 9, entries)).toBeNull();
    expect(resolveSubcommandCompletion('/unknown st', 11, entries)).toBeNull();
    expect(resolveSubcommandCompletion('/loop', 5, entries)).toBeNull();
  });

  it('subcommandOptional 空前缀不触发，输入前缀后恢复', () => {
    const optionalEntry: SlashMenuEntry = { ...loopEntry(), subcommandOptional: true };
    const optionalEntries = [optionalEntry];
    expect(resolveSubcommandCompletion('/loop ', 6, optionalEntries)).toBeNull();
    expect(resolveSubcommandCompletion('/loop st', 8, optionalEntries)).toMatchObject({
      commandName: 'loop',
      query: 'st',
    });
  });

  it('隔行/句中命令同样可补全，替换范围只覆盖子命令 token', () => {
    const text = '第一行\n/loop st 说明';
    const caret = text.indexOf('/loop st') + '/loop st'.length;
    expect(resolveSubcommandCompletion(text, caret, entries)).toMatchObject({
      commandName: 'loop',
      query: 'st',
      start: text.indexOf('/loop'),
      tokenStart: text.indexOf('/loop') + '/loop '.length,
      tokenEnd: caret,
    });
  });
});

describe('buildSubcommandCommandLine', () => {
  it('组装带前导斜杠的完整命令行', () => {
    expect(buildSubcommandCommandLine('loop', 'stop')).toBe('/loop stop');
    expect(buildSubcommandCommandLine('loop', 'status')).toBe('/loop status');
  });
});

describe('filterSubcommandEntries', () => {
  const entry = loopEntry();

  it('按前缀过滤并保留描述与用法', () => {
    expect(filterSubcommandEntries(entry, 's').map((item) => item.name)).toEqual(['stop', 'status']);
    expect(filterSubcommandEntries(entry, 'st')).toHaveLength(2);
    expect(filterSubcommandEntries(entry, 'x')).toEqual([]);
  });

  it('无子命令返回空数组', () => {
    expect(filterSubcommandEntries(compactEntry(), '')).toEqual([]);
  });
});
