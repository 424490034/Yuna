import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import {
  canonicalPolicyToolName,
  isSafeShellCommandForAutoApprove,
  resolveToolPermissionFromRules,
  shouldGateShellCommand,
  shouldGateWriteTool,
  resolveApprovalUiKind,
  resolveCapabilityToolGateAction,
  resolveCapabilityToolGateDecision,
  resolveEffectiveToolPermissionRules,
  resolveRestrictedFolderGateAction,
  type AgentToolPermissionRule,
  type ApprovalToolCall,
  type InteractionSafetySettings,
  type RestrictedFolderSafetySettings,
} from '../agentApprovalCore';

describe('canonicalPolicyToolName', () => {
  it('官方短名工具归一到 IDE 权限门工具名', () => {
    expect(canonicalPolicyToolName('write')).toBe('write_file');
    expect(canonicalPolicyToolName('edit')).toBe('edit_file');
    expect(canonicalPolicyToolName('apply_patch')).toBe('write_file');
    expect(canonicalPolicyToolName('bash')).toBe('run_command');
    expect(canonicalPolicyToolName('pwsh')).toBe('run_command');
    expect(canonicalPolicyToolName('read')).toBe('read');
  });
});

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

  it('always mode still honors explicit write confirmation switch', () => {
    expect(
      shouldGateWriteTool({ ...base, shellPermissionMode: 'always', confirmWrites: true }),
    ).toBe(true);
    expect(
      shouldGateWriteTool({ ...base, shellPermissionMode: 'always', confirmWrites: false }),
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

/** 生效规则解析：实时读取器优先、读取异常回落轮次快照 */
describe('resolveEffectiveToolPermissionRules', () => {
  /** 轮次快照规则（冻结副本） */
  const frozenRules: AgentToolPermissionRule[] = [
    { behavior: 'allow', toolName: 'run_command' },
  ];

  it('实时读取器存在时以其结果为准', () => {
    // info 审批卡「始终允许」写入的新规则当轮即生效：实时结果覆盖冻结快照
    const liveRules: AgentToolPermissionRule[] = [
      { behavior: 'allow', toolName: 'browser' },
    ];
    const rules = resolveEffectiveToolPermissionRules({
      toolPermissionRules: frozenRules,
      readLiveToolPermissionRules: () => liveRules,
    });
    expect(rules).toBe(liveRules);
  });

  it('实时读取器抛错时回落冻结快照规则', () => {
    // info 读取异常不得打断审批门：回落快照规则继续判定
    const rules = resolveEffectiveToolPermissionRules({
      toolPermissionRules: frozenRules,
      readLiveToolPermissionRules: () => {
        throw new Error('settings store unavailable');
      },
    });
    expect(rules).toBe(frozenRules);
  });

  it('无实时读取器时使用冻结快照规则', () => {
    const rules = resolveEffectiveToolPermissionRules({
      toolPermissionRules: frozenRules,
    });
    expect(rules).toBe(frozenRules);
  });

  it('实时读取器返回非数组时回落冻结快照规则', () => {
    const rules = resolveEffectiveToolPermissionRules({
      toolPermissionRules: frozenRules,
      readLiveToolPermissionRules: () => undefined as unknown as AgentToolPermissionRule[],
    });
    expect(rules).toBe(frozenRules);
  });
});

/** 能力工具默认闸门：always 档（总是执行）放行、其余档逐次询问 */
describe('resolveCapabilityToolGateAction', () => {
  /** 构造安全设置快照（默认 rules 档） */
  function makeSafety(
    overrides: Partial<InteractionSafetySettings> = {},
  ): InteractionSafetySettings {
    return {
      confirmWrites: false,
      mistakeLimitEnabled: true,
      mistakeThreshold: 5,
      shellPermissionMode: 'rules',
      skipSafeShellCommandsConfirm: true,
      shouldAvoidPermissionPrompts: false,
      toolPermissionRules: [],
      ...overrides,
    };
  }

  it('always 档放行能力工具', () => {
    const safety = makeSafety({ shellPermissionMode: 'always' });
    expect(resolveCapabilityToolGateAction(safety, 'browser')).toBe('pass');
    expect(resolveCapabilityToolGateAction(safety, 'computer')).toBe('pass');
  });

  it('rules 与 ask_every_time 档逐次询问能力工具', () => {
    const rulesMode = makeSafety({ shellPermissionMode: 'rules' });
    const askMode = makeSafety({ shellPermissionMode: 'ask_every_time' });
    expect(resolveCapabilityToolGateAction(rulesMode, 'browser')).toBe('ask');
    expect(resolveCapabilityToolGateAction(askMode, 'browser')).toBe('ask');
  });
});

/** 能力工具审批门决策：规则优先、always 档放行、实时规则当轮生效 */
describe('resolveCapabilityToolGateDecision', () => {
  /** 构造安全设置快照（默认 rules 档 + 无规则） */
  function makeSafety(
    overrides: Partial<InteractionSafetySettings> = {},
  ): InteractionSafetySettings {
    return {
      confirmWrites: false,
      mistakeLimitEnabled: true,
      mistakeThreshold: 5,
      shellPermissionMode: 'rules',
      skipSafeShellCommandsConfirm: true,
      shouldAvoidPermissionPrompts: false,
      toolPermissionRules: [],
      ...overrides,
    };
  }

  /** 构造能力工具调用形状（无参数） */
  function makeCall(toolName: string): ApprovalToolCall {
    return { name: toolName, arguments: {} };
  }

  it('always 档放行浏览器操作', () => {
    const decision = resolveCapabilityToolGateDecision({
      safety: makeSafety({ shellPermissionMode: 'always' }),
      toolName: 'browser',
      call: makeCall('browser'),
    });
    expect(decision.action).toBe('pass');
  });

  it('ask_every_time 档逐次询问浏览器操作', () => {
    const decision = resolveCapabilityToolGateDecision({
      safety: makeSafety({ shellPermissionMode: 'ask_every_time' }),
      toolName: 'browser',
      call: makeCall('browser'),
    });
    expect(decision.action).toBe('ask');
  });

  it('rules 档无匹配规则时询问浏览器操作', () => {
    const decision = resolveCapabilityToolGateDecision({
      safety: makeSafety({ shellPermissionMode: 'rules' }),
      toolName: 'browser',
      call: makeCall('browser'),
    });
    expect(decision.action).toBe('ask');
  });

  it('always 档下 deny 规则仍拒绝浏览器操作（规则优先于全局档位）', () => {
    const safety = makeSafety({
      shellPermissionMode: 'always',
      toolPermissionRules: [{ behavior: 'deny', toolName: 'browser' }],
    });
    const decision = resolveCapabilityToolGateDecision({
      safety,
      toolName: 'browser',
      call: makeCall('browser'),
    });
    expect(decision.action).toBe('reject');
  });

  it('always 档下 ask 规则仍强制询问浏览器操作', () => {
    const safety = makeSafety({
      shellPermissionMode: 'always',
      toolPermissionRules: [{ behavior: 'ask', toolName: 'browser' }],
    });
    const decision = resolveCapabilityToolGateDecision({
      safety,
      toolName: 'browser',
      call: makeCall('browser'),
    });
    expect(decision.action).toBe('ask');
  });

  it('实时规则命中 allow 时当轮放行（审批卡「始终允许」写入后即生效）', () => {
    // info 快照规则为空：若只看冻结快照则仍会弹卡，实时规则须覆盖
    const safety = makeSafety({
      shellPermissionMode: 'ask_every_time',
      readLiveToolPermissionRules: () => [
        { behavior: 'allow', toolName: 'browser' },
      ],
    });
    const decision = resolveCapabilityToolGateDecision({
      safety,
      toolName: 'browser',
      call: makeCall('browser'),
    });
    expect(decision.action).toBe('pass');
  });

  it('实时规则命中 deny 时当轮拒绝', () => {
    const safety = makeSafety({
      shellPermissionMode: 'always',
      readLiveToolPermissionRules: () => [
        { behavior: 'deny', toolName: 'browser' },
      ],
    });
    const decision = resolveCapabilityToolGateDecision({
      safety,
      toolName: 'browser',
      call: makeCall('browser'),
    });
    expect(decision.action).toBe('reject');
  });
});

/** 受限目录审批升级（AA3）：命中时无论审批档位一律升级为显式审批 */
describe('受限目录审批升级', () => {
  const base: InteractionSafetySettings = {
    confirmWrites: false,
    mistakeLimitEnabled: true,
    mistakeThreshold: 5,
    shellPermissionMode: 'always',
    skipSafeShellCommandsConfirm: true,
    shouldAvoidPermissionPrompts: false,
    toolPermissionRules: [],
  };

  let workRoot = '';
  let secretDir = '';

  beforeAll(() => {
    workRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'approval-restricted-'));
    secretDir = path.join(workRoot, 'secrets');
    fs.mkdirSync(secretDir);
    fs.writeFileSync(path.join(secretDir, 'key.txt'), 'k');
  });

  afterAll(() => {
    fs.rmSync(workRoot, { recursive: true, force: true });
  });

  /** 构造携带受限目录配置的安全设置（folders 覆盖缺省 secretDir） */
  const withRestricted = (
    folders: string[] = [secretDir],
    overrides: Partial<InteractionSafetySettings> = {},
  ): RestrictedFolderSafetySettings => ({
    ...base,
    ...overrides,
    restrictedFolders: folders,
    restrictedFolderCwd: workRoot,
  });

  it('always 档（yolo）下 cwd 位于受限目录时 shell 命令仍强制审批', () => {
    // info shell 类按 cwd 判定：受限目录覆盖会话工作目录时，命令执行升级为显式审批
    expect(
      shouldGateShellCommand(withRestricted([workRoot]), 'git status'),
    ).toBe(true);
  });

  it('always 档下受限目录内写目标仍强制审批（带路径主体）', () => {
    expect(
      shouldGateWriteTool(withRestricted(), path.join(secretDir, 'new.txt')),
    ).toBe(true);
  });

  it('受限目录未覆盖 cwd 与写目标时 always 档维持放行（不改变现状）', () => {
    const settings = withRestricted();
    expect(shouldGateShellCommand(settings, 'git status')).toBe(false);
    expect(
      shouldGateWriteTool(settings, path.join(workRoot, 'outside.txt')),
    ).toBe(false);
  });

  it('未配置受限目录时各档行为不变', () => {
    expect(shouldGateShellCommand(base, 'git status')).toBe(false);
    expect(shouldGateWriteTool(base)).toBe(false);
  });

  it('无交互 UI：命中即拒绝，未命中不干预', () => {
    const hit = resolveRestrictedFolderGateAction({
      restrictedFolders: [secretDir],
      toolName: 'read_file',
      args: { path: path.join(secretDir, 'key.txt') },
      cwd: workRoot,
      interactive: false,
    });
    expect(hit?.action).toBe('reject');
    expect(hit?.reason).toContain('secrets');
    const miss = resolveRestrictedFolderGateAction({
      restrictedFolders: [secretDir],
      toolName: 'read_file',
      args: { path: path.join(workRoot, 'outside.txt') },
      cwd: workRoot,
      interactive: false,
    });
    expect(miss).toBeUndefined();
  });

  it('按键比对口径：相对路径按 cwd 解析后命中受限目录（与绝对路径同判）', () => {
    // info 相对路径经审批键归一（绝对化 + symlink 穿越 + 大小写折叠）后与受限目录键比对
    const relativeHit = resolveRestrictedFolderGateAction({
      restrictedFolders: [secretDir],
      toolName: 'write_file',
      args: { path: 'secrets/new.txt' },
      cwd: workRoot,
      interactive: false,
    });
    expect(relativeHit?.action).toBe('reject');
    expect(relativeHit?.reason).toContain('secrets');
  });

  it('按键比对口径：URL 形态目标不产键、不误报受限目录', () => {
    // info URL 目标与目录无涉：既不命中键比对，路径口径也跳过 URL 主体
    const miss = resolveRestrictedFolderGateAction({
      restrictedFolders: [secretDir],
      toolName: 'write_file',
      args: { path: 'skill://demo/SKILL.md' },
      cwd: workRoot,
      interactive: false,
    });
    expect(miss).toBeUndefined();
  });

  it('deny 策略优先级不受受限目录升级影响（规则 deny 先行拒绝）', () => {
    // info 规则引擎 deny 在默认闸门之前先行拒绝：受限目录升级只升级放行，不降级 deny
    const denyRules: AgentToolPermissionRule[] = [
      { behavior: 'deny', toolName: 'write_file' },
    ];
    expect(
      resolveToolPermissionFromRules(
        { name: 'write_file', arguments: { path: secretDir } },
        denyRules,
      ),
    ).toBe('deny');
  });
});
