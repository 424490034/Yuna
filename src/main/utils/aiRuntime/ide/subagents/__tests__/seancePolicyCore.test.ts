/**
 * seancePolicyCore 单测 — 只读聚焦会话策略核心（纯逻辑层）
 * 覆盖：别名判定、profile 激活、只读工具面收敛、任务契约声明、
 * 派发契约校验、冷复活契约（策略在恢复后仍生效）
 */

import {
  SEANCE_AGENT_NAME,
  SEANCE_TASK_CONTRACT,
  SEANCE_TOOL_NAMES,
  filterToolsForSeance,
  isSeanceType,
  resolveSeanceProfile,
  resolveSeanceReviveContract,
  validateSeanceDispatchInput,
} from '../seancePolicyCore';

describe('isSeanceType', () => {
  it('大小写不敏感命中 seance 别名', () => {
    expect(isSeanceType('seance')).toBe(true);
    expect(isSeanceType('Seance')).toBe(true);
    expect(isSeanceType('  seance  ')).toBe(true);
  });

  it('普通委派类型与空值不命中', () => {
    expect(isSeanceType('explore')).toBe(false);
    expect(isSeanceType('reviewer')).toBe(false);
    expect(isSeanceType('')).toBe(false);
    expect(isSeanceType(undefined)).toBe(false);
    expect(isSeanceType(null)).toBe(false);
  });
});

describe('resolveSeanceProfile', () => {
  it('裸别名（无匹配定义）激活只读聚焦会话', () => {
    expect(
      resolveSeanceProfile({ hasMatchedDefinition: false, subagentType: 'seance' }),
    ).toBe(true);
  });

  it('命中用户定义的 seance 按普通任务运行（自定义覆盖优先）', () => {
    expect(
      resolveSeanceProfile({ hasMatchedDefinition: true, subagentType: 'seance' }),
    ).toBe(false);
  });

  it('非 seance 类型不激活', () => {
    expect(
      resolveSeanceProfile({ hasMatchedDefinition: false, subagentType: 'explore' }),
    ).toBe(false);
    expect(
      resolveSeanceProfile({ hasMatchedDefinition: true, subagentType: 'reviewer' }),
    ).toBe(false);
    expect(resolveSeanceProfile({ hasMatchedDefinition: false, subagentType: '' })).toBe(
      false,
    );
  });
});

describe('filterToolsForSeance', () => {
  /** 模拟 buildIdeToolSet 全量工具面 */
  const allTools = [
    'read_file',
    'list_dir',
    'glob',
    'grep',
    'view_image',
    'lsp_diagnostics',
    'lsp',
    'web__search',
    'web__fetch',
    'memory_read',
    'list_mcp_resources',
    'read_mcp_resource',
    'write_file',
    'edit_file',
    'run_command',
    'terminal',
    'browser_control',
    'TaskCreate',
  ];

  it('只保留只读检索面（禁写/禁执行/禁派发/禁记忆/禁 MCP 资源）', () => {
    const result = filterToolsForSeance(allTools);
    expect(result).toContain('read_file');
    expect(result).toContain('glob');
    expect(result).toContain('grep');
    expect(result).toContain('list_dir');
    expect(result).not.toContain('write_file');
    expect(result).not.toContain('edit_file');
    expect(result).not.toContain('run_command');
    expect(result).not.toContain('terminal');
    expect(result).not.toContain('TaskCreate');
    expect(result).not.toContain('memory_read');
    expect(result).not.toContain('list_mcp_resources');
  });

  it('交集语义：白名单中不存在于现有集合的名单项不虚构', () => {
    expect(filterToolsForSeance(['read_file', 'nonexistent_tool'])).toEqual([
      'read_file',
    ]);
  });

  it('不修改入参数组（宿主工具面不被破坏）', () => {
    const host = ['read_file', 'write_file'];
    filterToolsForSeance(host);
    expect(host).toEqual(['read_file', 'write_file']);
  });
});

describe('SEANCE_TASK_CONTRACT', () => {
  it('对外声明只读契约：只读、禁二次派发、工具面与白名单一致', () => {
    expect(SEANCE_TASK_CONTRACT.readOnly).toBe(true);
    expect(SEANCE_TASK_CONTRACT.spawnAllowed).toBe(false);
    expect(SEANCE_TASK_CONTRACT.agentName).toBe(SEANCE_AGENT_NAME);
    expect(SEANCE_TASK_CONTRACT.toolNames).toEqual(SEANCE_TOOL_NAMES);
    expect(SEANCE_TASK_CONTRACT.note.length).toBeGreaterThan(0);
  });
});

describe('validateSeanceDispatchInput', () => {
  it('keep-alive 驻留与聚焦会话互斥（拒绝并返回说明）', () => {
    const error = validateSeanceDispatchInput({ keepAlive: true });
    expect(error).toBeTruthy();
    expect(error).toContain(SEANCE_AGENT_NAME);
  });

  it('普通派发输入通过校验', () => {
    expect(validateSeanceDispatchInput({})).toBeNull();
    expect(validateSeanceDispatchInput({ keepAlive: false })).toBeNull();
  });
});

describe('resolveSeanceReviveContract', () => {
  it('只读记录返回复活契约（只读标记 + 委派类型 + 只读工具面）', () => {
    const contract = resolveSeanceReviveContract({
      subagentType: 'seance',
      task: '继续整理发现',
    });
    expect(contract).not.toBeNull();
    expect(contract?.readOnly).toBe(true);
    expect(contract?.agentName).toBe('seance');
    expect(contract?.toolNames).toEqual(SEANCE_TOOL_NAMES);
  });

  it('非只读记录返回 null（不改变既有恢复行为）', () => {
    expect(
      resolveSeanceReviveContract({ subagentType: 'explore', task: '探查' }),
    ).toBeNull();
    expect(resolveSeanceReviveContract({ task: '普通任务' })).toBeNull();
    expect(resolveSeanceReviveContract({ subagentType: '', task: '' })).toBeNull();
  });
});
