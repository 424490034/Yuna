import React from 'react';
import { render, screen } from '@testing-library/react';
import { Form } from 'antd';
import { setCurrentLocale, t } from '../../../i18n';
import { AdvancedFields } from '../AdvancedFields';

beforeAll(() => {
  setCurrentLocale('zh-CN');
});

describe('AdvancedFields', () => {
  it('链接模式渲染本地化字段标签与占位文案', () => {
    render(
      <Form>
        <AdvancedFields torrentMode={false} />
      </Form>,
    );

    expect(screen.getByText(t('User-Agent'))).toBeInTheDocument();
    expect(screen.getByText(t('Referer'))).toBeInTheDocument();
    expect(screen.getByText(t('Cookie'))).toBeInTheDocument();
    expect(screen.getByText(t('Authorization'))).toBeInTheDocument();
    expect(
      screen.getByPlaceholderText(t('https://example.com')),
    ).toBeInTheDocument();
    expect(
      screen.getByPlaceholderText(
        t('Proxy format: [http://][USER:PASSWORD@]HOST[:PORT]'),
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByPlaceholderText(t('name=value; name2=value2')),
    ).toBeInTheDocument();
    expect(
      screen.getByPlaceholderText(t('Bearer ... or Basic ...')),
    ).toBeInTheDocument();
  });

  it('种子模式渲染本地化限速与做种字段', () => {
    render(
      <Form>
        <AdvancedFields torrentMode />
      </Form>,
    );

    expect(screen.getByText(t('Download limit'))).toBeInTheDocument();
    expect(screen.getByText(t('Upload limit'))).toBeInTheDocument();
    expect(screen.getByText(t('Share ratio'))).toBeInTheDocument();
    expect(screen.getByText(t('Seed time (minutes)'))).toBeInTheDocument();
  });
});
