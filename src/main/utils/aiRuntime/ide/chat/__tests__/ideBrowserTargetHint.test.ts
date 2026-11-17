// info IDE 接管端点提示单测：主进程按 DevToolsActivePort 端口生成字符串 app 提示

const mockPort = { value: null as number | null };

jest.mock('../../browser/aiBrowserFlag', () => ({
  readDevToolsActivePort: () => mockPort.value,
}));

import { appendIdeBrowserTargetHint } from '../ideBrowserTargetHint';

describe('appendIdeBrowserTargetHint', () => {
  beforeEach(() => {
    mockPort.value = null;
  });

  it('端点不可用时原样返回描述', () => {
    expect(appendIdeBrowserTargetHint('base')).toBe('base');
  });

  it('端点可用时追加真实 CDP URL 提示', () => {
    mockPort.value = 51234;
    const description = appendIdeBrowserTargetHint('base');
    expect(description).toContain('base');
    expect(description).toContain('app="http://127.0.0.1:51234"');
  });
});
