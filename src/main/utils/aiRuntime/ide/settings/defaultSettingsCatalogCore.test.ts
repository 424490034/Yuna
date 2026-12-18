// info 核心设置目录：默认值单一真源 + 幂等注册
import { registerCoreSettings, coreSettingIds } from './defaultSettingsCatalogCore';
import { lookupSetting, clearSettingsForTests } from './settingsRegistryCore';

// info 每个用例前清空注册表
beforeEach(() => {
  clearSettingsForTests();
});

describe('defaultSettingsCatalogCore', () => {
  it('注册后核心设置默认值与既有约定一致', () => {
    registerCoreSettings();
    expect(lookupSetting('agent.xdevTools')?.default).toBe(true);
    expect(lookupSetting('agent.xdevDocs')?.default).toBe('catalog');
    expect(lookupSetting('agent.xdevInlineDevices')?.default).toEqual([]);
    expect(lookupSetting('agent.shellPermissionMode')?.default).toBe('always');
    expect(lookupSetting('agent.workpoolMaxConcurrency')?.default).toBe(4);
    expect(lookupSetting('agent.backgroundForkAgent')?.default).toBe(false);
    expect(lookupSetting('agent.subagentPerCallModel')?.default).toBe(false);
    // info 跨实例任务消息缺省开启
    expect(lookupSetting('task.crossInstance')?.type).toBe('boolean');
    expect(lookupSetting('task.crossInstance')?.default).toBe(true);
  });

  it('行为设置并发与超时数值字段注册默认值', () => {
    registerCoreSettings();
    expect(lookupSetting('agent.workpoolMaxConcurrency')?.default).toBe(4);
    expect(lookupSetting('agent.providerMaxConcurrency')?.default).toBe(4);
    expect(lookupSetting('agent.maxToolRounds')?.default).toBe(50);
    expect(lookupSetting('agent.roundHardTimeoutMs')?.default).toBe(14_400_000);
    expect(lookupSetting('agent.toolApprovalIdleTimeoutMs')?.default).toBe(0);
    expect(lookupSetting('agent.askTimeoutSeconds')?.default).toBe(0);
  });

  it('行为设置数值字段归一：下限钳制且保留 0 语义', () => {
    registerCoreSettings();
    // info provider 并发 0=不限，负数钳制为 0
    expect(lookupSetting('agent.providerMaxConcurrency')?.definition.normalize?.(0)).toBe(0);
    expect(lookupSetting('agent.providerMaxConcurrency')?.definition.normalize?.(-2)).toBe(0);
    // info workpool 至少 1，0/负数钳制为 1
    expect(lookupSetting('agent.workpoolMaxConcurrency')?.definition.normalize?.(0)).toBe(1);
    // info 步数与超时 0 为合法「不限制」，负数钳制为 0，小数向下取整
    expect(lookupSetting('agent.maxToolRounds')?.definition.normalize?.(-5)).toBe(0);
    expect(lookupSetting('agent.roundHardTimeoutMs')?.definition.normalize?.(1234.9)).toBe(1234);
  });

  it('重复注册幂等（不抛错）', () => {
    registerCoreSettings();
    expect(() => registerCoreSettings()).not.toThrow();
    expect(lookupSetting('agent.xdevTools')).toBeDefined();
  });

  it('全部核心设置 id 为点分且可查询', () => {
    registerCoreSettings();
    for (const id of coreSettingIds()) {
      expect(id.includes('.')).toBe(true);
      expect(lookupSetting(id)).toBeDefined();
    }
  });

  it('凭证类设置项被标记为 credential', () => {
    registerCoreSettings();
    expect(lookupSetting('openAI.apiKey')?.isCredential).toBe(true);
    expect(lookupSetting('agent.xdevTools')?.isCredential).toBe(false);
  });

  it('成本闸分区默认两档 0（不限；X5 缺省零开销直通）', () => {
    registerCoreSettings();
    expect(lookupSetting('agent.costGate')?.type).toBe('record');
    expect(lookupSetting('agent.costGate')?.default).toEqual({
      currency: 'USD',
      sessionBudget: 0,
      dailyBudget: 0,
    });
  });

  it('blob 外置分区默认关闭（AB7 缺省不改变现状）', () => {
    registerCoreSettings();
    expect(lookupSetting('agent.blob')?.type).toBe('record');
    expect(lookupSetting('agent.blob')?.default).toEqual({
      enabled: false,
      ttlHours: 168,
    });
  });

  it('稳定知识块开关默认关闭（AF5 缺省全链路空操作）', () => {
    registerCoreSettings();
    expect(lookupSetting('agent.stableKnowledge')?.type).toBe('boolean');
    expect(lookupSetting('agent.stableKnowledge')?.default).toBe(false);
  });

  it('受限目录列表默认空数组（AA4 缺省不改变现状）', () => {
    registerCoreSettings();
    expect(lookupSetting('agent.restrictedFolders')?.type).toBe('array');
    expect(lookupSetting('agent.restrictedFolders')?.default).toEqual([]);
  });

  it('按模型压缩阈值分区默认关闭（缺省走窗口档位表，行为零漂移）', () => {
    registerCoreSettings();
    expect(lookupSetting('agent.compactionModelThresholds')?.type).toBe('record');
    expect(lookupSetting('agent.compactionModelThresholds')?.default).toEqual({
      enabled: false,
      entries: [],
    });
  });

  it('图像外链托管默认关闭且匿名图床不进入缺省优先级（fail closed）', () => {
    registerCoreSettings();
    const setting = lookupSetting('agent.blobBroker');
    expect(setting?.type).toBe('record');
    expect(setting?.default).toMatchObject({
      enabled: false,
      priority: ['provider-files', 'self-hosted'],
    });
    expect(setting?.definition.normalize).toBeDefined();
  });

  it('worker 线程子代理默认 maxWorkers=0（自动），归一保留 0', () => {
    registerCoreSettings();
    const setting = lookupSetting('agent.subagentWorker');
    expect(setting?.default).toMatchObject({ enabled: false, maxWorkers: 0 });
    expect(setting?.definition.normalize?.({ enabled: true, maxWorkers: 0 })).toEqual({
      enabled: true,
      maxWorkers: 0,
      idleTimeoutMs: 60000,
    });
    expect(setting?.definition.normalize?.({ maxWorkers: 99 })).toMatchObject({ maxWorkers: 4 });
  });

  it('账户池与 prewalk 设置注册归一化并回退缺省', () => {
    registerCoreSettings();
    const pools = lookupSetting('agent.accountPools');
    expect(pools?.default).toEqual({ pools: {}, subagentPools: {} });
    expect(pools?.definition.normalize?.({ pools: {}, defaultPoolId: 'missing' })).toEqual({
      pools: {},
      subagentPools: {},
    });
    expect(
      pools?.definition.normalize?.({
        pools: { constructor: { accounts: ['a'] } },
        subagentPools: { ['__proto__']: 'x' },
        defaultPoolId: 'constructor',
      }),
    ).toEqual({ pools: {}, subagentPools: {} });
    const prewalk = lookupSetting('agent.prewalkImplementation');
    expect(prewalk?.default).toEqual({ enabled: false });
    expect(prewalk?.definition.normalize?.({ enabled: 'yes' })).toEqual({ enabled: false });
  });

  it('每模型提示模板与委派档位默认空映射（缺省零覆盖）', () => {
    registerCoreSettings();
    expect(lookupSetting('agent.modelPromptTemplates')?.type).toBe('record');
    expect(lookupSetting('agent.modelPromptTemplates')?.default).toEqual({});
    expect(lookupSetting('agent.modelDelegationTiers')?.type).toBe('record');
    expect(lookupSetting('agent.modelDelegationTiers')?.default).toEqual({});
  });

  it('意外停检测模式缺省 mechanical', () => {
    registerCoreSettings();
    const setting = lookupSetting('agent.unexpectedStopDetection');
    expect(setting?.type).toBe('enum');
    expect(setting?.default).toBe('mechanical');
  });

  it('流中规则设置默认开启并注册归一化与校验', () => {
    registerCoreSettings();
    const setting = lookupSetting('agent.streamRules');
    expect(setting?.type).toBe('record');
    expect(setting?.default).toEqual({ enabled: true, rules: [] });
    expect(setting?.definition.normalize?.({ enabled: true, holdbackChars: -5, rules: [] })).toMatchObject({
      enabled: true,
    });
    expect(() => setting?.definition.validate?.({ enabled: 'yes' })).toThrow();
    expect(() => setting?.definition.validate?.({ rules: 'x' })).toThrow();
    expect(() =>
      setting?.definition.validate?.({ rules: [{ name: '', pattern: 'X' }] }),
    ).toThrow();
    expect(setting?.definition.normalize?.({ rules: [{ name: '', pattern: 'X' }] })).toMatchObject({
      rules: [],
    });
    // info 内置规则开关/禁用名单需能写入设置（消费侧据此合并/剔除）
    expect(() => setting?.definition.validate?.({ builtinRules: 'no' })).toThrow();
    expect(() => setting?.definition.validate?.({ disabledRules: 'x' })).toThrow();
    expect(() => setting?.definition.validate?.({ disabledRules: [1] })).toThrow();
    expect(
      setting?.definition.normalize?.({
        enabled: true,
        builtinRules: false,
        disabledRules: [' ts-no-any ', '', 'ts-bare-catch'],
      }),
    ).toMatchObject({ builtinRules: false, disabledRules: ['ts-no-any', 'ts-bare-catch'] });
  });

  it('等待窗口设置默认 0 且非法值归一为 0', () => {
    registerCoreSettings();
    const setting = lookupSetting('wait.windowMs');
    expect(setting?.type).toBe('number');
    expect(setting?.default).toBe(0);
    expect(setting?.definition.normalize?.(-1)).toBe(0);
    expect(setting?.definition.normalize?.('600000')).toBe(0);
    expect(setting?.definition.normalize?.(120_000)).toBe(120_000);
    expect(setting?.definition.normalize?.(2_147_483_648)).toBe(2_147_483_647);
  });

  it('每模型提示配置写入前校验形状与档位取值', () => {
    registerCoreSettings();
    const templates = lookupSetting('agent.modelPromptTemplates');
    const tiers = lookupSetting('agent.modelDelegationTiers');
    expect(() => templates?.definition.validate?.({ claude: 'custom.base' })).not.toThrow();
    expect(() => templates?.definition.validate?.({ ' ': 'x' })).toThrow();
    expect(() => templates?.definition.validate?.({ claude: '' })).toThrow();
    expect(() => tiers?.definition.validate?.({ claude: 'eager' })).not.toThrow();
    expect(() => tiers?.definition.validate?.({ claude: 'unknown' })).toThrow();
    expect(() => tiers?.definition.validate?.(['x'])).toThrow();
  });

  it('服务等级设置按族枚举注册且未知值写入被拒绝', () => {
    registerCoreSettings();
    const tiers = lookupSetting('agent.serviceTier');
    const subagent = lookupSetting('agent.serviceTierSubagent');
    const advisor = lookupSetting('agent.serviceTierAdvisor');
    expect(tiers?.type).toBe('record');
    expect(tiers?.default).toEqual({ openai: 'none', anthropic: 'none', google: 'none' });
    expect(subagent?.default).toBe('inherit');
    expect(advisor?.default).toBe('inherit');
    expect(() => tiers?.definition.validate?.({ openai: 'priority', google: 'flex' })).not.toThrow();
    expect(() => tiers?.definition.validate?.({ mistral: 'priority' })).toThrow();
    expect(() => tiers?.definition.validate?.({ google: 'ultrafast' })).toThrow();
  });

  it('memoryScope.* 限额组注册且默认值与 resolveMemoryInjectionLimits 缺省一致', () => {
    registerCoreSettings();
    expect(lookupSetting('memoryScope.summaryInjectionTokenLimit')?.default).toBe(5000);
    expect(lookupSetting('memoryScope.injectionTokenLimit')?.default).toBe(5000);
    expect(lookupSetting('memoryScope.recallLimit')?.default).toBe(8);
    expect(lookupSetting('memoryScope.recallContextTurns')?.default).toBe(3);
    expect(lookupSetting('memoryScope.recallMaxQueryChars')?.default).toBe(4000);
    expect(lookupSetting('memoryScope.retainEveryNTurns')?.default).toBe(4);
  });

  it('memoryScope.* 限额组写入归一：正整数/非负整数钳制，非法回退不进注册值', () => {
    registerCoreSettings();
    const recallLimit = lookupSetting('memoryScope.recallLimit');
    // info normalizePositiveInt：0/负数钳为 1，小数向下取整后钳下限
    expect(recallLimit?.definition.normalize?.(0)).toBe(1);
    expect(recallLimit?.definition.normalize?.(2.4)).toBe(2);
    expect(recallLimit?.definition.normalize?.(-3)).toBe(1);
    const tokenLimit = lookupSetting('memoryScope.summaryInjectionTokenLimit');
    // info normalizeNonNegativeInt：0 合法保留，小数向下取整
    expect(tokenLimit?.definition.normalize?.(0)).toBe(0);
    expect(tokenLimit?.definition.normalize?.(100.9)).toBe(100);
  });

  it('压缩摘要预算与 handoff 超时设置默认 0 并归一为非负整数', () => {
    registerCoreSettings();
    const summary = lookupSetting('compaction.summaryMaxTokens');
    const handoff = lookupSetting('compaction.handoffTimeoutSeconds');
    expect(summary?.type).toBe('number');
    expect(summary?.default).toBe(0);
    expect(handoff?.type).toBe('number');
    expect(handoff?.default).toBe(0);
    expect(summary?.definition.normalize?.(123.9)).toBe(123);
    expect(summary?.definition.normalize?.(-1)).toBe(0);
    expect(handoff?.definition.normalize?.(300)).toBe(300);
    expect(handoff?.definition.normalize?.(-5)).toBe(0);
  });
});
