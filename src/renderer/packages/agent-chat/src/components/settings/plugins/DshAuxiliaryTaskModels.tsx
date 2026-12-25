/**
 * DshAuxiliaryTaskModels — 插件详情内「任务模型」设置卡（Yuna 原生最小等价实现）。
 *
 * 官方 `plugins.bundle.settings` 贡献在本宿主缺少 modelDirectories 客户端服务，
 * 故用本卡片承接同等能力：读取当前插件启用行声明的 auxiliaryModel 任务及其
 * `auxiliary-model-<task>` 设置命名空间，读写任务模型 / 推理强度偏好。
 *
 * 口径：
 *   - 仅当存在可编辑任务时渲染；加载中 / 失败给状态与重试；官方槽位已有贡献时让位。
 *   - 模型或推理强度写入带 revision 围栏；请求期间本行禁用，防重复提交。
 *   - 保存失败即重读权威设置，错误提示挂在对应任务行上，可点重试。
 */
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { Button } from 'antd';

import { useI18n } from '../../../i18n';
import { VoidSelect, type VoidSelectOption } from '../../common/VoidSelect';
import { isRenderablePluginSlotRegistration, pluginSlotRegistry } from '../../../extensions/pluginSlotsCore';
import {
  buildDshAuxiliaryModelEdits,
  loadDshAuxiliaryTaskSettings,
  previewDshAuxiliaryRoute,
  readDshAuxiliaryEfforts,
  readDshAuxiliaryPreference,
  resolveDshAuxiliaryLabel,
  writeDshAuxiliaryTaskPreference,
  type DshAuxiliaryModelCatalog,
  type DshAuxiliarySettingsView,
  type DshAuxiliaryTaskBinding,
  type DshAuxiliaryTaskModel,
  type DshAuxiliaryTaskSettings,
} from '../../../extensions/dshRuntime/dshAuxiliaryTaskModels';

/** 平台 shell 类型 */
type ShellApi = NonNullable<Window['yunaShell']>;

/** 组件入参 */
export interface DshAuxiliaryTaskModelsProps {
  /** 平台 shell（remote 桥数据面） */
  shell: ShellApi | null;
  /** 当前插件安装目录（按 bundle 启用行归属筛选任务） */
  installDir?: string | undefined;
}

/** 一次加载结果（附带来源目录，目录变化即丢弃旧值） */
interface LoadedState {
  /** 来源插件安装目录 */
  installDir: string;
  /** 任务模型设置 */
  data: DshAuxiliaryTaskSettings;
}

/** 精确路由的菜单值（JSON 编码避免与关键字冲突） */
function routeKey(route: { provider: string; model: string }): string {
  return JSON.stringify([route.provider, route.model]);
}

/** 当前模型选择对应的菜单值 */
function modelKey(model: DshAuxiliaryTaskModel | 'automatic'): string {
  return typeof model === 'string' ? model : routeKey(model);
}

/** 任务卡片属性 */
interface TaskRowProps {
  /** 任务与命名空间 */
  binding: DshAuxiliaryTaskBinding;
  /** 模型目录 */
  catalog: DshAuxiliaryModelCatalog;
  /** 界面语言 */
  locale: string;
  /** 翻译函数 */
  t: ReturnType<typeof useI18n>['t'];
  /** 当前行是否保存中 */
  saving: boolean;
  /** 是否整体只读或刷新中 */
  disabled: boolean;
  /** 当前行错误提示 */
  error: string | null;
  /** 选择模型（同时清空该任务推理强度覆盖） */
  onModel: (binding: DshAuxiliaryTaskBinding, model: DshAuxiliaryTaskModel) => void;
  /** 选择推理强度（空串表示回落默认策略） */
  onEffort: (binding: DshAuxiliaryTaskBinding, effort: string) => void;
}

/** 解析设置文档中可写的标记 */
function isWritable(settings: DshAuxiliarySettingsView | undefined): boolean {
  return settings?.writable !== false;
}

/**
 * 单个任务的任务模型行。
 * @param props 行属性
 * @returns 任务行
 */
function TaskRow(props: TaskRowProps) {
  const { binding, catalog, locale, t, saving, disabled, error, onModel, onEffort } = props;
  const { task, namespace } = binding;
  const preference = readDshAuxiliaryPreference(namespace, task);
  // info 任务行不提供共享默认的 automatic；正常读取不会出现，仅作类型收敛
  const taskModel: DshAuxiliaryTaskModel = preference.model === 'automatic' ? task.defaultModel : preference.model;
  const route = previewDshAuxiliaryRoute(catalog, taskModel);
  const efforts = readDshAuxiliaryEfforts(catalog, route);
  const currentKey = modelKey(taskModel);

  /** 模型菜单：跟随默认 / 当前会话主模型 + 提供方分组中的精确路由 */
  const modelOptions = useMemo<VoidSelectOption[]>(() => {
    const options: VoidSelectOption[] = [
      { value: 'auxiliary', label: t('settings.plugins.taskModels.followDefault') },
      { value: 'primary', label: t('settings.plugins.taskModels.primary') },
    ];
    for (const group of catalog.groups) {
      for (const model of group.models) {
        options.push({ value: routeKey({ provider: group.id, model: model.id }), label: `${model.name} · ${group.name}` });
      }
    }
    if (typeof taskModel === 'object' && !catalog.groups.some((group) =>
      group.id === taskModel.provider && group.models.some((model) => model.id === taskModel.model))) {
      options.push({
        value: currentKey,
        label: `${t('settings.plugins.taskModels.unavailable')} · ${taskModel.provider}/${taskModel.model}`,
        disabled: true,
      });
    }
    return options;
  }, [catalog.groups, currentKey, t, taskModel]);

  /** 推理强度菜单：默认策略 + 当前模型支持的强度 */
  const effortOptions = useMemo<VoidSelectOption[]>(() => {
    const options: VoidSelectOption[] = [
      { value: '', label: t('settings.plugins.taskModels.reasoningDefault') },
      ...efforts.map((effort) => ({ value: effort.id, label: effort.name })),
    ];
    if (preference.reasoningEffort !== undefined && !efforts.some((effort) => effort.id === preference.reasoningEffort)) {
      options.push({
        value: preference.reasoningEffort,
        label: `${t('settings.plugins.taskModels.unavailable')} · ${preference.reasoningEffort}`,
        disabled: true,
      });
    }
    return options;
  }, [efforts, preference.reasoningEffort, t]);

  /** 菜单选择模型：同值不提交，精确路由映射回 provider/model */
  const handleModelChange = useCallback((key: string) => {
    if (key === currentKey) {
      return;
    }
    if (key === 'auxiliary' || key === 'primary') {
      onModel(binding, key);
      return;
    }
    const group = catalog.groups.find((item) => item.models.some((model) => routeKey({ provider: item.id, model: model.id }) === key));
    if (group) {
      const model = group.models.find((item) => routeKey({ provider: group.id, model: item.id }) === key);
      if (model) {
        onModel(binding, { provider: group.id, model: model.id });
      }
    }
  }, [binding, catalog.groups, currentKey, onModel]);

  /** 菜单选择推理强度：空串表示清空本任务覆盖 */
  const handleEffortChange = useCallback((key: string) => {
    if (key === (preference.reasoningEffort ?? '')) {
      return;
    }
    onEffort(binding, key);
  }, [binding, onEffort, preference.reasoningEffort]);

  /** 任务展示名：内置任务允许通过 id 回落 */
  const label = resolveDshAuxiliaryLabel(task.label, locale) || task.id;
  /** 当前行是否禁用交互（保存中或整体只读） */
  const rowDisabled = disabled || saving;
  /** 推理强度是否可选：当前路由支持推理强度或已有显式覆盖 */
  const effortDisabled = rowDisabled || (efforts.length === 0 && preference.reasoningEffort === undefined);

  return (
    <div className="ref-task-models-row" data-auxiliary-slot={task.id}>
      <span className="ref-task-models-name">{label}</span>
      <div className="ref-task-models-field">
        <span className="ref-task-models-label">{t('settings.plugins.taskModels.model')}</span>
        <VoidSelect
          ariaLabel={`${label} · ${t('settings.plugins.taskModels.model')}`}
          value={currentKey}
          onChange={handleModelChange}
          options={modelOptions}
          disabled={rowDisabled}
        />
      </div>
      <div className="ref-task-models-field">
        <span className="ref-task-models-label">{t('settings.plugins.taskModels.reasoning')}</span>
        <VoidSelect
          ariaLabel={`${label} · ${t('settings.plugins.taskModels.reasoning')}`}
          value={preference.reasoningEffort ?? ''}
          onChange={handleEffortChange}
          options={effortOptions}
          disabled={effortDisabled}
        />
      </div>
      {saving ? <span className="ref-task-models-status" role="status">{t('settings.plugins.taskModels.saving')}</span> : null}
      {error ? <span className="ref-task-models-error" role="alert">{error}</span> : null}
    </div>
  );
}

/**
 * 插件任务模型设置卡。
 * @param props 平台 shell 与插件安装目录
 * @returns 任务模型卡；无可编辑任务或官方贡献已存在时为 null
 */
export function DshAuxiliaryTaskModels({ shell, installDir }: DshAuxiliaryTaskModelsProps) {
  const { t, locale } = useI18n();
  // info 官方 plugins.bundle.settings 贡献存在时让位，避免同页重复渲染两套任务设置
  const slotVersion = useSyncExternalStore(pluginSlotRegistry.subscribe, pluginSlotRegistry.getVersion, pluginSlotRegistry.getVersion);
  const officialContribution = useMemo(() => {
    void slotVersion;
    return pluginSlotRegistry.list('plugins.bundle.settings').some(isRenderablePluginSlotRegistration);
  }, [slotVersion]);

  // info 已加载结果（携带来源目录，切换目录时丢弃旧值）
  const [loaded, setLoaded] = useState<LoadedState | null>(null);
  // info 首次/重试加载中标记
  const [loading, setLoading] = useState(false);
  // info 加载失败标记（保留重试入口）
  const [loadError, setLoadError] = useState(false);
  // info 重试计数：递增触发读取 effect
  const [reloadToken, setReloadToken] = useState(0);
  // info 当前保存中的任务命名空间（同一时刻仅允许一个写入）
  const [savingNs, setSavingNs] = useState<string | null>(null);
  // info 任务行保存错误
  const [rowError, setRowError] = useState<{ ns: string; message: string } | null>(null);
  // info 在途写入标记（同步拦截同 tick 重复提交）
  const inFlightRef = useRef<Set<string>>(new Set());
  // info 请求序号：仅最新一次读取可回写状态
  const requestSeqRef = useRef(0);

  // info 读取任务模型设置：仅随 shell / 目录 / 重试计数变化触发
  useEffect(() => {
    const seq = ++requestSeqRef.current;
    if (!shell || !installDir) {
      setLoaded(null);
      setLoading(false);
      setLoadError(false);
      return undefined;
    }
    setLoading(true);
    setLoadError(false);
    setRowError(null);
    loadDshAuxiliaryTaskSettings(shell, installDir)
      .then((data) => {
        if (seq === requestSeqRef.current) {
          setLoaded({ installDir, data });
        }
      })
      .catch(() => {
        if (seq === requestSeqRef.current) {
          setLoadError(true);
        }
      })
      .finally(() => {
        if (seq === requestSeqRef.current) {
          setLoading(false);
        }
      });
    return undefined;
  }, [shell, installDir, reloadToken]);

  /** 重试读取（加载失败提示用） */
  const retry = useCallback(() => {
    setReloadToken((value) => value + 1);
  }, []);

  /** 当前目录对应的已加载结果 */
  const data = loaded !== null && loaded.installDir === installDir ? loaded.data : null;
  /** 写入一次任务偏好：模型或推理强度二选一 */
  const save = useCallback(async (binding: DshAuxiliaryTaskBinding, model: DshAuxiliaryTaskModel | undefined, effort?: string) => {
    if (!shell || !installDir) {
      return;
    }
    const ns = binding.namespace.ns;
    if (inFlightRef.current.has(ns)) {
      return;
    }
    inFlightRef.current.add(ns);
    setSavingNs(ns);
    setRowError(null);
    try {
      await writeDshAuxiliaryTaskPreference(shell, binding.namespace, buildDshAuxiliaryModelEdits(model, effort));
      // info 保存成功：重读权威值（含新 revision）并刷新全部任务视图
      const fresh = await loadDshAuxiliaryTaskSettings(shell, installDir);
      setLoaded({ installDir, data: fresh });
    } catch {
      // info 失败（冲突 / 校验拒绝 / 网络）：重读权威值，防止继续基于过期 revision 写入
      try {
        setLoaded({ installDir, data: await loadDshAuxiliaryTaskSettings(shell, installDir) });
      } catch {
        // info 重读也失败时保留当前快照，仅提示保存失败
      }
      setRowError({ ns, message: t('settings.plugins.taskModels.saveFailed') });
    } finally {
      inFlightRef.current.delete(ns);
      setSavingNs((current) => (current === ns ? null : current));
    }
  }, [installDir, shell, t]);

  /** 选择模型：同时清空该任务推理强度覆盖（官方同口径） */
  const handleModel = useCallback((binding: DshAuxiliaryTaskBinding, model: DshAuxiliaryTaskModel) => {
    void save(binding, model);
  }, [save]);

  /** 选择推理强度：仅写 effort，保留当前模型选择 */
  const handleEffort = useCallback((binding: DshAuxiliaryTaskBinding, effort: string) => {
    void save(binding, undefined, effort);
  }, [save]);

  // info 官方贡献已接管 / 缺少数据面依赖：不渲染
  if (officialContribution || !shell || !installDir) {
    return null;
  }
  // info 首次加载中：给出轻量占位（避免详情页突兀切换）
  if (data === null && loading) {
    return (
      <section className="ref-task-models-card" aria-busy="true">
        <p className="ref-task-models-desc">{t('settings.plugins.taskModels.loading')}</p>
      </section>
    );
  }
  // info 加载失败：显示错误与重试
  if (data === null && loadError) {
    return (
      <section className="ref-task-models-card" role="alert">
        <p className="ref-task-models-desc">{t('settings.plugins.taskModels.loadFailed')}</p>
        <div className="ref-task-models-actions">
          <Button size="small" onClick={retry}>{t('settings.plugins.taskModels.retry')}</Button>
        </div>
      </section>
    );
  }
  // info 无任务（或当前插件未声明任务）：不渲染
  if (data === null || data.tasks.length === 0) {
    return null;
  }
  /** 整体禁用：读取中或保存中 */
  const disabled = loading || savingNs !== null || !isWritable(data.settings);

  return (
    <section className="ref-task-models-card" aria-label={t('settings.plugins.taskModels.title')} aria-busy={loading || savingNs !== null}>
      <div className="ref-task-models-head">
        <h3 className="ref-task-models-title">{t('settings.plugins.taskModels.title')}</h3>
        <p className="ref-task-models-desc">{t('settings.plugins.taskModels.desc')}</p>
      </div>
      {data.tasks.map((binding) => (
        <TaskRow
          key={binding.namespace.ns}
          binding={binding}
          catalog={data.catalog}
          locale={locale}
          t={t}
          saving={savingNs === binding.namespace.ns}
          disabled={disabled}
          error={rowError?.ns === binding.namespace.ns ? rowError.message : null}
          onModel={handleModel}
          onEffort={handleEffort}
        />
      ))}
      {loading || savingNs !== null ? (
        <p className="ref-task-models-desc" role="status">{t('settings.plugins.taskModels.saving')}</p>
      ) : null}
      {rowError ? (
        <div className="ref-task-models-actions">
          <Button size="small" loading={savingNs !== null} onClick={retry}>{t('settings.plugins.taskModels.retry')}</Button>
        </div>
      ) : null}
    </section>
  );
}
