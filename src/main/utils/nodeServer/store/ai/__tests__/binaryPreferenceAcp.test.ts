// info BinaryPreferenceStore acpEnabled 读写测试
// info 聚焦纯函数 mergeAcpEnabled（store 方法为薄封装，join 逻辑由其承载）

import { mergeAcpEnabled } from '../binaryPreference';
import type { CodeCliToolState } from '../../../../../../shared/types/codeCli';

// info 构造最小工具状态
function makeState(overrides?: Partial<CodeCliToolState>): CodeCliToolState {
  return {
    providers: {},
    current: null,
    installStatus: 'installed',
    ...overrides,
  };
}

describe('mergeAcpEnabled', () => {
  // info 默认开启（false → true）
  it('开启：existing 无 acpEnabled 字段时返回 acpEnabled: true', () => {
    const toolStates = { 'claude-code': makeState() };
    const result = mergeAcpEnabled(toolStates, 'claude-code', true);
    expect(result['claude-code']).toEqual({ ...makeState(), acpEnabled: true });
  });

  // info 关闭：显式写入 false（默认关闭语义由读取方兜底）
  it('关闭：覆盖既有 true 为 false', () => {
    const toolStates = { 'claude-code': makeState({ acpEnabled: true }) };
    const result = mergeAcpEnabled(toolStates, 'claude-code', false);
    expect(result['claude-code']?.acpEnabled).toBe(false);
  });

  // info 不影响其他工具与其他字段
  it('其他工具与字段保持不变', () => {
    const toolStates = {
      'claude-code': makeState({ acpEnabled: true, version: '2.0.1' }),
      'opencode': makeState({ acpEnabled: false }),
    };
    const result = mergeAcpEnabled(toolStates, 'qwen-code', true);
    expect(result['claude-code']).toEqual(makeState({ acpEnabled: true, version: '2.0.1' }));
    expect(result['opencode']).toEqual(makeState({ acpEnabled: false }));
    expect(result['qwen-code']?.acpEnabled).toBe(true);
  });

  // info 目标工具不存在时新建条目
  it('目标工具状态缺失时新建仅含 acpEnabled 的条目', () => {
    const result = mergeAcpEnabled({}, 'qwen-code', true);
    expect(result['qwen-code']).toEqual({ providers: {}, current: null, installStatus: 'not-installed', acpEnabled: true });
  });
});
