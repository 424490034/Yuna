// 思考档位徽标组件：auto 档渲染「自动 + 已解析」双字形，其余档位保留单档位文案
import type { ReactNode } from 'react';
import { render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import { I18nProvider } from '../../../../../../../agent-chat/src/i18n';
import { ThinkingLevelBadge } from '../../../../../../../agent-chat/src/components/common/ThinkingLevelBadge';

// 渲染徽标并包裹语言上下文
function renderBadge(node: ReactNode) {
  return render(<I18nProvider>{node}</I18nProvider>);
}

describe('ThinkingLevelBadge', () => {
  it('auto 档渲染自动字形与已解析字形两枚独立 glyph', () => {
    const { container } = renderBadge(<ThinkingLevelBadge level="auto" />);

    const glyphWrap = container.querySelector('.ref-think-badge-glyphs');
    const autoGlyph = container.querySelector('.ref-think-glyph--auto');
    const resolvedGlyph = container.querySelector('.ref-think-glyph--resolved');

    expect(glyphWrap).toBeTruthy();
    expect(autoGlyph?.textContent).toBe('⟳');
    expect(resolvedGlyph?.textContent).toBe('◒');
    // 两枚字形为不同节点且不同字符，避免粘连
    expect(autoGlyph).not.toBe(resolvedGlyph);
    expect(autoGlyph?.textContent).not.toBe(resolvedGlyph?.textContent);
  });

  it('auto 档徽标标题包含「自动」与已解析等级可读文案', () => {
    renderBadge(<ThinkingLevelBadge level="auto" />);
    expect(screen.getByTitle(/自动/)).toBeTruthy();
  });

  it('auto 档按模型支持集解析已解析字形', () => {
    const { container } = renderBadge(
      <ThinkingLevelBadge level="auto" supportedStandardEfforts={['low', 'medium']} />
    );
    expect(container.querySelector('.ref-think-glyph--resolved')?.textContent).toBe('◑');
    expect(container.querySelector('.ref-think-glyph--resolved--medium')).toBeTruthy();
  });

  it('非 auto 档保留原档位文案与徽标修饰类', () => {
    const { container } = renderBadge(<ThinkingLevelBadge level="persistent" />);
    expect(container.querySelector('.ref-model-dd-tag--think-persistent')).toBeTruthy();
    expect(container.textContent).toContain('∞');
    expect(container.querySelector('.ref-think-badge-glyphs')).toBeNull();
  });
});
