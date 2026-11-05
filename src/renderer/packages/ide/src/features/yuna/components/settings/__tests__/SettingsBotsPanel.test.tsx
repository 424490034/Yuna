/**
 * SettingsBotsPanel.test — 机器人渠道面板测试
 * 覆盖：列表渲染 / 启停回调 / 删除回调 / 连接测试 / 空态
 */
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { I18nProvider } from '../../../i18n';
import { SettingsBotsPanel } from '../SettingsBotsPanel';
import type { BotIntegrationConfig } from '../../../types/botSettingsTypes';
import type { UserModelEntry } from '../../../utils/modelCatalog';

// info 扫码/日志/OneBot 区块为独立重组件，替换为可探测空壳（编辑器默认不打开，无需 mock 内联弹窗）
jest.mock('../bots/WechatScanModal', () => ({ WechatScanModal: () => null }));
jest.mock('../bots/BotChannelLogDialog', () => ({ BotChannelLogDialog: () => null }));
jest.mock('../bots/OneBotConfigSection', () => ({ OneBotConfigSection: () => null }));
jest.mock('../bots/OneBotRiskGateModal', () => ({ OneBotRiskGateModal: () => null }));
jest.mock('../../common/VoidSelect', () => ({ VoidSelect: () => null }));

// info 请求 Hook：OneBot 风险门槛拉取
jest.mock(
  '../../../../../hooks/useRequest',
  () => ({
    useRequest: () => [{ data: undefined, loading: false }, jest.fn()] as const,
  }),
);

/** 构造 shell mock */
function makeShell(invoke: jest.Mock): NonNullable<Window['yunaShell']> {
  return { invoke } as unknown as NonNullable<Window['yunaShell']>;
}

/** 构造渠道配置 */
function makeIntegration(overrides: Partial<BotIntegrationConfig> = {}): BotIntegrationConfig {
  return {
    id: 'bot-1',
    platform: 'telegram',
    name: 'TG 机器人',
    enabled: true,
    allowedReplyChatIds: ['g1'],
    allowedReplyUserIds: [],
    skills: [],
    ...overrides,
  } as BotIntegrationConfig;
}

/** 默认 props */
function baseProps() {
  const onChange = jest.fn();
  return {
    onChange,
    modelEntries: [] as UserModelEntry[],
  };
}

describe('SettingsBotsPanel', () => {
  it('空列表渲染空态与平台入口', () => {
    const { onChange } = baseProps();
    render(
      <I18nProvider>
        <SettingsBotsPanel
          value={[]}
          onChange={onChange}
          modelEntries={[]}
          shell={null}
        />
      </I18nProvider>,
    );
    expect(document.querySelector('.ref-settings-bots-empty')).toBeInTheDocument();
    expect(document.querySelectorAll('.ref-settings-bots-platform-card').length).toBeGreaterThan(0);
  });

  it('渲染渠道卡片并展示统计', () => {
    const { onChange } = baseProps();
    render(
      <I18nProvider>
        <SettingsBotsPanel
          value={[makeIntegration()]}
          onChange={onChange}
          modelEntries={[]}
          shell={null}
        />
      </I18nProvider>,
    );
    expect(screen.getByText('TG 机器人')).toBeInTheDocument();
    expect(document.querySelectorAll('.ref-settings-bot-card')).toHaveLength(1);
  });

  it('启停开关触发 onChange 翻转 enabled', () => {
    const { onChange } = baseProps();
    render(
      <I18nProvider>
        <SettingsBotsPanel
          value={[makeIntegration()]}
          onChange={onChange}
          modelEntries={[]}
          shell={null}
        />
      </I18nProvider>,
    );
    fireEvent.click(screen.getByRole('switch'));
    expect(onChange).toHaveBeenCalledTimes(1);
    const next = onChange.mock.calls[0][0] as BotIntegrationConfig[];
    expect(next[0].enabled).toBe(false);
  });

  it('删除按钮触发 onChange 移除对应渠道', () => {
    const { onChange } = baseProps();
    render(
      <I18nProvider>
        <SettingsBotsPanel
          value={[makeIntegration(), makeIntegration({ id: 'bot-2', name: '第二渠道' })]}
          onChange={onChange}
          modelEntries={[]}
          shell={null}
        />
      </I18nProvider>,
    );
    fireEvent.click(screen.getAllByRole('button', { name: '删除' })[0]);
    const next = onChange.mock.calls[0][0] as BotIntegrationConfig[];
    expect(next).toHaveLength(1);
    expect(next[0].id).toBe('bot-2');
  });

  it('连接测试在无 shell 时被禁用', () => {
    const { onChange } = baseProps();
    render(
      <I18nProvider>
        <SettingsBotsPanel
          value={[makeIntegration()]}
          onChange={onChange}
          modelEntries={[]}
          shell={null}
        />
      </I18nProvider>,
    );
    const testButton = screen.getAllByRole('button').find((button) =>
      button.textContent?.includes('测试'),
    );
    expect(testButton).toBeDefined();
    expect(testButton?.hasAttribute('disabled')).toBe(true);
  });

  it('有 shell 时连接测试成功展示成功态', async () => {
    const invoke = jest.fn().mockResolvedValue({ ok: true, message: 'pong' });
    const { onChange } = baseProps();
    render(
      <I18nProvider>
        <SettingsBotsPanel
          value={[makeIntegration()]}
          onChange={onChange}
          modelEntries={[]}
          shell={makeShell(invoke)}
        />
      </I18nProvider>,
    );
    const testButton = screen.getAllByRole('button').find((button) =>
      button.textContent?.includes('测试'),
    );
    fireEvent.click(testButton as HTMLElement);
    await waitFor(() =>
      expect(document.querySelector('.ref-settings-bot-connection.is-success')).toBeInTheDocument(),
    );
    expect(invoke).toHaveBeenCalledWith('settings:testBotConnection', expect.anything());
  });
});
