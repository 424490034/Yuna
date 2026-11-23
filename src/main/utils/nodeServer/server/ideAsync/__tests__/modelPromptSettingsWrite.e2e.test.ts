/**
 * 每模型提示配置端到端用例：设置保存接口写入 → 解析生效 → 指纹变化 → 缓存失效。
 */

// info 隔离窗口广播重依赖链（本用例仅断言设置写入与提示解析）
jest.mock('../../../../routerWin/ide/yunaAppWindow', () => ({
  broadcastYunaSettingsChanged: jest.fn(),
  broadcastYunaUiSettings: jest.fn(),
}));
// info 设置变更单广播桩：避免依赖窗口广播链（本用例仅断言写入与提示解析）
jest.mock('../settingsChangeBroadcast', () => ({
  broadcastSettingsDomainsChanged: jest.fn(),
}));
// info 隔离存量迁移重依赖链
jest.mock('../../../../aiRuntime/ide/chat/yunaProviderMigration', () => ({
  runYunaProviderMigrationOnce: jest.fn(),
}));
// info 缓存失效通知替身：断言写入后确实触发提示目录刷新
jest.mock('../agentBehaviorSettingsCore', () => ({
  notifyPromptCatalogChanged: jest.fn().mockResolvedValue(undefined),
}));

import ideSettingsRpc from '../settingsRpc';
import { settingsStore } from '../settingsRpc';
import { StoreStorageKey } from '../../../../../consts';
import { notifyPromptCatalogChanged } from '../agentBehaviorSettingsCore';
import { readModelPromptSettings } from '../../../../aiRuntime/ide/prompts/modelPromptSettings';
import { resolveModelPromptPlan } from '../../../../aiRuntime/ide/prompts/modelPromptAssembly';
import { applyModelDelegationTier } from '../../../../aiRuntime/ide/prompts/modelPromptCore';

type Props = Parameters<typeof ideSettingsRpc>[0];

/** 构造 RPC 入参 */
function makeProps(body: Record<string, unknown>): Props {
  return { requestBody: { body } } as unknown as Props;
}

/** 缓存失效通知 mock */
const notifyMock = jest.mocked(notifyPromptCatalogChanged);

/** 默认提示文本 */
const DEFAULT_TEXT = 'DEFAULT-BASE';

/** 目录解析器：仅 custom.base 有正文 */
function resolveText(key: string): string | null {
  return key === 'custom.base' ? 'CUSTOM-BASE' : null;
}

beforeEach(() => {
  settingsStore.delete(StoreStorageKey.IdeYunaSettingsStore);
  notifyMock.mockClear();
});

describe('每模型提示配置写入链路', () => {
  it('写入模板后解析生效、指纹变化并触发缓存失效', async () => {
    const before = resolveModelPromptPlan({
      settings: readModelPromptSettings(),
      model: 'anthropic/claude-4',
      defaultText: DEFAULT_TEXT,
      resolveText,
    });
    expect(before.template.text).toBe(DEFAULT_TEXT);
    expect(before.fingerprint).toBe('\u0001\u0001\u0001');

    const response = await ideSettingsRpc(
      makeProps({
        action: 'set',
        settings: {
          agent: {
            modelPromptTemplates: { ' claude ': ' custom.base ', ' ': 'drop' },
          },
        },
      }),
    );
    expect(response.ok).toBe(true);

    const settings = readModelPromptSettings();
    expect(settings.templates).toEqual({ claude: 'custom.base' });

    const after = resolveModelPromptPlan({
      settings,
      model: 'anthropic/claude-4',
      defaultText: DEFAULT_TEXT,
      resolveText,
    });
    expect(after.template.text).toBe('CUSTOM-BASE');
    expect(after.template.source).toBe('model-template');
    expect(after.fingerprint).not.toBe(before.fingerprint);
    expect(notifyMock).toHaveBeenCalledTimes(1);
  });

  it('写入委派档位后覆盖 persona 与全局档位', async () => {
    await ideSettingsRpc(
      makeProps({
        action: 'set',
        settings: {
          agent: {
            modelDelegationTiers: { claude: 'eager', gemini: 'unknown' },
          },
        },
      }),
    );

    const settings = readModelPromptSettings();
    expect(settings.tiers).toEqual({ claude: 'eager' });

    const plan = resolveModelPromptPlan({
      settings,
      model: 'anthropic/claude-4',
      defaultText: DEFAULT_TEXT,
      resolveText,
    });
    expect(plan.delegation).toEqual({ pattern: 'claude', tier: 'eager' });

    // info persona 配置与全局配置均被模型轴档位覆盖
    const personaConfig = { delegationBias: 'restrained' as const };
    const globalConfig = { delegationBias: 'gated' as const };
    expect(applyModelDelegationTier(personaConfig, plan.delegation?.tier).delegationBias).toBe('eager');
    expect(applyModelDelegationTier(globalConfig, plan.delegation?.tier).delegationBias).toBe('eager');
    expect(notifyMock).toHaveBeenCalledTimes(1);
  });

  it('清空字段后回退默认并再次触发缓存失效', async () => {
    await ideSettingsRpc(
      makeProps({
        action: 'set',
        settings: {
          agent: {
            modelPromptTemplates: { claude: 'custom.base' },
            modelDelegationTiers: { claude: 'eager' },
          },
        },
      }),
    );
    notifyMock.mockClear();

    const response = await ideSettingsRpc(
      makeProps({
        action: 'set',
        settings: {
          agent: { modelPromptTemplates: null, modelDelegationTiers: null },
        },
      }),
    );
    expect(response.ok).toBe(true);

    const settings = readModelPromptSettings();
    expect(settings).toEqual({ templates: {}, tiers: {} });

    const plan = resolveModelPromptPlan({
      settings,
      model: 'anthropic/claude-4',
      defaultText: DEFAULT_TEXT,
      resolveText,
    });
    expect(plan.template.text).toBe(DEFAULT_TEXT);
    expect(plan.delegation).toBeNull();
    expect(plan.fingerprint).toBe('\u0001\u0001\u0001');
    expect(notifyMock).toHaveBeenCalledTimes(1);
  });
});
