/**
 * marketLocalCore 单测：规则/命令合并、类型筛选与关键词过滤。
 */

import { buildLocalItems, filterLocalItems } from '../../../../../../../../agent-chat/src/components/settings/market/marketLocalCore';
import type {
  AgentCommand,
  AgentRule,
} from '../../../../../../../../agent-chat/src/types/agentSettingsTypes';

/** 构造规则 */
function makeRule(patch: Partial<AgentRule> = {}): AgentRule {
  return {
    id: 'r1',
    name: '代码风格',
    content: '统一使用单引号',
    scope: 'always',
    enabled: true,
    origin: 'project',
    ...patch,
  };
}

/** 构造命令 */
function makeCommand(patch: Partial<AgentCommand> = {}): AgentCommand {
  return {
    id: 'c1',
    name: '部署',
    description: '部署到测试环境',
    slash: 'deploy',
    body: 'run deploy',
    origin: 'user',
    ...patch,
  };
}

describe('buildLocalItems', () => {
  it('合并规则与命令并标注类型', () => {
    const items = buildLocalItems([makeRule()], [makeCommand()]);
    expect(items).toHaveLength(2);
    expect(items[0]).toMatchObject({ id: 'rule:r1', type: 'rule' });
    expect(items[1]).toMatchObject({ id: 'command:c1', type: 'command' });
  });

  it('命令缺描述时回退正文摘要', () => {
    const items = buildLocalItems([], [makeCommand({ description: undefined })]);
    expect(items[0].description).toContain('run deploy');
  });
});

describe('filterLocalItems', () => {
  const items = buildLocalItems([makeRule()], [makeCommand()]);

  it('按类型筛选', () => {
    expect(filterLocalItems(items, 'rule', '')).toHaveLength(1);
    expect(filterLocalItems(items, 'command', '')).toHaveLength(1);
    expect(filterLocalItems(items, 'all', '')).toHaveLength(2);
  });

  it('按关键词匹配名称或描述', () => {
    expect(filterLocalItems(items, 'all', '部署')).toHaveLength(1);
    expect(filterLocalItems(items, 'all', '单引号')).toHaveLength(1);
    expect(filterLocalItems(items, 'all', '不存在')).toHaveLength(0);
  });
});
