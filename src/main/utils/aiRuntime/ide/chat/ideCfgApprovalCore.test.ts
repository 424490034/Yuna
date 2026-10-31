// info cfg 写审批：门禁 + 串行队列 + 会话 grant + 遮蔽判定 + 应用
import { registerSetting, lookupSetting, clearSettingsForTests, type SettingHandle } from '../settings/settingsRegistryCore';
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
  const approveCalls: Array<{ path: string; shadowedBy?: string; signal?: AbortSignal }> = [];
  const appliedCalls: string[] = [];
  setCfgApprovalHost({
    approve: async (request, hostOptions) => {
      approveCalls.push({
        path: request.path,
        ...(request.shadowedBy !== undefined ? { shadowedBy: request.shadowedBy } : {}),
        ...(hostOptions?.signal ? { signal: hostOptions.signal } : {}),
      });
      return options.answer ?? 'once';
    },
    applied: (change) => {
      appliedCalls.push(change.path);
    },
  });
  return { settings, handle, approveCalls, appliedCalls };
}

// info 取句柄（缺省即失败）
function requireHandle(id: string): SettingHandle {
  const handle = lookupSetting(id);
  if (!handle) throw new Error('missing');
  return handle;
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

  it('非 save 且 readEnv 装配：审批前不再拦截，写后复检报告 env 实际生效值', async () => {
    const { settings, handle, approveCalls } = setup({ readEnv: () => 'true' });
    const result = await resolveCfgWrite({ handle, value: false, save: false, settings, settingsApproval: true, taskDepth: 0 });
    // info 分层读取器装配 readEnv 时不弹审批前的 env 预拒：正常走审批
    expect(approveCalls).toHaveLength(1);
    expect(result.outcome).toBe('applied');
    // info 写后复检：env 层仍持有生效值并在结果文案中明确告知
    expect(result.effective).toBe('true');
    expect(result.message).toMatch(/Effective value is still true/);
    expect(settings.get(handle)).toBe(true);
  });

  it('once 批准后写入 session override', async () => {
    const { settings, handle, appliedCalls } = setup({ answer: 'once' });
    const result = await resolveCfgWrite({ handle, value: true, save: false, settings, settingsApproval: true, taskDepth: 0 });
    expect(result.outcome).toBe('applied');
    expect(settings.get(handle)).toBe(true);
    expect(appliedCalls).toEqual(['a.flag']);
    // info 结果文案含写后询问是否持久化
    expect(result.message).toMatch(/Ask the user/);
  });

  it('session 批准后同 threadId 免审，但 /save 仍请求审批', async () => {
    const { settings, handle, approveCalls } = setup({ answer: 'session' });
    await resolveCfgWrite({ threadId: 't1', handle, value: true, save: false, settings, settingsApproval: true, taskDepth: 0 });
    await resolveCfgWrite({ threadId: 't1', handle, value: true, save: false, settings, settingsApproval: true, taskDepth: 0 });
    expect(approveCalls).toHaveLength(1);
    await resolveCfgWrite({ threadId: 't1', handle, value: false, save: true, settings, settingsApproval: true, taskDepth: 0 });
    expect(approveCalls).toHaveLength(2);
  });

  it('timeout 按错误抛出（NEVER-retry）且不写入', async () => {
    const { settings, handle } = setup({ answer: 'timeout' });
    await expect(
      resolveCfgWrite({ handle, value: true, save: false, settings, settingsApproval: true, taskDepth: 0 }),
    ).rejects.toThrow(/did not answer[\s\S]*NEVER retry/);
    expect(settings.get(handle)).toBe(false);
  });

  it('deny 返回非错误 declined 结果且不写入', async () => {
    const { settings, handle } = setup({ answer: 'deny' });
    const result = await resolveCfgWrite({ handle, value: true, save: false, settings, settingsApproval: true, taskDepth: 0 });
    expect(result.outcome).toBe('declined');
    expect(result.message).toMatch(/NEVER retry unless the user asks/);
    expect(settings.get(handle)).toBe(false);
  });

  it('/save 且被更高层遮蔽时请求带 shadowedBy', async () => {
    const { handle, approveCalls } = setup({ readEnv: () => 'true' });
    const settings = createLayeredSettings({ readEnv: () => 'true' });
    const result = await resolveCfgWrite({
      threadId: 't1',
      handle,
      value: false,
      save: true,
      settings,
      settingsApproval: true,
      taskDepth: 0,
      applyPersist: (target, value) => settings.set(target, value, 'global'),
    });
    expect(approveCalls[0]?.shadowedBy).toBe('environment variable');
    // info 保存成功但实际生效值仍被 env 持有
    expect(result.outcome).toBe('applied');
    expect(result.effective).toBe('true');
    expect(result.message).toMatch(/Effective value is still true/);
  });

  it('/save 清除自身会话 override，保存值即刻生效', async () => {
    registerSetting({ id: 'a.flag', type: 'boolean', default: false });
    const settings = createLayeredSettings();
    const handle = requireHandle('a.flag');
    // info 先写 session 覆盖，再 /save 落不同值
    settings.override(handle, true);
    setCfgApprovalHost({
      approve: async () => 'once',
      applied: () => undefined,
    });
    const result = await resolveCfgWrite({
      threadId: 't1',
      handle,
      value: false,
      save: true,
      settings,
      settingsApproval: true,
      taskDepth: 0,
      applyPersist: (target, value) => settings.set(target, value, 'global'),
    });
    expect(result.outcome).toBe('applied');
    // info 旧 runtime override 已清除：生效值为刚保存的全局值
    expect(settings.get(handle)).toBe(false);
    expect(settings.getLayerSnapshot().runtime).not.toHaveProperty('a.flag');
  });

  it('/save 同值仍执行持久化（持久化意图独立于值比较）', async () => {
    const { settings, handle, approveCalls } = setup({ answer: 'once' });
    let persisted = 0;
    const result = await resolveCfgWrite({
      handle,
      value: false,
      save: true,
      settings,
      settingsApproval: true,
      taskDepth: 0,
      applyPersist: () => {
        persisted += 1;
      },
    });
    expect(result.outcome).toBe('applied');
    expect(persisted).toBe(1);
    expect(approveCalls).toHaveLength(1);
  });

  it('审批收到 per-write 信号（优先于宿主装配期信号）', async () => {
    registerSetting({ id: 'a.flag', type: 'boolean', default: false });
    const settings = createLayeredSettings();
    const handle = requireHandle('a.flag');
    const controller = new AbortController();
    let seen: AbortSignal | undefined;
    setCfgApprovalHost({
      approve: async (_request, options) => {
        seen = options?.signal;
        return 'once';
      },
      applied: () => undefined,
    });
    await resolveCfgWrite({
      handle,
      value: true,
      save: false,
      settings,
      settingsApproval: true,
      taskDepth: 0,
      signal: controller.signal,
    });
    expect(seen).toBe(controller.signal);
  });

  it('宿主被替换（非 null）时清空会话 grant', async () => {
    const { settings, handle } = setup({ answer: 'session' });
    await resolveCfgWrite({ threadId: 't1', handle, value: true, save: false, settings, settingsApproval: true, taskDepth: 0 });
    // info 替换为新宿主：旧 grant 不得泄漏
    let prompted = 0;
    setCfgApprovalHost({
      approve: async () => {
        prompted += 1;
        return 'once';
      },
      applied: () => undefined,
    });
    await resolveCfgWrite({ threadId: 't1', handle, value: false, save: false, settings, settingsApproval: true, taskDepth: 0 });
    expect(prompted).toBe(1);
  });
});
