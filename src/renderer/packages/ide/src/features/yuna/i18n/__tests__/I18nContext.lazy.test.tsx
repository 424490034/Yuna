/** I18nProvider 切换到英文时异步加载语言包的行为测试 */
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ReactElement } from 'react';
import { I18nProvider, useI18n } from '../../../../../../agent-chat/src/i18n/I18nContext';
import { createTranslate } from '../../../../../../agent-chat/src/i18n/createTranslate';

/** 有中英文差异的探针文案键 */
const PROBE_KEY = 'settings.language';
/** 英文文案期望值 */
const EN_TEXT = 'Display language';

/** 读取语言上下文并暴露切换按钮的探针组件 */
function Probe(): ReactElement {
  const { locale, setLocale, t } = useI18n();
  return (
    <div>
      <span data-testid="locale">{locale}</span>
      <span data-testid="text">{t(PROBE_KEY)}</span>
      <button type="button" onClick={() => setLocale('en')}>
        switch-en
      </button>
    </div>
  );
}

describe('I18nProvider 懒加载', () => {
  it('切换英文后异步加载语言包并刷新文案，加载前保持默认语言回退', async () => {
    const zhText = createTranslate('zh-CN')(PROBE_KEY);
    expect(EN_TEXT).not.toBe(zhText);

    render(
      <I18nProvider>
        <Probe />
      </I18nProvider>,
    );

    expect(screen.getByTestId('text')).toHaveTextContent(zhText);

    fireEvent.click(screen.getByRole('button', { name: 'switch-en' }));
    expect(screen.getByTestId('locale')).toHaveTextContent('en');

    await waitFor(() => {
      expect(screen.getByTestId('text')).toHaveTextContent(EN_TEXT);
    });
  });
});
