/**
 * Model account 展示视图测试
 * 覆盖账户列表、凭据状态、模型目录、登录入口与错误/空态
 */
import { fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import { ModelAccountPanelView } from '../ModelAccountPanelView';
import type { ModelAccountView } from '../../../../apis/modelAccount';

/* 已就绪的 Kiro 账户 */
const READY_PROVIDER: ModelAccountView = {
  id: 'kiro',
  name: 'Kiro',
  apiProtocol: 'kiro-api',
  authModes: ['oauth_device', 'api_key'],
  defaultAuthMode: 'oauth_device',
  baseUrl: 'https://runtime.us-east-1.kiro.dev',
  defaultModelId: 'auto',
  loginHint: 'Kiro 需要设备登录或 API Key',
  supportsDynamicModels: true,
  supportsConnectionPrewarm: true,
  supportsThinkingProbe: false,
  credential: {
    status: 'ready',
    source: 'api_key',
    maskedCredential: 'ksk_****hijk',
    message: '凭据已就绪',
  },
  models: [{ id: 'auto', name: 'Kiro Auto' }],
  discoveryStatus: 'skipped',
  discoveryReason: 'provider_specific_discovery_requires_real_account',
};

/* 缺少凭据的 Modal 账户 */
const MISSING_PROVIDER: ModelAccountView = {
  id: 'modal',
  name: 'Modal',
  apiProtocol: 'openai-completions',
  authModes: ['api_key'],
  defaultAuthMode: 'api_key',
  baseUrl: 'https://inference.us-west.modal.direct/v1',
  loginHint: '请配置 Proxy Auth Token',
  supportsDynamicModels: true,
  supportsConnectionPrewarm: true,
  supportsThinkingProbe: true,
  credential: {
    status: 'skipped',
    reason: 'missing_credentials',
    message: '缺少凭据，请先登录或配置 API Key',
  },
  models: [],
  discoveryStatus: 'skipped',
  discoveryReason: 'missing_credentials',
};

/* 渲染视图 */
function renderView(overrides?: Partial<Parameters<typeof ModelAccountPanelView>[0]>) {
  return render(
    <ModelAccountPanelView
      providers={[READY_PROVIDER, MISSING_PROVIDER]}
      loading={false}
      error={null}
      messageByProvider={{}}
      busyProviderId={null}
      onLogin={jest.fn()}
      onDiscover={jest.fn()}
      {...overrides}
    />,
  );
}

describe('ModelAccountPanelView', () => {
  it('渲染账户列表与凭据状态', () => {
    renderView();
    expect(screen.getByText('Kiro')).toBeInTheDocument();
    expect(screen.getByText('Modal')).toBeInTheDocument();
    expect(screen.getByText('凭据已就绪')).toBeInTheDocument();
    expect(screen.getByText('缺少凭据')).toBeInTheDocument();
  });

  it('渲染模型目录与登录提示', () => {
    renderView();
    expect(screen.getByText('Kiro Auto')).toBeInTheDocument();
    expect(screen.getByText('暂无模型目录')).toBeInTheDocument();
    expect(screen.getByText(/设备登录或 API Key/)).toBeInTheDocument();
  });

  it('点击登录与刷新模型触发回调', () => {
    const onLogin = jest.fn();
    const onDiscover = jest.fn();
    /* Modal 具备动态发现能力时刷新按钮可点击 */
    const discoverable: ModelAccountView = {
      ...MISSING_PROVIDER,
      credential: { status: 'ready', message: '凭据已就绪' },
      discoveryStatus: 'ready',
    };
    renderView({ providers: [READY_PROVIDER, discoverable], onLogin, onDiscover });

    fireEvent.click(screen.getByText('登录'));
    expect(onLogin).toHaveBeenCalledWith('kiro');

    /* 第二个卡片（Modal）具备动态发现能力 */
    fireEvent.click(screen.getAllByText('刷新模型')[1]);
    expect(onDiscover).toHaveBeenCalledWith('modal');
  });

  it('凭据缺失时刷新模型按钮禁用', () => {
    renderView();
    const buttons = screen.getAllByText('刷新模型');
    /* Modal 卡片为第二个，发现不可用应禁用 */
    expect(buttons[1].closest('button')).toBeDisabled();
  });

  it('加载态、错误态与空态分别渲染并具备可访问语义', () => {
    const { rerender } = renderView({ loading: true });
    expect(screen.getByRole('status')).toHaveTextContent('加载中...');

    rerender(
      <ModelAccountPanelView
        providers={[]}
        loading={false}
        error="加载模型账号失败"
        messageByProvider={{}}
        busyProviderId={null}
        onLogin={jest.fn()}
        onDiscover={jest.fn()}
      />,
    );
    expect(screen.getByRole('alert')).toHaveTextContent('加载模型账号失败');

    rerender(
      <ModelAccountPanelView
        providers={[]}
        loading={false}
        error={null}
        messageByProvider={{}}
        busyProviderId={null}
        onLogin={jest.fn()}
        onDiscover={jest.fn()}
      />,
    );
    expect(screen.getByRole('status')).toHaveTextContent('暂无模型账号');
  });

  it('长文本节点带 title 便于完整信息查看', () => {
    renderView();
    expect(screen.getByText('Kiro')).toHaveAttribute('title', 'Kiro');
    expect(
      screen.getByText('https://runtime.us-east-1.kiro.dev'),
    ).toHaveAttribute('title', 'https://runtime.us-east-1.kiro.dev');
  });

  it('展示每个 Provider 的操作提示', () => {
    renderView({ messageByProvider: { kiro: '登录暂不可用' } });
    expect(screen.getByText('登录暂不可用')).toBeInTheDocument();
  });

  it('提供区块、列表与账户卡片语义，并为操作按钮补充账户名', () => {
    renderView();

    expect(screen.getByRole('region', { name: '模型账号' })).toBeInTheDocument();
    expect(screen.getByRole('list', { name: '模型账号列表' })).toBeInTheDocument();
    expect(screen.getAllByRole('listitem')).toHaveLength(2);
    expect(screen.getByRole('heading', { name: 'Kiro' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '登录 Kiro' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '刷新 Kiro 的模型' })).toBeInTheDocument();
  });

  it('英文语言下渲染英文文案与可访问名称', () => {
    renderView({ locale: 'en' });

    expect(screen.getByText('Model accounts')).toBeInTheDocument();
    expect(screen.getByText('Credential ready')).toBeInTheDocument();
    expect(screen.getByText('Missing credential')).toBeInTheDocument();
    expect(screen.getByText('No model catalog')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Log in to Kiro' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Refresh models for Kiro' })).toBeInTheDocument();
  });

  it('OAuth 已就绪时展示登出按钮并触发回调', () => {
    const onLogout = jest.fn();
    const oauthReady: ModelAccountView = {
      ...READY_PROVIDER,
      id: 'devin',
      name: 'Devin',
      authModes: ['oauth_browser', 'api_key'],
      credential: { status: 'ready', source: 'oauth', message: '凭据已就绪' },
    };
    renderView({ providers: [oauthReady], onLogout });

    fireEvent.click(screen.getByRole('button', { name: '退出 Devin 的登录' }));
    expect(onLogout).toHaveBeenCalledWith('devin');
  });

  it('登出执行中禁用并展示 loading', () => {
    const onLogout = jest.fn();
    const oauthReady: ModelAccountView = {
      ...READY_PROVIDER,
      id: 'devin',
      name: 'Devin',
      authModes: ['oauth_browser', 'api_key'],
      credential: { status: 'ready', source: 'oauth', message: '凭据已就绪' },
    };
    renderView({
      providers: [oauthReady],
      onLogout,
      busyProviderId: 'devin',
      busyAction: 'logout',
    });

    const button = screen.getByRole('button', { name: '退出 Devin 的登录' });
    expect(button).toBeDisabled();
    fireEvent.click(button);
    expect(onLogout).not.toHaveBeenCalled();
  });

  it('加载态标记 aria-busy 并保持状态语义', () => {
    const { container } = renderView({ loading: true });
    expect(container.querySelector('section')).toHaveAttribute('aria-busy', 'true');
    expect(screen.getByRole('status')).toHaveTextContent('加载中...');
  });
});
