/**
 * C 层回归：工具审批决策、edit 模糊替换、grep 路径拆分与 glob 复杂度校验。
 * 断言真实纯函数行为，不触达文件系统与外部命令。
 */

import {
  resolveApprovalUiKind,
  resolveToolPermissionFromRules,
  type AgentToolPermissionRule,
} from '../../main/utils/aiRuntime/ide/chat/agentApprovalCore';
import { resolveFuzzyEdit } from '../../main/utils/aiRuntime/ide/chat/tools/fuzzyEditCore';
import {
  collectExplicitFileTargets,
  splitGrepPathList,
} from '../../main/utils/aiRuntime/ide/chat/tools/grepRgArgsCore';
import {
  assertSafeGlobPattern,
  MAX_GLOB_PATTERN_LENGTH,
  UnsafeGlobPatternError,
} from '../../main/utils/ai/tools/openclaw/glob/patternGuard';

/** 审批规则样本 */
const approvalRules: AgentToolPermissionRule[] = [
  { behavior: 'deny', toolName: 'run_command', ruleContent: 'rm *' },
  { behavior: 'ask', toolName: 'run_command', ruleContent: 'git push*' },
  { behavior: 'allow', toolName: 'run_command', ruleContent: 'git status' },
];

describe('C 层：工具审批优先级', () => {
  it('deny 优先于 ask 与 allow', () => {
    const call = { name: 'run_command', arguments: { command: 'rm -rf tmp' } };
    expect(resolveToolPermissionFromRules(call, approvalRules)).toBe('deny');
  });

  it('ask 命中时回落默认闸门，未命中规则则委托', () => {
    const askCall = { name: 'run_command', arguments: { command: 'git push origin main' } };
    const plainCall = { name: 'run_command', arguments: { command: 'node build.js' } };
    expect(resolveToolPermissionFromRules(askCall, approvalRules)).toBe('delegate');
    expect(resolveToolPermissionFromRules(plainCall, approvalRules)).toBe('delegate');
  });

  it('allow 仅在无更高优先级命中时生效', () => {
    const call = { name: 'run_command', arguments: { command: 'git status' } };
    expect(resolveToolPermissionFromRules(call, approvalRules)).toBe('allow');
    expect(resolveToolPermissionFromRules(call, [])).toBe('delegate');
  });

  it('审批卡片类型区分 shell 与写文件', () => {
    expect(resolveApprovalUiKind('run_command')).toBe('shell');
    expect(resolveApprovalUiKind('Bash')).toBe('shell');
    expect(resolveApprovalUiKind('write_file')).toBe('write');
  });
});

describe('C 层：edit 模糊替换', () => {
  it('精确命中时返回替换结果与策略', () => {
    const result = resolveFuzzyEdit({
      fileText: 'const alpha = 1;\nconst beta = 2;\n',
      oldString: 'const alpha = 1;',
      newString: 'const alpha = 3;',
      replaceAll: false,
      path: 'src/a.ts',
    });
    expect(result.kind).toBe('replace');
    if (result.kind !== 'replace') {
      return;
    }
    expect(result.matchedNew).toBe('const alpha = 3;');
    expect(result.strategy.length).toBeGreaterThan(0);
  });

  it('完全不存在时返回 not_found 且带定位提示', () => {
    const result = resolveFuzzyEdit({
      fileText: 'const alpha = 1;\n',
      oldString: 'totally unrelated content();',
      newString: 'x',
      replaceAll: false,
      path: 'src/b.ts',
    });
    expect(result.kind).toBe('not_found');
    if (result.kind !== 'not_found') {
      return;
    }
    expect(result.message).toContain('src/b.ts');
  });
});

describe('C 层：read/grep/glob 入参约束', () => {
  it('grep 多路径拆分统一分隔符并去除空项', () => {
    expect(splitGrepPathList('src; lib/; ./a.ts')).toEqual(['src', 'lib', 'a.ts']);
    expect(splitGrepPathList('  ')).toEqual(['.']);
  });

  it('显式文件目标与 glob 目标可区分', () => {
    expect(collectExplicitFileTargets('src/a.ts;lib/;b.md:1-5;*.ts')).toEqual([
      'src/a.ts',
      'b.md',
    ]);
  });

  it('glob 合法模式放行，超长与过深模式拒绝', () => {
    expect(() => assertSafeGlobPattern('src/**/*.ts')).not.toThrow();
    expect(() => assertSafeGlobPattern('*'.repeat(MAX_GLOB_PATTERN_LENGTH + 1))).toThrow(
      UnsafeGlobPatternError,
    );
    expect(() => assertSafeGlobPattern('(((((((a)))))))')).toThrow(UnsafeGlobPatternError);
  });
});
