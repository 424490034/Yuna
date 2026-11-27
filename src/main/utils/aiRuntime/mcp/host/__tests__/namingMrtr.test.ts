/**
 * @jest-environment node
 */
// info 工具命名双向映射与 MRTR 探测辅助测试
import { isInputRequiredResult, requestStateOf } from '../protocol';
import { isModelToolNameForServer, toModelToolName, toRawToolName } from '../toolNaming';

describe('MRTR 探测', () => {
  it('识别 input_required 并读取 requestState', () => {
    expect(isInputRequiredResult({ resultType: 'input_required', requestState: 's1' })).toBe(true);
    expect(requestStateOf({ resultType: 'input_required', requestState: 's1' })).toBe('s1');
    expect(isInputRequiredResult({ resultType: 'complete' })).toBe(false);
    expect(requestStateOf({ resultType: 'complete' })).toBeUndefined();
  });
});

describe('工具命名双向映射', () => {
  it('生成模型可见名并兼容双下划线/单下划线回收', () => {
    expect(toModelToolName('my server', 'fetch data')).toBe('mcp__my_server_fetch_data');
    expect(toRawToolName('my server', 'mcp__my_server_fetch_data')).toBe('fetch_data');
    expect(toRawToolName('my server', 'mcp__my_server__fetch_data')).toBe('fetch_data');
    expect(toRawToolName('my server', 'fetch_data')).toBe('fetch_data');
  });

  it('按 server 判定可见名归属', () => {
    expect(isModelToolNameForServer('my server', 'mcp__my_server_fetch')).toBe(true);
    expect(isModelToolNameForServer('my server', 'mcp__other_fetch')).toBe(false);
    expect(isModelToolNameForServer('my server', 'fetch')).toBe(false);
  });
});
