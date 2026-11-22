// info OMP Provider UI 视图模型测试：账户列表 / 凭据状态 / 发现可用性 / 原因文案

import { buildOmpProviderViews, describeOmpReason } from '../uiView';

// info 固定时间戳，保证种子目录可断言
const NOW = 1_700_000_000_000;

describe('buildOmpProviderViews', () => {
  it('按定义顺序输出 Kiro / Devin / Modal / Bifrost 四个 Provider', () => {
    const views = buildOmpProviderViews({ env: {}, now: NOW });
    expect(views.map((view) => view.id)).toEqual([
      'kiro',
      'devin',
      'modal',
      'bifrost',
    ]);
  });

  it('无环境凭据时全部为 skipped 且给出登录提示', () => {
    const views = buildOmpProviderViews({ env: {}, now: NOW });
    for (const view of views) {
      expect(view.credential.status).toBe('skipped');
      expect(view.credential.reason).toBe('missing_credentials');
      expect(view.credential.message).toContain('缺少凭据');
      expect(view.loginHint.length).toBeGreaterThan(0);
    }
  });

  it('Kiro 命中环境 API Key 后凭据就绪但专用协议发现保持 skipped', () => {
    const views = buildOmpProviderViews({
      env: { KIRO_API_KEY: 'ksk_abcdefghijk' },
      now: NOW,
    });
    const kiro = views.find((view) => view.id === 'kiro');
    expect(kiro?.credential.status).toBe('ready');
    expect(kiro?.credential.source).toBe('api_key');
    expect(kiro?.credential.maskedCredential).toBe('ksk_*******hijk');
    expect(kiro?.discoveryStatus).toBe('skipped');
    expect(kiro?.discoveryReason).toBe(
      'provider_specific_discovery_requires_real_account',
    );
    expect(kiro?.models.map((model) => model.id)).toEqual(['auto']);
  });

  it('Modal 命中 Proxy Token 后端点与动态发现可用', () => {
    const views = buildOmpProviderViews({
      env: { MODAL_PROXY_TOKEN: 'token-12345678' },
      now: NOW,
    });
    const modal = views.find((view) => view.id === 'modal');
    expect(modal?.credential.status).toBe('ready');
    expect(modal?.apiProtocol).toBe('openai-completions');
    expect(modal?.baseUrl).toBe('https://inference.us-west.modal.direct/v1');
    expect(modal?.discoveryStatus).toBe('ready');
    expect(modal?.defaultModelId).toContain('modal-labs');
  });

  it('Devin 专用协议无通用发现能力', () => {
    const views = buildOmpProviderViews({ env: {}, now: NOW });
    const devin = views.find((view) => view.id === 'devin');
    expect(devin?.supportsDynamicModels).toBe(true);
    expect(devin?.discoveryStatus).toBe('skipped');
    expect(devin?.discoveryReason).toBe(
      'provider_specific_discovery_requires_real_account',
    );
  });
});

describe('describeOmpReason', () => {
  it('已知原因返回中文说明', () => {
    expect(describeOmpReason('oauth_not_configured')).toContain('OAuth');
    expect(describeOmpReason('api_key_required')).toContain('API Key');
  });

  it('未知原因原样透出，空原因回退缺少凭据', () => {
    expect(describeOmpReason('custom_reason')).toBe('custom_reason');
    expect(describeOmpReason(undefined)).toContain('缺少凭据');
  });
});
