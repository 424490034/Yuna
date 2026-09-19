// info 终端回读输出截断测试
// info 覆盖：短输出透传、超长保留尾部并标注省略字符数
// info baseTools 引用链含窗口创建等重依赖，测试中以最小桩替换

jest.mock('../../shared/baseTools', () => ({
  __esModule: true,
  getBaseTools: () => [],
}));

import { truncateTerminalOutput } from '../terminalTools';

describe('truncateTerminalOutput', () => {
  it('短于上限时原样返回', () => {
    const text = 'hello terminal';
    expect(truncateTerminalOutput(text)).toBe(text);
  });

  it('等于上限时原样返回', () => {
    const text = 'a'.repeat(30_000);
    expect(truncateTerminalOutput(text)).toBe(text);
  });

  it('超长时保留尾部并标注省略字符数', () => {
    // info 头部含唯一标记（应被丢弃），尾部含唯一标记（应保留）
    const head = 'HEAD-MARKER-' + 'x'.repeat(50_000);
    const tail = 'TAIL-MARKER';
    const text = head + tail;
    const result = truncateTerminalOutput(text, 30_000);
    expect(result).toContain('已省略前');
    expect(result).toContain(`${text.length - 30_000} 字符`);
    // info 尾部内容完整保留
    expect(result.endsWith(tail)).toBe(true);
    // info 头部唯一标记被丢弃
    expect(result).not.toContain('HEAD-MARKER');
  });

  it('空字符串原样返回', () => {
    expect(truncateTerminalOutput('')).toBe('');
  });
});
