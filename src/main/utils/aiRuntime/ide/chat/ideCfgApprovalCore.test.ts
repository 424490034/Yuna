// info cfg 写审批：门禁 + 串行队列 + 会话 grant + 应用
import { registerSetting, lookupSetting, clearSettingsForTests } from '../settings/settingsRegistryCore';
import { createLayeredSettings } from '../settings/layeredSettingsCore';
import { setCfgApprovalHost, resolveCfgWrite, type CfgApproval } from './ideCfgApprovalCore';

// info 每个用例前重置注册表与审批 host
beforeEach(() => {
  clearSettingsForTests();
  setCfgApprovalHost(null);
});

// info 构造测试上下文（注册设置 + 安装可观测 host）
function setup(options: { answer?: CfgApproval; readEnv?: (id: string) => string | undefined } = {}) {
  registerSetting({ id: 'a.flag', type: 'boolean', default: false });
  const settings = createLayeredSettings(options.readEnv ? { readEnv: (handle) => options.readEnv?.(handle.id) } : {});
  const handle = lookupSetting('a.flag');
  if (!handle) throw new Error('missing');
  const approveCalls: string[] = [];
  const appliedCalls: string[] = [];
  setCfgApprovalHost({
    approve: async (request) => {
      approveCalls.push(request.path);
      return options.answer ?? 'once';
    },
    applied: (change) => {
      appliedCalls.push(change.path);
    },
  });
  return { settings, handle, approveCalls, appliedCalls };
}

describe('ideCfgApprovalCore', () => {
  it('值未变返回 unchanged 且不弹审批', async () => {
    const { settings, handle, approveCalls } = setup();
    const result = await resolveCfgWrite({ handle, value: false, save: false, settings, settingsApproval: true, taskDepth: 0 });
    expect(result.outcome).toBe('unchanged');
    expect(approveCalls).toHaveLength(0);
  });

  it('子代理（taskDepth > 0）在审批前拒绝', async () => {
    const { settings, handle, approveCalls } = setup();
    await expect(
      resolveCfgWrite({ handle, value: true, save: false, settings, settingsApproval: true, taskDepth: 1 }),
    ).rejects.toThrow(/Subagents cannot change settings/);
    expect(approveCalls).toHaveLength(0);
  });

  it('无交互 UI（settingsApproval=false）在审批前拒绝', async () => {
    const { settings, handle, approveCalls } = setup();
    await expect(
      resolveCfgWrite({ handle, value: true, save: false, settings, settingsApproval: false, taskDepth: 0 }),
    ).rejects.toThrow(/no interactive UI/);
    expect(approveCalls).toHaveLength(0);
  });

  it('非 save 且被 env 压制时弹审批前拒绝', async () => {
    const { settings, handle, approveCalls } = setup({ readEnv: () => 'true' });
    const result = await resolveCfgWrite({ handle, value: false, save: false, settings, settingsApproval: true, taskDepth: 0, readEnv: () => 'true' });
    expect(result.outcome).toBe('declined');
    expect(approveCalls).toHaveLength(0);
  });

  it('once 批准后写入 session override', async () => {
    const { settings, handle, appliedCalls } = setup({ answer: 'once' });
    const result = await resolveCfgWrite({ handle, value: true, save: false, settings, settingsApproval: true, taskDepth: 0 });
    expect(result.outcome).toBe('applied');
    expect(settings.get(handle)).toBe(true);
    expect(appliedCalls).toEqual(['a.flag']);
  });

  it('session 批准后同 threadId 免审，但 /save 仍请求审批', async () => {
    const { settings, handle, approveCalls } = setup({ answer: 'session' });
    await resolveCfgWrite({ threadId: 't1', handle, value: true, save: false, settings, settingsApproval: true, taskDepth: 0 });
    await resolveCfgWrite({ threadId: 't1', handle, value: true, save: false, settings, settingsApproval: true, taskDepth: 0 });
    expect(approveCalls).toHaveLength(1);
    await resolveCfgWrite({ threadId: 't1', handle, value: false, save: true, settings, settingsApproval: true, taskDepth: 0 });
    expect(approveCalls).toHaveLength(2);
  });

  it('timeout 不写入', async () => {
    const { settings, handle } = setup({ answer: 'timeout' });
    const result = await resolveCfgWrite({ handle, value: true, save: false, settings, settingsApproval: true, taskDepth: 0 });
    expect(result.outcome).toBe('timeout');
    expect(settings.get(handle)).toBe(false);
  });

  it('deny 不写入', async () => {
    const { settings, handle } = setup({ answer: 'deny' });
    const result = await resolveCfgWrite({ handle, value: true, save: false, settings, settingsApproval: true, taskDepth: 0 });
    expect(result.outcome).toBe('declined');
    expect(settings.get(handle)).toBe(false);
  });
});
