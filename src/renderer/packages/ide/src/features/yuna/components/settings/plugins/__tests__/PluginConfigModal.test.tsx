/**
 * @jest-environment jsdom
 */
/**
 * PluginConfigModal 控件渲染测试：Schemastery 字段元数据 → IDE 内置 antd 控件投影。
 *
 * 口径：boolean→Switch、number→InputNumber、string→Input、array/object→TextArea、
 * enum→VoidSelect；与 IDE 设置域控件惯例一致（原生 input 不再使用）。
 */
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { createElement } from 'react';

import { I18nProvider } from '../../../../i18n';
import { PluginConfigModal } from '../PluginConfigModal';
import { pluginSlotRegistry } from '../../../../extensions/pluginSlotsCore';

describe('PluginConfigModal 控件投影', () => {
  beforeAll(() => {
    // info EditorThemeModal 挂载契约：窗口根容器 #root 先于弹窗存在
    const root = document.createElement('div');
    root.id = 'root';
    document.body.appendChild(root);
  });

  /** 构造带字段元数据的 shell mock */
  function makeShell(fields: unknown[]) {
    return {
      invoke: jest.fn(async (channel: string) => {
        if (channel === 'plugins:getConfig') {
          return { ok: true, fields, values: { greeting: 'hi', count: 3, enabled: true, tags: ['a'] } };
        }
        if (channel === 'plugins:saveConfig') {
          return { ok: true, values: {} };
        }
        return { ok: false };
      }),
    } as unknown as NonNullable<Window['yunaShell']>;
  }

  const FIELDS = [
    { key: 'greeting', type: 'string', title: '问候语', required: false },
    { key: 'count', type: 'number', title: '数量', required: false, min: 0, max: 10 },
    { key: 'enabled', type: 'boolean', title: '开关', required: false },
    { key: 'tags', type: 'array', title: '标签', required: false },
    { key: 'mode', type: 'enum', title: '模式', required: false, enumValues: ['fast', 'slow'] },
  ];

  it('string 字段渲染 antd Input 且可编辑', async () => {
    render(
      createElement(I18nProvider, null, createElement(PluginConfigModal, {
        shell: makeShell(FIELDS),
        installDir: '/tmp/plugins/demo',
        pluginName: 'Demo',
        onClose: () => undefined,
      })),
    );
    await waitFor(() => expect(screen.getByLabelText('问候语')).not.toBeNull());
    const input = screen.getByLabelText('问候语') as HTMLInputElement;
    expect(input.className).toContain('ant-input');
    fireEvent.change(input, { target: { value: 'changed' } });
    expect(input.value).toBe('changed');
  });

  it('boolean 字段渲染 antd Switch', async () => {
    render(
      createElement(I18nProvider, null, createElement(PluginConfigModal, {
        shell: makeShell(FIELDS),
        installDir: '/tmp/plugins/demo',
        pluginName: 'Demo',
        onClose: () => undefined,
      })),
    );
    await waitFor(() => expect(screen.getByLabelText('开关')).not.toBeNull());
    expect((screen.getByLabelText('开关') as HTMLElement).className).toContain('ant-switch');
  });

  it('number 字段渲染 antd InputNumber', async () => {
    render(
      createElement(I18nProvider, null, createElement(PluginConfigModal, {
        shell: makeShell(FIELDS),
        installDir: '/tmp/plugins/demo',
        pluginName: 'Demo',
        onClose: () => undefined,
      })),
    );
    await waitFor(() => {
      const el = document.querySelector('.ant-input-number');
      expect(el).not.toBeNull();
    });
  });

  it('array 字段渲染 antd TextArea', async () => {
    render(
      createElement(I18nProvider, null, createElement(PluginConfigModal, {
        shell: makeShell(FIELDS),
        installDir: '/tmp/plugins/demo',
        pluginName: 'Demo',
        onClose: () => undefined,
      })),
    );
    await waitFor(() => expect(document.querySelector('textarea.ant-input')).not.toBeNull());
  });

  it('弹窗标题带插件名插值（{{name}}）', async () => {
    render(
      createElement(I18nProvider, null, createElement(PluginConfigModal, {
        shell: makeShell(FIELDS),
        installDir: '/tmp/plugins/demo',
        pluginName: '桌宠',
        onClose: () => undefined,
      })),
    );
    await waitFor(() => expect(screen.getByText('配置 桌宠')).not.toBeNull());
  });

  it('详情槽位 plugins.detail.section 收到 flat owner subject 且按主体渲染', async () => {
    const pluginId = 'user:/tmp/plugins/demo';
    pluginSlotRegistry.register({
      slotId: 'plugins.detail.section',
      pluginId: 'contrib:section',
      renderer: (ctx) => {
        const subject = (ctx as { subject?: { kind?: string; pkg?: { name?: string } } }).subject;
        return createElement(
          'p',
          null,
          subject?.kind === 'bundle' ? `SECTION:${subject.pkg?.name}` : 'SECTION:unclaimed',
        );
      },
    });
    try {
      render(
        createElement(I18nProvider, null, createElement(PluginConfigModal, {
          shell: makeShell(FIELDS),
          installDir: '/tmp/plugins/demo',
          pluginName: 'Demo',
          pluginId,
          detailOwner: undefined,
          onClose: () => undefined,
        })),
      );
      await waitFor(() => expect(screen.getByText('SECTION:Demo')).not.toBeNull());
    } finally {
      pluginSlotRegistry.dispose('contrib:section');
    }
  });
});
