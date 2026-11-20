import {
  resolveChannelHeadlessDecision,
  type ChannelGateSafetySettings,
} from '../channelHeadlessGateCore';

/** 默认安全设置快照（rules 档 + 写确认关闭 + 无规则） */
const baseSafety: ChannelGateSafetySettings = {
  confirmWrites: false,
  shellPermissionMode: 'rules',
  toolPermissionRules: [],
};

/** 破坏性命令在无交互场景一律拒绝（任何档位与 allow 规则都不放行） */
describe('resolveChannelHeadlessDecision 破坏性命令', () => {
  it('always 档仍拒绝破坏性命令', () => {
    const decision = resolveChannelHeadlessDecision({
      toolName: 'run_command',
      input: { command: 'rm -rf /' },
      policy: 'readonly_auto',
      safety: { ...baseSafety, shellPermissionMode: 'always' },
    });
    expect(decision.proceed).toBe(false);
  });

  it('allow 规则不能放行破坏性命令', () => {
    const decision = resolveChannelHeadlessDecision({
      toolName: 'run_command',
      input: { command: 'mkfs.ext4 /dev/sda1' },
      policy: 'permissive',
      safety: {
        ...baseSafety,
        shellPermissionMode: 'always',
        toolPermissionRules: [
          { behavior: 'allow', toolName: 'run_command', ruleContent: '*' },
        ],
      },
    });
    expect(decision.proceed).toBe(false);
  });

  it('复合命令中的破坏性段同样拒绝', () => {
    const decision = resolveChannelHeadlessDecision({
      toolName: 'run_command',
      input: { command: 'cd tmp && rm -rf /' },
      policy: 'permissive',
      safety: { ...baseSafety, shellPermissionMode: 'always' },
    });
    expect(decision.proceed).toBe(false);
  });
});
