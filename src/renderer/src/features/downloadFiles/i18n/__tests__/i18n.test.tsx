import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { analyzeDownloadInput } from '../../../../../../shared/lib/download-source-input';
import { UrlDiagnostics } from '../../components/AddTaskDialog/UrlDiagnostics';
import { IntegrationView } from '../../pages/Integration/components/IntegrationView';
import { SETTING_CARDS } from '../../pages/Settings/constants';
import type { IntegrationViewProps } from '../../pages/Integration/types';
import {
  DownloadI18nProvider,
  createTranslate,
  setCurrentLocale,
  t,
  useI18n,
} from '../index';
import { messagesEn } from '../messages.en';
import { messagesZhCN } from '../messages.zh-CN';

/** 检测是否包含中日韩文字 */
const hasCjk = (value: string): boolean => /[\u4e00-\u9fff]/.test(value);

/** 集成页属性样例 */
const integrationProps: IntegrationViewProps = {
  health: {
    running: true,
    port: 17832,
    address: 'http://127.0.0.1:17832',
    wsUrl: 'ws://127.0.0.1:17832/ws',
    protocolVersion: 1,
    clientCount: 0,
    connectedCount: 0,
  },
  clients: [],
  loading: false,
  pairLoading: false,
  pairActionLoading: false,
  revokeLoading: false,
  pair: null,
  revokeTarget: null,
  message: null,
  messageError: false,
  onRefresh: jest.fn(),
  onStartPair: jest.fn(),
  onApprove: jest.fn(),
  onDeny: jest.fn(),
  onRequestRevoke: jest.fn(),
  onCancelRevoke: jest.fn(),
  onConfirmRevoke: jest.fn(),
  containerId: 'downloadFlatApp',
  cliIntegration: null,
  cliIntegrationLoading: false,
  cliIntegrationAction: null,
  onRefreshCliIntegration: jest.fn(),
  onCopyCliCommand: jest.fn(),
  onOpenCliFolder: jest.fn(),
  onCopyExtensionPath: jest.fn(),
  onOpenExtensionFolder: jest.fn(),
  onOpenProtocolSettings: jest.fn(),
  nativeHost: null,
  nativeHostLoading: false,
  nativeHostInstallLoading: false,
  nativeHostUninstallLoading: false,
  nativeHostIds: { chrome: '', edge: '', firefox: '' },
  nativeHostMessage: null,
  onRefreshNativeHost: jest.fn(),
  onInstallNativeHost: jest.fn(),
  onUninstallNativeHost: jest.fn(),
  onNativeHostIdChange: jest.fn(),
  desktopIntegration: null,
  desktopIntegrationLoading: false,
  desktopIntegrationInstallLoading: false,
  desktopIntegrationUninstallLoading: false,
  desktopIntegrationMessage: null,
  onRefreshDesktopIntegration: jest.fn(),
  onInstallDesktopIntegration: jest.fn(),
  onUninstallDesktopIntegration: jest.fn(),
};

/** 语言切换测试组件 */
const LocaleProbe: React.FC = () => {
  const { locale, setLocale, t } = useI18n();
  return (
    <div>
      <span data-testid="locale">{locale}</span>
      <span data-testid="label">{t('Download')}</span>
      <button type="button" onClick={() => setLocale('en')}>
        switch
      </button>
    </div>
  );
};

describe('downloadFiles i18n', () => {
  afterEach(() => {
    setCurrentLocale('zh-CN');
    window.localStorage.removeItem('download-center-language');
  });

  it('中英字典键完整且无缺失', () => {
    const zhKeys = Object.keys(messagesZhCN).sort();
    const enKeys = Object.keys(messagesEn).sort();
    expect(enKeys).toEqual(zhKeys);
    expect(zhKeys.length).toBeGreaterThan(1000);
    for (const key of zhKeys) {
      expect(hasCjk(key)).toBe(false);
      expect(messagesZhCN[key].length).toBeGreaterThan(0);
      expect(messagesEn[key].length).toBeGreaterThan(0);
    }
  });

  it('参数插值保留缺失占位符', () => {
    expect(t('Verified {0}/{1}', { '0': 3, '1': 10 })).toBe('已校验 3/10');
    expect(t('Line {0}')).toBe('第 {0} 行');
    expect(t('Unmapped key')).toBe('Unmapped key');
  });

  it('缺失翻译时明确回退到文案键', () => {
    expect(createTranslate('en')('Missing translation key')).toBe(
      'Missing translation key',
    );
    expect(createTranslate('zh-CN')('Missing translation key')).toBe(
      'Missing translation key',
    );
  });

  it('切换语言时实时刷新并持久化', () => {
    render(
      <DownloadI18nProvider>
        <LocaleProbe />
      </DownloadI18nProvider>,
    );
    expect(screen.getByTestId('locale')).toHaveTextContent('zh-CN');
    expect(screen.getByTestId('label')).toHaveTextContent('下载');

    fireEvent.click(screen.getByRole('button', { name: 'switch' }));

    expect(screen.getByTestId('locale')).toHaveTextContent('en');
    expect(screen.getByTestId('label')).toHaveTextContent('Download');
    expect(window.localStorage.getItem('download-center-language')).toBe('en');
  });

  it('关键组件在英文下渲染英文文案', () => {
    const lines = analyzeDownloadInput('https://a/f\nhttps://b/dir\\file');
    render(
      <DownloadI18nProvider initialLocale="en">
        <UrlDiagnostics lines={lines} onCorrect={jest.fn()} />
      </DownloadI18nProvider>,
    );

    expect(screen.getByText('Ready to submit 1 items')).toBeInTheDocument();
    expect(screen.getByText('Line 2')).toBeInTheDocument();
    expect(screen.queryByText('可提交 1 条')).not.toBeInTheDocument();
  });

  it('关键页面可分别渲染中文与英文', () => {
    const enView = render(
      <DownloadI18nProvider initialLocale="en">
        <IntegrationView {...integrationProps} />
      </DownloadI18nProvider>,
    );
    expect(screen.getByText('Extension integration')).toBeInTheDocument();
    expect(screen.getByText('Browser download capture')).toBeInTheDocument();
    expect(screen.queryByText('扩展集成')).not.toBeInTheDocument();
    enView.unmount();

    render(
      <DownloadI18nProvider initialLocale="zh-CN">
        <IntegrationView {...integrationProps} />
      </DownloadI18nProvider>,
    );
    expect(screen.getByText('扩展集成')).toBeInTheDocument();
    expect(screen.getByText('浏览器下载接管')).toBeInTheDocument();
  });

  it('数据常量随语言切换翻译', () => {
    setCurrentLocale('en');
    expect(SETTING_CARDS[0].title).toBe('General');
    expect(SETTING_CARDS[0].groups[0].fields[0].label).toBe('Auto-sync trackers');

    setCurrentLocale('zh-CN');
    expect(SETTING_CARDS[0].title).toBe('通用');
    expect(SETTING_CARDS[0].groups[0].fields[0].label).toBe('自动同步 Tracker');
  });
});
