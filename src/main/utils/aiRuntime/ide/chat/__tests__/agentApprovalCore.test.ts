import {
  isSafeShellCommandForAutoApprove,
  resolveToolPermissionFromRules,
  shouldGateShellCommand,
  shouldGateWriteTool,
  resolveApprovalUiKind,
} from '../agentApprovalCore';

/** resolveToolPermissionFromRules：deny > ask > allow 优先级与匹配语义 */
describe('resolveToolPermissionFromRules', () => {
  const rules = [
    { behavior: 'deny', toolName: 'run_command', ruleContent: 'rm *' },
    { behavior: 'ask', toolName: 'run_command', ruleContent: 'git push*' },
    { behavior: 'allow', toolName: 'run_command', ruleContent: 'git status' },
    { behavior: 'allow', toolName: 'write_*', ruleContent: 'docs/*' },
  ] as never[];

  it('deny wins over ask and allow', () => {
    const call = { name: 'run_command', arguments: { command: 'rm -rf tmpx' } };
    expect(resolveToolPermissionFromRules(call, rules)).toBe('deny');
  });

  it('ask wins over allow (delegates to default gate instead of auto-allow)', () => {
    const call = { name: 'run_command', arguments: { command: 'git push origin main' } };
    expect(resolveToolPermissionFromRules(call, rules)).toBe('delegate');
  });

  it('allow passes when no deny/ask matches', () => {
    const call = { name: 'run_command', arguments: { command: 'git status' } };
    expect(resolveToolPermissionFromRules(call, rules)).toBe('allow');
  });

  it('returns delegate when no rule matches', () => {
    const call = { name: 'run_command', arguments: { command: 'node build.js' } };
    expect(resolveToolPermissionFromRules(call, rules)).toBe('delegate');
  });

  it('empty or missing rules always delegate', () => {
    const call = { name: 'run_command', arguments: { command: 'anything' } };
    expect(resolveToolPermissionFromRules(call, [])).toBe('delegate');
    expect(resolveToolPermissionFromRules(call, undefined)).toBe('delegate');
  });

  it('ask degrades to deny with avoidPermissionPrompts', () => {
    const call = { name: 'run_command', arguments: { command: 'git push origin main' } };
    expect(
      resolveToolPermissionFromRules(call, rules, { avoidPermissionPrompts: true }),
    ).toBe('deny');
  });

  it('wildcard tool name matches prefix', () => {
    const call = { name: 'write_file', arguments: { path: 'docs/a.md' } };
    expect(resolveToolPermissionFromRules(call, rules)).toBe('allow');
  });

  /** debug 规则匹配：action 精确语义（与引擎只读/执行分级一致） */
  describe('debug rule matching', () => {
    const debugAllowAny = [
      { behavior: 'allow', toolName: 'debug', ruleContent: 'launch' },
    ] as never[];

    /** action 精确命中：ruleContent 与 params.action 全等 */
    it('allow 规则按 action 精确匹配放行', () => {
      const call = { name: 'debug', arguments: { action: 'launch', program: 'app.py' } };
      expect(resolveToolPermissionFromRules(call, debugAllowAny)).toBe('allow');
    });

    /** action 不一致不放行（launch 规则不豁免 evaluate） */
    it('action 不一致时不命中', () => {
      const call = { name: 'debug', arguments: { action: 'evaluate', expression: '1+1' } };
      expect(resolveToolPermissionFromRules(call, debugAllowAny)).toBe('delegate');
    });

    /** 通配 action：`*` 豁免全部执行类 action */
    it('通配 ruleContent=* 豁免全部 action', () => {
      const wildcard = [
        { behavior: 'allow', toolName: 'debug', ruleContent: '*' },
      ] as never[];
      const call = { name: 'debug', arguments: { action: 'terminate' } };
      expect(resolveToolPermissionFromRules(call, wildcard)).toBe('allow');
    });

    /** 真实落库形态：「始终允许」ruleContent=审批摘要串（首 token 为 action），同 action 再调用命中 */
    it('摘要串形态规则按首 token（action）命中', () => {
      const always = [
        {
          behavior: 'allow',
          toolName: 'debug',
          ruleContent: 'launch d:/code/me/yuan-platform/.yuna/tmp/debug-smoke.py debugpy',
        },
      ] as never[];
      const call = {
        name: 'debug',
        arguments: { action: 'launch', program: 'd:/code/me/yuan-platform/.yuna/tmp/debug-smoke.py', adapter: 'debugpy' },
      };
      expect(resolveToolPermissionFromRules(call, always)).toBe('allow');
    });

    /** 只读 action 无规则时本来就不弹门（调试门只管执行类），规则层不做只读特判 */
    it('缺 action 参数时不命中精确规则', () => {
      const call = { name: 'debug', arguments: {} };
      expect(resolveToolPermissionFromRules(call, debugAllowAny)).toBe('delegate');
    });
  });

  it('glob rule content matches via minimatch semantics', () => {
    const call = { name: 'run_command', arguments: { command: 'git commit -m x' } };
    // 'git push*' 不匹配；'rm *' 不匹配 → delegate
    const permit = [
      { behavior: 'allow', toolName: 'run_command', ruleContent: 'git commit*' },
    ] as never[];
    expect(resolveToolPermissionFromRules(call, permit)).toBe('allow');
  });

  it("single '*' does not cross path separators (minimatch segment semantics)", () => {
    // info ：单 '*' 不跨 '/'，allow 规则不得意外放行多段路径
    const writeRules = [
      { behavior: 'allow', toolName: 'write_file', ruleContent: 'docs/*' },
    ] as never[];
    const call = (path: string) => ({
      name: 'write_file',
      arguments: { file_path: path },
    });
    expect(resolveToolPermissionFromRules(call('docs/a.md'), writeRules)).toBe('allow');
    expect(resolveToolPermissionFromRules(call('docs/sub/a.md'), writeRules)).toBe('delegate');
  });

  it("'**' crosses path segments (globstar semantics)", () => {
    const writeRules = [
      { behavior: 'allow', toolName: 'write_file', ruleContent: 'docs/**' },
    ] as never[];
    const call = {
      name: 'write_file',
      arguments: { file_path: 'docs/sub/deep/a.md' },
    };
    expect(resolveToolPermissionFromRules(call, writeRules)).toBe('allow');
  });

  it('relPath argument (IDE builtin write tools) matches path rules', () => {
    // info：IDE 自建写类工具路径参数名为 relPath，按路径配置的规则须同样命中
    const writeRules = [
      { behavior: 'allow', toolName: 'write_file', ruleContent: 'docs/**' },
    ] as never[];
    expect(
      resolveToolPermissionFromRules(
        { name: 'write_file', arguments: { relPath: 'docs/a.md' } },
        writeRules,
      ),
    ).toBe('allow');
    expect(
      resolveToolPermissionFromRules(
        { name: 'edit_file', arguments: { relPath: 'docs/sub/a.md' } },
        [
          { behavior: 'deny', toolName: 'edit_file', ruleContent: 'docs/sub/*' },
        ] as never[],
      ),
    ).toBe('deny');
  });
});

/** 规则工具名别名归一：渲染层旧名/通用名等价主进程实际工具名 */
describe('rule tool name alias normalization', () => {
  const bashAllow = [{ behavior: 'allow', toolName: 'Bash' }] as never[];

  it("'Bash' rule matches run_command", () => {
    const call = { name: 'run_command', arguments: { command: 'git status' } };
    expect(resolveToolPermissionFromRules(call, bashAllow)).toBe('allow');
  });

  it("'Bash' rule matches terminal", () => {
    const call = { name: 'terminal', arguments: { command: 'git status' } };
    expect(resolveToolPermissionFromRules(call, bashAllow)).toBe('allow');
  });

  it("lowercase 'bash' rule also matches", () => {
    const rules = [{ behavior: 'allow', toolName: 'bash' }] as never[];
    const call = { name: 'run_command', arguments: { command: 'git status' } };
    expect(resolveToolPermissionFromRules(call, rules)).toBe('allow');
  });

  it("'Write' rule matches write_file and 'Edit' matches edit_file", () => {
    const writeRules = [{ behavior: 'allow', toolName: 'Write' }] as never[];
    const editRules = [{ behavior: 'allow', toolName: 'Edit' }] as never[];
    expect(
      resolveToolPermissionFromRules(
        { name: 'write_file', arguments: { file_path: 'a.md' } },
        writeRules,
      ),
    ).toBe('allow');
    expect(
      resolveToolPermissionFromRules(
        { name: 'edit_file', arguments: { file_path: 'a.md' } },
        editRules,
      ),
    ).toBe('allow');
  });

  it("'Bash' rule does not match unrelated tools", () => {
    const call = { name: 'write_file', arguments: { file_path: 'a.md' } };
    expect(resolveToolPermissionFromRules(call, bashAllow)).toBe('delegate');
  });

  it("alias deny keeps deny precedence over exact allow", () => {
    const rules = [
      { behavior: 'deny', toolName: 'Bash', ruleContent: 'rm *' },
      { behavior: 'allow', toolName: 'run_command' },
    ] as never[];
    const call = { name: 'run_command', arguments: { command: 'rm -rf x' } };
    expect(resolveToolPermissionFromRules(call, rules)).toBe('deny');
  });

  it("'Bash' rule content applies command matching to terminal calls", () => {
    const rules = [
      { behavior: 'allow', toolName: 'Bash', ruleContent: 'git status' },
    ] as never[];
    expect(
      resolveToolPermissionFromRules(
        { name: 'terminal', arguments: { command: 'git status' } },
        rules,
      ),
    ).toBe('allow');
    expect(
      resolveToolPermissionFromRules(
        { name: 'terminal', arguments: { command: 'node build.js' } },
        rules,
      ),
    ).toBe('delegate');
  });
});

/** isSafeShellCommandForAutoApprove：低风险命令白名单 */
describe('isSafeShellCommandForAutoApprove', () => {
  it('allows read-only git and package-manager test/lint/build commands', () => {
    expect(isSafeShellCommandForAutoApprove('git status')).toBe(true);
    expect(isSafeShellCommandForAutoApprove('git diff HEAD')).toBe(true);
    expect(isSafeShellCommandForAutoApprove('git log --oneline -5')).toBe(true);
    expect(isSafeShellCommandForAutoApprove('pnpm run test')).toBe(true);
    expect(isSafeShellCommandForAutoApprove('npm test')).toBe(true);
    expect(isSafeShellCommandForAutoApprove('npx eslint src')).toBe(true);
  });

  it('rejects mutating or unknown commands', () => {
    expect(isSafeShellCommandForAutoApprove('git push origin main')).toBe(false);
    expect(isSafeShellCommandForAutoApprove('rm -rf /')).toBe(false);
    expect(isSafeShellCommandForAutoApprove('npm publish')).toBe(false);
    expect(isSafeShellCommandForAutoApprove('')).toBe(false);
  });
});

/** shouldGateShellCommand：Bash 三档策略判定（规则 delegate 之后） */
describe('shouldGateShellCommand', () => {
  const base = {
    confirmWrites: false,
    mistakeLimitEnabled: true,
    mistakeThreshold: 5,
    shellPermissionMode: 'rules' as const,
    skipSafeShellCommandsConfirm: true,
    shouldAvoidPermissionPrompts: false,
    toolPermissionRules: [],
  };

  it('rules mode skips confirmation for safe commands by default', () => {
    expect(
      shouldGateShellCommand(base, 'git status'),
    ).toBe(false);
  });

  it('rules mode gates unsafe commands', () => {
    expect(shouldGateShellCommand(base, 'rm -rf /tmp/x')).toBe(true);
  });

  it('rules mode with skipSafe=false gates everything', () => {
    expect(
      shouldGateShellCommand(
        { ...base, skipSafeShellCommandsConfirm: false },
        'git status',
      ),
    ).toBe(true);
  });

  it('always mode never gates', () => {
    expect(
      shouldGateShellCommand({ ...base, shellPermissionMode: 'always' }, 'rm -rf /'),
    ).toBe(false);
  });

  it('ask_every_time always gates', () => {
    expect(
      shouldGateShellCommand(
        { ...base, shellPermissionMode: 'ask_every_time' },
        'git status',
      ),
    ).toBe(true);
  });

  it('always mode never gates, even for critical commands', () => {
    expect(
      shouldGateShellCommand({ ...base, shellPermissionMode: 'always' }, 'git push origin main'),
    ).toBe(false);
  });
});

/** shouldGateWriteTool：写类工具三档闸门（与 run_command 语义一致） */
describe('shouldGateWriteTool', () => {
  const base = {
    confirmWrites: false,
    mistakeLimitEnabled: true,
    mistakeThreshold: 5,
    shellPermissionMode: 'rules' as const,
    skipSafeShellCommandsConfirm: true,
    shouldAvoidPermissionPrompts: false,
    toolPermissionRules: [],
  };

  it('rules mode follows confirmWrites switch', () => {
    expect(shouldGateWriteTool(base)).toBe(false);
    expect(shouldGateWriteTool({ ...base, confirmWrites: true })).toBe(true);
  });

  it('always mode never gates writes (no review needed)', () => {
    expect(
      shouldGateWriteTool({ ...base, shellPermissionMode: 'always', confirmWrites: true }),
    ).toBe(false);
  });

  it('ask_every_time always gates writes', () => {
    expect(
      shouldGateWriteTool({ ...base, shellPermissionMode: 'ask_every_time' }),
    ).toBe(true);
  });
});

/** resolveApprovalUiKind：审批卡片标题/正文映射（主进程工具名 → 渲染层展示语义） */
describe('resolveApprovalUiKind', () => {
  it('maps run_command and terminal to shell kind', () => {
    expect(resolveApprovalUiKind('run_command')).toBe('shell');
    expect(resolveApprovalUiKind('terminal')).toBe('shell');
  });

  it('maps write_file and edit_file to write kind', () => {
    expect(resolveApprovalUiKind('write_file')).toBe('write');
    expect(resolveApprovalUiKind('edit_file')).toBe('write');
  });

  it('unknown tools fall back to write kind (path-based card)', () => {
    expect(resolveApprovalUiKind('mcp_x')).toBe('write');
  });
});
