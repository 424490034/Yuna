/**
 * toolPermissionRules.test — 工具权限规则去重口径
 */
import { dedupeToolPermissionRules } from '../../../../../../agent-chat/src/utils/toolPermissionRules';
import type { AgentToolPermissionRule } from '../../../../../../agent-chat/src/types/agentSettingsTypes';

/** 构造规则 */
const rule = (
  behavior: AgentToolPermissionRule['behavior'],
  toolName: string,
  ruleContent?: string,
  id?: string,
): AgentToolPermissionRule => ({
  behavior,
  toolName,
  ...(ruleContent !== undefined ? { ruleContent } : {}),
  ...(id !== undefined ? { id } : {}),
});

describe('dedupeToolPermissionRules', () => {
  it('按行为、工具名与内容去重并保留首条', () => {
    const first = rule('allow', 'Bash', 'npm test', 'first');
    const result = dedupeToolPermissionRules([
      first,
      rule('allow', 'bash', ' npm test ', 'second'),
      rule('deny', 'Bash', 'npm test', 'third'),
    ]);

    expect(result).toEqual([
      first,
      expect.objectContaining({ behavior: 'deny', id: 'third' }),
    ]);
  });

  it('空内容与缺失内容视为同一条规则', () => {
    const result = dedupeToolPermissionRules([
      rule('ask', 'Write'),
      rule('ask', 'write', ''),
    ]);

    expect(result).toHaveLength(1);
    expect(result[0].toolName).toBe('Write');
  });
});
