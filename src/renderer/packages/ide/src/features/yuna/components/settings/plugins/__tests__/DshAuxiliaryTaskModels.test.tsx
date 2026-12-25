/**
 * 插件任务模型设置卡测试：无任务不渲染、任务行渲染与保存、失败重试。
 */
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';

import { I18nProvider } from '../../../../../../../../agent-chat/src/i18n';
import { DshAuxiliaryTaskModels } from '../../../../../../../../agent-chat/src/components/settings/plugins/DshAuxiliaryTaskModels';

/** 平台 shell 类型 */
type Shell = NonNullable<Window['yunaShell']>;

/** 远程调用参数消费面 */
interface RemoteCallPayload {
  /** 命名空间 */
  namespace?: string;
  /** 方法名 */
  method?: string;
  /** 入参 */
  args?: unknown[];
}

/** 构造设置描述 */
function makeSettings(model: unknown): { writable: boolean; namespaces: Array<{ ns: string; revision: number; value: unknown }> } {
  return {
    writable: true,
    namespaces: [{ ns: 'auxiliary-model-summary', revision: 2, value: model === undefined ? {} : { model } }],
  };
}

/** 构造测试 shell：行视图/目录/设置读写均由内存状态应答 */
function makeShell(options: { failCatalogOnce?: boolean; rows?: Array<{ id: string; disabled: boolean }> } = {}) {
  let settings = makeSettings('auxiliary');
  let failOnce = options.failCatalogOnce === true;
  const rows = options.rows ?? [{ id: 'row-summary', disabled: false }, { id: 'row-off', disabled: true }];
  const invoke = jest.fn((channel: string, payload: RemoteCallPayload) => {
    if (channel === 'plugins:listBundleRows') {
      return Promise.resolve({ ok: true, rows });
    }
    if (channel === 'cordis:remoteCall' && payload.namespace === 'models') {
      if (failOnce) {
        failOnce = false;
        return Promise.resolve({ ok: false, error: { code: 'gateway/remote-threw', message: 'catalog failed' } });
      }
      return Promise.resolve({
        ok: true,
        value: {
          default: { provider: 'p1', model: 'primary-model' },
          auxiliaryAutomatic: { provider: 'p1', model: 'helper-model' },
          auxiliarySlots: [
            {
              id: 'summary',
              rowId: 'row-summary',
              settingsNs: 'auxiliary-model-summary',
              label: { en: 'Summary', 'zh-CN': '摘要生成' },
              defaultModel: 'auxiliary',
              defaultEffort: 'inherit',
            },
            { id: 'off', rowId: 'row-off', settingsNs: 'auxiliary-model-off', label: '关闭任务', defaultModel: 'primary', defaultEffort: 'lowest' },
          ],
          groups: [
            {
              id: 'p1',
              name: '提供方一',
              models: [
                { id: 'primary-model', name: '主模型' },
                { id: 'helper-model', name: '辅助模型', reasoning: { efforts: [{ id: 'low', name: '低' }] } },
                { id: 'title-model', name: '标题模型' },
              ],
            },
          ],
        },
      });
    }
    if (channel === 'cordis:remoteCall' && payload.namespace === 'settings' && payload.method === 'describe') {
      return Promise.resolve({ ok: true, value: settings });
    }
    if (channel === 'cordis:remoteCall' && payload.namespace === 'settings' && payload.method === 'mutate') {
      const ns = payload.args?.[0] as string;
      const value = (payload.args?.[1] as Array<{ op: string; path: string[]; value?: unknown }>)
        .reduce<Record<string, unknown>>((draft, op) => {
          const key = op.path[0];
          if (op.op === 'unset') {
            delete draft[key];
          } else if (key) {
            draft[key] = op.value;
          }
          return draft;
        }, { ...(settings.namespaces[0].value as Record<string, unknown>) });
      settings = { writable: true, namespaces: [{ ns, revision: 3, value }] };
      return Promise.resolve({ ok: true, value: settings.namespaces[0] });
    }
    return Promise.reject(new Error(`unexpected ${channel}`));
  });
  return { shell: { invoke } as unknown as Shell, invoke };
}

/** 渲染卡片 */
function renderCard(shell: Shell, installDir = 'D:/plugins/demo') {
  return render(
    <I18nProvider>
      <DshAuxiliaryTaskModels shell={shell} installDir={installDir} />
    </I18nProvider>,
  );
}

describe('DshAuxiliaryTaskModels', () => {
  it('渲染启用行声明的任务并写入任务模型偏好', async () => {
    const { shell, invoke } = makeShell();
    renderCard(shell);

    const modelTrigger = await screen.findByRole('button', { name: '摘要生成 · 任务模型' });
    expect(modelTrigger).toHaveTextContent('跟随共享默认模型');
    expect(screen.queryByText('关闭任务')).not.toBeInTheDocument();

    fireEvent.click(modelTrigger);
    fireEvent.click(await screen.findByRole('option', { name: '标题模型 · 提供方一' }));

    await waitFor(() => {
      const mutate = invoke.mock.calls.find((call) =>
        call[0] === 'cordis:remoteCall' && (call[1] as RemoteCallPayload).method === 'mutate');
      expect(mutate).toBeDefined();
      expect((mutate?.[1] as RemoteCallPayload).args).toEqual([
        'auxiliary-model-summary',
        [
          { op: 'set', path: ['model'], value: { provider: 'p1', model: 'title-model' } },
          { op: 'unset', path: ['reasoningEffort'] },
        ],
        2,
      ]);
    });
  });

  it('没有可编辑任务时不渲染卡片', async () => {
    const { shell } = makeShell({ rows: [{ id: 'row-off', disabled: true }] });
    const view = renderCard(shell);
    await waitFor(() => expect(shell.invoke).toHaveBeenCalledWith('plugins:listBundleRows', { installDir: 'D:/plugins/demo' }));
    expect(view.container).toBeEmptyDOMElement();
  });

  it('读取失败显示重试，重试成功后渲染任务', async () => {
    const { shell } = makeShell({ failCatalogOnce: true });
    renderCard(shell);

    expect(await screen.findByText('读取任务模型设置失败。')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '重 试' }));

    expect(await screen.findByRole('button', { name: '摘要生成 · 任务模型' })).toBeInTheDocument();
    expect(screen.queryByText('读取任务模型设置失败。')).not.toBeInTheDocument();
  });
});
