/**
 * @jest-environment node
 */
// info 会话 ID 生成规则单元测试
// info 保留下线执行入口后仍被生产链路复用的确定性会话 ID 生成能力

import { generateSessionId } from '../sessionId';

describe('generateSessionId', () => {
  // info 相同 agentId 与工作目录必须生成稳定会话 ID
  it('应基于 agentId 与工作目录生成稳定 ID', () => {
    expect(generateSessionId('agent-1', '/workspace/test')).toBe(
      'agent-1--workspace-test',
    );
  });

  // info 非法字符统一替换为连字符
  it('应将非法字符替换为连字符', () => {
    expect(generateSessionId('a:b', 'C:\\work space')).toBe(
      'a-b-C--work-space',
    );
  });
});
