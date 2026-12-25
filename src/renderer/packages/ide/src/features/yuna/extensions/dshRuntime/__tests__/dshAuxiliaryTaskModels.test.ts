/**
 * 插件任务模型设置数据面测试：任务归属筛选、偏好读取、路径操作、远程桥调用。
 */
import {
  buildDshAuxiliaryModelEdits,
  loadDshAuxiliaryTaskSettings,
  previewDshAuxiliaryRoute,
  readDshAuxiliaryEfforts,
  readDshAuxiliaryPreference,
  selectDshAuxiliaryTasks,
  writeDshAuxiliaryTaskPreference,
  type DshAuxiliaryModelCatalog,
  type DshAuxiliaryTask,
} from '../../../../../../../agent-chat/src/extensions/dshRuntime/dshAuxiliaryTaskModels';

/** 平台 shell 替身类型 */
type Shell = NonNullable<Window['yunaShell']>;

/** 构造任务声明 */
function makeTask(overrides: Partial<DshAuxiliaryTask> = {}): DshAuxiliaryTask {
  return {
    id: 'summary',
    rowId: 'row-summary',
    settingsNs: 'auxiliary-model-summary',
    label: { en: 'Summary', 'zh-CN': '摘要生成' },
    defaultModel: 'auxiliary',
    defaultEffort: 'inherit',
    ...overrides,
  };
}

/** 构造模型目录 */
function makeCatalog(tasks: DshAuxiliaryTask[]): DshAuxiliaryModelCatalog {
  return {
    default: { provider: 'p1', model: 'primary-model' },
    auxiliaryAutomatic: { provider: 'p1', model: 'helper-model' },
    auxiliarySlots: tasks,
    groups: [
      {
        id: 'p1',
        name: '提供方一',
        models: [
          { id: 'primary-model', name: '主模型' },
          { id: 'helper-model', name: '辅助模型', reasoning: { efforts: [{ id: 'low', name: '低' }, { id: 'high', name: '高' }] } },
          { id: 'title-model', name: '标题模型' },
        ],
      },
    ],
  };
}

describe('dshAuxiliaryTaskModels 数据面', () => {
  it('仅选中启用行声明且设置命名空间存在的任务', () => {
    const tasks = [
      makeTask(),
      makeTask({ id: 'disabled-row', rowId: 'row-disabled', settingsNs: 'auxiliary-model-disabled' }),
      makeTask({ id: 'no-row', rowId: undefined }),
      makeTask({ id: 'no-namespace', rowId: 'row-summary', settingsNs: 'auxiliary-model-missing' }),
    ];
    const selected = selectDshAuxiliaryTasks(
      makeCatalog(tasks),
      { writable: true, namespaces: [{ ns: 'auxiliary-model-summary', revision: 3, value: {} }] },
      new Set(['row-summary', 'row-disabled']),
    );
    expect(selected.map((item) => item.task.id)).toEqual(['summary']);
    expect(selected[0].namespace.ns).toBe('auxiliary-model-summary');
  });

  it('读取任务偏好：缺省跟随默认策略，显式路由与推理强度覆盖生效', () => {
    const task = makeTask();
    expect(readDshAuxiliaryPreference({ ns: 'n', revision: 0 }, task)).toEqual({ model: 'auxiliary' });
    expect(readDshAuxiliaryPreference({ ns: 'n', revision: 0, value: { model: 'primary', reasoningEffort: 'high' } }, task))
      .toEqual({ model: 'primary', reasoningEffort: 'high' });
    expect(readDshAuxiliaryPreference(
      { ns: 'n', revision: 0, value: { model: { provider: 'p1', model: 'title-model' } } },
      task,
    )).toEqual({ model: { provider: 'p1', model: 'title-model' } });
    expect(readDshAuxiliaryPreference({ ns: 'n', revision: 0, value: { model: 'primary' } }, makeTask({ defaultModel: 'primary' })))
      .toEqual({ model: 'primary' });
  });

  it('选择模型时清除该任务推理强度覆盖，单选强度只写推理强度', () => {
    expect(buildDshAuxiliaryModelEdits({ provider: 'p1', model: 'title-model' })).toEqual([
      { op: 'set', path: ['model'], value: { provider: 'p1', model: 'title-model' } },
      { op: 'unset', path: ['reasoningEffort'] },
    ]);
    expect(buildDshAuxiliaryModelEdits(undefined, 'high')).toEqual([{ op: 'set', path: ['reasoningEffort'], value: 'high' }]);
    expect(buildDshAuxiliaryModelEdits(undefined, '')).toEqual([{ op: 'unset', path: ['reasoningEffort'] }]);
    expect(buildDshAuxiliaryModelEdits(undefined)).toEqual([]);
  });

  it('按模型选择解析预览路由与推理强度列表', () => {
    const catalog = makeCatalog([makeTask()]);
    expect(previewDshAuxiliaryRoute(catalog, 'auxiliary')).toEqual({ provider: 'p1', model: 'helper-model' });
    expect(previewDshAuxiliaryRoute(catalog, 'primary')).toEqual({ provider: 'p1', model: 'primary-model' });
    expect(previewDshAuxiliaryRoute(catalog, { provider: 'p1', model: 'title-model' })).toEqual({ provider: 'p1', model: 'title-model' });
    expect(previewDshAuxiliaryRoute({ ...catalog, auxiliaryAutomatic: 'primary' }, 'auxiliary'))
      .toEqual({ provider: 'p1', model: 'primary-model' });
    expect(readDshAuxiliaryEfforts(catalog, { provider: 'p1', model: 'helper-model' }).map((item) => item.id)).toEqual(['low', 'high']);
    expect(readDshAuxiliaryEfforts(catalog, { provider: 'p1', model: 'title-model' })).toEqual([]);
    expect(readDshAuxiliaryEfforts(catalog, undefined)).toEqual([]);
  });

  it('加载时先按 bundle 行筛选，再读取模型目录与设置描述', async () => {
    const invoke = jest.fn((channel: string, payload: { namespace?: string; method?: string }) => {
      if (channel === 'plugins:listBundleRows') {
        return Promise.resolve({ ok: true, rows: [{ id: 'row-summary', disabled: false }, { id: 'row-off', disabled: true }] });
      }
      if (channel === 'cordis:remoteCall' && payload.namespace === 'models') {
        return Promise.resolve({ ok: true, value: makeCatalog([makeTask(), makeTask({ id: 'off', rowId: 'row-off', settingsNs: 'auxiliary-model-off' })]) });
      }
      if (channel === 'cordis:remoteCall' && payload.namespace === 'settings') {
        return Promise.resolve({
          ok: true,
          value: {
            writable: true,
            namespaces: [
              { ns: 'auxiliary-model-summary', revision: 2, value: { model: 'auxiliary' } },
              { ns: 'auxiliary-model-off', revision: 1, value: {} },
            ],
          },
        });
      }
      return Promise.reject(new Error(`unexpected ${channel}`));
    });
    const loaded = await loadDshAuxiliaryTaskSettings({ invoke } as unknown as Shell, 'D:/plugins/demo');
    expect(loaded.tasks.map((item) => item.task.id)).toEqual(['summary']);
    expect(invoke).toHaveBeenCalledWith('plugins:listBundleRows', { installDir: 'D:/plugins/demo' });
    expect(invoke).toHaveBeenCalledWith('cordis:remoteCall', { namespace: 'models', method: 'catalog', args: [] });
    expect(invoke).toHaveBeenCalledWith('cordis:remoteCall', { namespace: 'settings', method: 'describe', args: [] });
  });

  it('bundle 无启用行时不调用远程模型目录', async () => {
    const invoke = jest.fn().mockResolvedValue({ ok: true, rows: [{ id: 'row-off', disabled: true }] });
    const loaded = await loadDshAuxiliaryTaskSettings({ invoke } as unknown as Shell, 'D:/plugins/off');
    expect(loaded.tasks).toEqual([]);
    expect(invoke).toHaveBeenCalledTimes(1);
    expect(invoke).toHaveBeenCalledWith('plugins:listBundleRows', { installDir: 'D:/plugins/off' });
  });

  it('写入偏好经 settings/mutate 携带命名空间 revision', async () => {
    const invoke = jest.fn().mockResolvedValue({ ok: true, value: { ns: 'auxiliary-model-summary', revision: 3, value: {} } });
    const namespace = { ns: 'auxiliary-model-summary', revision: 2, value: {} };
    const updated = await writeDshAuxiliaryTaskPreference(
      { invoke } as unknown as Shell,
      namespace,
      buildDshAuxiliaryModelEdits('primary'),
    );
    expect(invoke).toHaveBeenCalledWith('cordis:remoteCall', {
      namespace: 'settings',
      method: 'mutate',
      args: ['auxiliary-model-summary', [{ op: 'set', path: ['model'], value: 'primary' }, { op: 'unset', path: ['reasoningEffort'] }], 2],
    });
    expect(updated.revision).toBe(3);
  });

  it('远程桥返回失败时抛出带错误码的错误', async () => {
    const invoke = jest.fn().mockResolvedValue({ ok: false, error: { code: 'gateway/not-found', message: 'missing' } });
    await expect(writeDshAuxiliaryTaskPreference(
      { invoke } as unknown as Shell,
      { ns: 'auxiliary-model-summary', revision: 1, value: {} },
      buildDshAuxiliaryModelEdits('primary'),
    )).rejects.toMatchObject({ code: 'gateway/not-found', message: 'missing' });
  });
});
