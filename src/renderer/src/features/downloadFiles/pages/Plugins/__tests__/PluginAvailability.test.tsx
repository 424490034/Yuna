import React from 'react';
import { render, screen } from '@testing-library/react';
import { setCurrentLocale, t } from '../../../i18n';
import { PluginAvailability } from '../components/PluginAvailability';

beforeAll(() => {
  setCurrentLocale('zh-CN');
});

describe('PluginAvailability', () => {
  it('展示外部插件不可用与内置回退状态', () => {
    render(
      <PluginAvailability
        items={[
          {
            id: 'broken.plugin',
            name: 'Broken plugin',
            builtin: false,
            error: '签名校验失败',
          },
        ]}
      />,
    );
    expect(screen.getByText(t('Unavailable plugins'))).toBeInTheDocument();
    expect(screen.getByText('Broken plugin')).toBeInTheDocument();
    expect(screen.getByText('签名校验失败')).toBeInTheDocument();
    expect(
      screen.getByText(t('Built-in fallback active')),
    ).toBeInTheDocument();
  });

  it('展示内置插件不可用状态', () => {
    render(
      <PluginAvailability
        items={[
          {
            id: 'builtin.missing',
            name: 'Missing builtin',
            builtin: true,
            error: '未注册',
          },
        ]}
      />,
    );
    expect(
      screen.getByText(t('Built-in plugin unavailable')),
    ).toBeInTheDocument();
    expect(
      screen.queryByText(t('Built-in fallback active')),
    ).not.toBeInTheDocument();
  });
});
