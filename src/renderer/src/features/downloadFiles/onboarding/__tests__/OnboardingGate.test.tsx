import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { DownloadI18nProvider, useI18n } from '../../i18n';
import { DownloadOnboardingGate } from '../index';
import {
  ONBOARDING_STORAGE_KEY,
  saveOnboardingRecord,
} from '../storage';
import { DISCLAIMER_VERSION } from '../types';
import type { OnboardingRecord } from '../types';

jest.mock('../storage', () => {
  const actual = jest.requireActual('../storage');
  return {
    ...actual,
    saveOnboardingRecord: jest.fn(actual.saveOnboardingRecord),
  };
});

/** 保存记录 mock */
const saveMock = saveOnboardingRecord as jest.MockedFunction<
  typeof saveOnboardingRecord
>;

/** 合法记录样例 */
const RECORD: OnboardingRecord = {
  version: DISCLAIMER_VERSION,
  acceptedAt: '2026-01-01T00:00:00.000Z',
  locale: 'zh-CN',
};

/**
 * 写入引导记录
 * @param overrides 覆盖字段
 */
const seedRecord = (overrides: Partial<OnboardingRecord> = {}): void => {
  window.localStorage.setItem(
    ONBOARDING_STORAGE_KEY,
    JSON.stringify({ ...RECORD, ...overrides }),
  );
};

/** 重启后读取语言探针 */
const LocaleProbe: React.FC = () => {
  // 国际化上下文
  const { locale } = useI18n();
  return <span data-testid="restart-locale">{locale}</span>;
};

/**
 * 渲染门禁
 * @param onDecline 拒绝回调
 * @returns 渲染结果
 */
const renderGate = (onDecline = jest.fn()) =>
  render(
    <DownloadI18nProvider initialLocale="zh-CN">
      <DownloadOnboardingGate onDecline={onDecline}>
        <div>download center content</div>
      </DownloadOnboardingGate>
    </DownloadI18nProvider>,
  );

describe('DownloadOnboardingGate', () => {
  beforeEach(() => {
    window.localStorage.clear();
    saveMock.mockReset();
    saveMock.mockImplementation((record: OnboardingRecord) => {
      window.localStorage.setItem(
        ONBOARDING_STORAGE_KEY,
        JSON.stringify(record),
      );
    });
  });

  afterEach(() => {
    window.localStorage.clear();
  });

  it('首次打开时显示免责声明门禁', () => {
    renderGate();
    expect(screen.getByText('使用须知')).toBeInTheDocument();
    expect(screen.queryByText('download center content')).not.toBeInTheDocument();
  });

  it('已同意当前版本时直接进入下载中心', () => {
    seedRecord();
    renderGate();
    expect(screen.getByText('download center content')).toBeInTheDocument();
    expect(screen.queryByText('使用须知')).not.toBeInTheDocument();
  });

  it('拒绝后关闭下载中心且不记录同意', async () => {
    const onDecline = jest.fn();
    renderGate(onDecline);
    fireEvent.click(screen.getByRole('button', { name: '不同意' }));
    await waitFor(() => expect(onDecline).toHaveBeenCalledTimes(1));
    expect(window.localStorage.getItem(ONBOARDING_STORAGE_KEY)).toBeNull();
  });

  it('持久化失败时停留在语言步骤并可重试', async () => {
    saveMock.mockImplementationOnce(() => {
      throw new Error('write-failed');
    });
    renderGate();
    fireEvent.click(screen.getByRole('button', { name: '继续' }));
    fireEvent.click(screen.getByRole('button', { name: '同意并开始' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('无法保存选择');
    expect(screen.queryByText('download center content')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '重试' }));
    expect(await screen.findByText('download center content')).toBeInTheDocument();
    expect(saveMock).toHaveBeenCalledTimes(2);
  });

  it('连续提交只保存一次', async () => {
    renderGate();
    fireEvent.click(screen.getByRole('button', { name: '继续' }));
    const submit = screen.getByRole('button', { name: '同意并开始' });
    fireEvent.click(submit);
    fireEvent.click(submit);
    expect(await screen.findByText('download center content')).toBeInTheDocument();
    expect(saveMock).toHaveBeenCalledTimes(1);
  });

  it('条款版本升级后重新显示门禁', () => {
    seedRecord({ version: DISCLAIMER_VERSION - 1 });
    renderGate();
    expect(screen.getByText('使用须知')).toBeInTheDocument();
    expect(screen.queryByText('download center content')).not.toBeInTheDocument();
  });

  it('选择语言后重启仍保持', async () => {
    const first = renderGate();
    fireEvent.click(screen.getByRole('button', { name: '继续' }));
    fireEvent.click(screen.getByRole('button', { name: /English/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Agree and start' }));
    expect(await screen.findByText('download center content')).toBeInTheDocument();
    expect(window.localStorage.getItem('download-center-language')).toBe('en');
    first.unmount();

    render(
      <DownloadI18nProvider>
        <LocaleProbe />
      </DownloadI18nProvider>,
    );
    expect(screen.getByTestId('restart-locale')).toHaveTextContent('en');
  });

  it('切换语言不会重置引导步骤', async () => {
    renderGate();
    fireEvent.click(screen.getByRole('button', { name: '继续' }));
    expect(screen.getByText('选择语言')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /English/ }));

    expect(screen.getByText('Choose your language')).toBeInTheDocument();
    expect(screen.queryByText('Usage notice')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Agree and start' })).toBeInTheDocument();
    await waitFor(() =>
      expect(
        window.localStorage.getItem('download-center-language'),
      ).toBe('en'),
    );
  });
});
