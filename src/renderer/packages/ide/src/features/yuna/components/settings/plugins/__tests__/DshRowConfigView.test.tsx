/**
 * @jest-environment jsdom
 */
/**
 * DshRowConfigView 单元测试：官方 RowDetail 三段式渲染与形态分发。
 *
 * 口径：官方 Plugin Manager 行配置页——面包屑返回、行标题区、summary（行无描述时）
 * 与 page（含 form）分开渲染；插件贡献按 view 上下文自行分流。
 */
import { render, screen, fireEvent } from '@testing-library/react';
import { createElement } from 'react';

import { I18nProvider } from '../../../../../../../../agent-chat/src/i18n';
import { pluginSlotRegistry } from '../../../../../../../../agent-chat/src/extensions/pluginSlotsCore';
import { DshRowConfigView } from '../../../../../../../../agent-chat/src/components/settings/plugins/DshRowConfigView';

describe('DshRowConfigView', () => {
  const PLUGIN_ID = 'user:/tmp/plugins/demo';

  afterEach(() => {
    pluginSlotRegistry.dispose(PLUGIN_ID);
  });

  /** 注册一个记录 view 形态的假贡献 */
  function registerViewRecorder(pluginId: string, views: string[]): void {
    pluginSlotRegistry.register({
      slotId: 'settings.plugins.rowConfig',
      pluginId,
      renderer: (context) => {
        const view = (context as { view?: string }).view;
        if (view) {
          views.push(view);
        }
        return view === 'summary' ? createElement('p', null, 'SUMMARY-RENDERED') : null;
      },
    });
  }

  /** 包 Provider 渲染（入参为已构造元素） */
  function renderView(element: ReturnType<typeof createElement>): ReturnType<typeof render> {
    return render(createElement(I18nProvider, null, element));
  }

  it('无贡献时返回 null（面板回落 Schemastery 弹窗路径）', () => {
    const { container } = renderView(
      createElement(DshRowConfigView, {
        shell: null,
        pluginId: PLUGIN_ID,
        pluginName: 'Demo',
        onBack: () => undefined,
      }),
    );
    expect(container.querySelector('.ref-dsh-rowconfig')).toBeNull();
  });

  it('有贡献时渲染官方三段式：面包屑/标题区/detailSections', () => {
    const views: string[] = [];
    registerViewRecorder(PLUGIN_ID, views);
    const { container } = renderView(
      createElement(DshRowConfigView, {
        shell: null,
        pluginId: PLUGIN_ID,
        pluginName: 'Demo Plugin',
        onBack: () => undefined,
      }),
    );
    expect(container.querySelector('[data-plugin-row-detail]')).not.toBeNull();
    expect(container.querySelector('.ref-dsh-rowconfig-crumb')).not.toBeNull();
    expect(screen.getByText('Demo Plugin')).not.toBeNull();
    // info 贡献同时收到 summary 与 page 两种形态（官方 renderSlot 两次分发）
    expect(views).toEqual(expect.arrayContaining(['summary', 'page']));
    // info 行无描述：summary 形态渲染（官方行简介回落语义）
    expect(screen.getByText('SUMMARY-RENDERED')).not.toBeNull();
  });

  it('行有描述时不渲染 summary 形态（官方 description 优先语义）', () => {
    const views: string[] = [];
    registerViewRecorder(PLUGIN_ID, views);
    const { container } = renderView(
      createElement(DshRowConfigView, {
        shell: null,
        pluginId: PLUGIN_ID,
        pluginName: 'Demo Plugin',
        description: '一行描述',
        onBack: () => undefined,
      }),
    );
    expect(container.querySelector('.ref-dsh-rowconfig-desc')?.textContent).toBe('一行描述');
    expect(screen.queryByText('SUMMARY-RENDERED')).toBeNull();
    // info page 形态仍分发
    expect(views).toContain('page');
  });

  it('面包屑回调触发 onBack（返回插件列表）', () => {
    registerViewRecorder(PLUGIN_ID, []);
    let backCalled = false;
    const { container } = renderView(
      createElement(DshRowConfigView, {
        shell: null,
        pluginId: PLUGIN_ID,
        pluginName: 'Demo',
        onBack: () => {
          backCalled = true;
        },
      }),
    );
    fireEvent.click(container.querySelector('.ref-dsh-rowconfig-crumb') as HTMLElement);
    expect(backCalled).toBe(true);
  });

  it('countRowConfigContributions 按插件过滤贡献条数', async () => {
    registerViewRecorder(PLUGIN_ID, []);
    const mod = await import('../../../../../../../../agent-chat/src/components/settings/plugins/DshRowConfigView');
    expect(mod.countRowConfigContributions(PLUGIN_ID)).toBe(1);
    expect(mod.countRowConfigContributions('user:/other')).toBe(0);
  });
});


