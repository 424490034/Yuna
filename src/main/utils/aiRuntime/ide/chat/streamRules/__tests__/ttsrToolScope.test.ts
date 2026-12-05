// info 流中规则工具细粒度作用域单测：路径 glob 编译 + 工具名/后缀门 + ast 快照门
import { createTtsrStreamCoordinator } from '../ttsrStreamCoordinator';
import { resolveTtsrStreamRuleConfig } from '../ttsrSettingsCore';
import {
  compileStreamPathGlob,
  matchesStreamPathGlob,
  toolScopesAllow,
} from '../ttsrToolScopeCore';

describe('ttsrToolScopeCore 路径 glob', () => {
  it('*.ts 命中本层与子目录文件，不命中其他后缀', () => {
    const glob = compileStreamPathGlob('*.ts');
    expect(glob).not.toBeNull();
    expect(matchesStreamPathGlob(glob!, 'a.ts')).toBe(true);
    expect(matchesStreamPathGlob(glob!, 'src/deep/a.ts')).toBe(true);
    expect(matchesStreamPathGlob(glob!, 'a.tsx')).toBe(false);
  });

  it('花括号枚举 *. {ts,tsx} 展开匹配', () => {
    const glob = compileStreamPathGlob('*.{ts,tsx}');
    expect(matchesStreamPathGlob(glob!, 'a.ts')).toBe(true);
    expect(matchesStreamPathGlob(glob!, 'src/a.tsx')).toBe(true);
    expect(matchesStreamPathGlob(glob!, 'a.js')).toBe(false);
  });

  it('**/*.{ts,tsx} 命中多层路径与根文件', () => {
    const glob = compileStreamPathGlob('**/*.{ts,tsx}');
    expect(matchesStreamPathGlob(glob!, 'src/deep/a.ts')).toBe(true);
    expect(matchesStreamPathGlob(glob!, 'a.ts')).toBe(true);
    expect(matchesStreamPathGlob(glob!, 'src/a.go')).toBe(false);
  });

  it('无文件路径时不放行带路径的作用域', () => {
    expect(toolScopesAllow([{ tool: 'edit', glob: '*.ts', pathGlob: compileStreamPathGlob('*.ts')! }], 'edit', undefined)).toBe(false);
    expect(toolScopesAllow([{ tool: 'edit' }], 'edit', undefined)).toBe(true);
    expect(toolScopesAllow([{ tool: 'edit' }], 'bash', 'a.ts')).toBe(false);
    expect(toolScopesAllow([], 'bash', undefined)).toBe(true);
  });
});

describe('ttsrToolScope 流引擎门控', () => {
  /** 构造带工具细粒度作用域的协调器 */
  function coordinatorWithToolRule() {
    return createTtsrStreamCoordinator({
      config: {
        enabled: true,
        rules: [
          {
            name: 'no-any',
            pattern: ': any',
            action: 'warn',
            scope: ['tool'],
            toolScopes: [{ tool: 'edit', glob: '*.{ts,tsx}' }],
          },
        ],
      },
      astMatcher: async () => true,
    });
  }

  it('正文与不匹配工具/后缀不触发，匹配工具+后缀在落定冲刷时命中', () => {
    const coordinator = coordinatorWithToolRule();
    expect(coordinator.push({ streamKey: 'text', source: 'text', delta: ': any' }).matches).toHaveLength(0);
    expect(
      coordinator.push({ streamKey: 'tool:1', source: 'tool', delta: ': any', toolName: 'bash' }).matches,
    ).toHaveLength(0);
    expect(
      coordinator.push({ streamKey: 'tool:2', source: 'tool', delta: ': any', toolName: 'edit' }).matches,
    ).toHaveLength(0);
    // info 文件路径未知的增量不触发；带路径与工具名的落定冲刷扫描全缓冲命中
    const decision = coordinator.push({
      streamKey: 'tool:2',
      source: 'tool',
      delta: '',
      toolName: 'edit',
      filePath: 'src/a.ts',
      final: true,
    });
    expect(decision.matches.map((match) => match.ruleName)).toEqual(['no-any']);
  });

  it('内置 ts-no-any 经设置合并后在 edit .ts 落定冲刷命中', () => {
    const { config } = resolveTtsrStreamRuleConfig({
      snapshot: { streamRules: { enabled: true } },
      env: {},
    });
    const coordinator = createTtsrStreamCoordinator({ config });
    const delta = coordinator.push({
      streamKey: 'tool:x',
      source: 'tool',
      delta: '{"new_string":"const x: any = 1"}',
      toolName: 'edit',
    });
    expect(delta.matches).toHaveLength(0);
    const flush = coordinator.push({
      streamKey: 'tool:x',
      source: 'tool',
      delta: '',
      toolName: 'edit',
      filePath: 'src/a.ts',
      final: true,
    });
    expect(flush.matches.map((match) => match.ruleName)).toContain('ts-no-any');
  });

  it('ast 快照按工具名与后缀门控命中', async () => {
    const coordinator = createTtsrStreamCoordinator({
      config: {
        enabled: true,
        rules: [
          {
            name: 'ast-rule',
            astCondition: 'console.log($A)',
            action: 'warn',
            scope: ['tool'],
            toolScopes: [{ tool: 'write', glob: '*.ts' }],
          },
        ],
      },
      astMatcher: async () => true,
    });
    const missTool = await coordinator.pushAstSnapshot({
      streamKey: 'tool:a',
      snapshot: 'console.log(1)',
      toolName: 'edit',
      filePath: 'a.ts',
    });
    expect(missTool.matches).toHaveLength(0);
    const missExt = await coordinator.pushAstSnapshot({
      streamKey: 'tool:b',
      snapshot: 'console.log(1)',
      toolName: 'write',
      filePath: 'a.go',
    });
    expect(missExt.matches).toHaveLength(0);
    const hit = await coordinator.pushAstSnapshot({
      streamKey: 'tool:c',
      snapshot: 'console.log(1)',
      toolName: 'write',
      filePath: 'a.ts',
    });
    expect(hit.matches.map((match) => match.ruleName)).toEqual(['ast-rule']);
  });
});
