// info acpTerminalCard 测试：摘要取首条非空行 / 行数统计 / 折叠判定

import { summarizeTerminalText, countTerminalLines, shouldCollapseTerminal } from '../acpTerminalCard';

describe('acpTerminalCard', () => {
  it('摘要取首条非空行', () => {
    expect(summarizeTerminalText('\n  \n$ npm test\nok')).toBe('$ npm test');
    expect(summarizeTerminalText('')).toBe('');
  });

  it('行数统计仅计非空行', () => {
    expect(countTerminalLines('a\n\nb\n  ')).toBe(2);
  });

  it('多行折叠，单行/空不折叠', () => {
    expect(shouldCollapseTerminal('a\nb')).toBe(true);
    expect(shouldCollapseTerminal('only one')).toBe(false);
    expect(shouldCollapseTerminal('')).toBe(false);
  });
});
