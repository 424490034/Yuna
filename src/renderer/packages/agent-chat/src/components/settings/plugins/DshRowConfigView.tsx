/**
 * DshRowConfigView — DSH `plugins.row.config` 槽位的宿主容器（官方 RowDetail 形态）。
 *
 * 官方 Plugin Manager 的行配置页结构（保持一致复刻，展现形式一致）：
 *   1. 面包屑行：返回插件列表（官方 backToPackage 语义，宿主回落到插件卡片列表）
 *   2. 行标题区：插件名 + rowId（official 的 moduleName 同位）
 *   3. detailSections 区：summary 形态（行无描述时）与 page 形态（配置表单）分开渲染
 *
 * 口径：
 *   - 插件贡献经槽位注册表渲染（官方 renderSlot("plugins.row.config", ...) 同语义）：
 *     summary 视图与 page 视图分别按 view 过滤——插件组件在 view='summary' 渲染一行
 *     简介、view='page' 渲染完整表单（官方 PluginConfigViewProps 契约）
 *   - form 由宿主 configForms 桥按插件贡献键构造（官方 formFor(rowId) 同语义）
 *   - 仅颜色主题随 IDE（--void-* 令牌经 .ref-plugin-slot-scope 别名层适配），
 *     结构与官方一致：data-plugin-config / data-plugin-row-detail 标记保留
 */
import { useSyncExternalStore, useMemo, type ReactNode } from 'react';

import {
  isRenderablePluginSlotRegistration,
  pluginSlotRegistry,
  type PluginSlotContext,
} from '../../../extensions/pluginSlotsCore';
import {
  getDshConfigFormsService,
  type DshConfigForm,
} from '../../../extensions/dshRuntime/dshConfigFormsBridge';
import { useI18n } from '../../../i18n';
import { PluginSlotOutlet } from '../../../extensions/PluginSlotOutlet';
import { buildRowDetailOwner } from '../../../utils/pluginDetailSubject';
import type { PluginDetailOwnerProps } from '../../../types/pluginDetailTypes';
import { DshAuxiliaryTaskModels } from './DshAuxiliaryTaskModels';

/** 平台 shell 类型 */
type ShellApi = NonNullable<Window['yunaShell']>;

/** 容器入参 */
export interface DshRowConfigViewProps {
  /** 平台 shell（configForms 数据面） */
  shell: ShellApi | null;
  /** 目标插件贡献键（scope:installDir） */
  pluginId: string;
  /** 插件展示名（标题区） */
  pluginName: string;
  /** 行 id（官方 rowId；与标题同名时官方不重复显示 code 行） */
  rowId?: string;
  /** 行元数据描述（有值时官方不渲染 summary 视图） */
  description?: string;
  /** 详情槽位 owner props（官方 PluginDetailProps {subject: row 主体}） */
  detailOwner?: PluginDetailOwnerProps;
  /** 返回插件列表回调（面包屑） */
  onBack: () => void;
  /** 插件安装目录（任务模型设置的数据面定位本插件启用行） */
  installDir?: string | undefined;
}

/** 槽位上下文扩展：rowConfig 槽注入官方 PluginConfigViewProps 形态（view/form 由渲染器按形态分发） */
export type DshRowConfigSlotContext = PluginSlotContext & {
  /** 官方 PluginConfigViewProps.view */
  view?: 'summary' | 'page';
  /** 官方 ConfigPageForm（{state, mutate}） */
  form?: { state: unknown; mutate: (ops: readonly unknown[], expectedRevision?: number) => Promise<boolean> };
  /** keyed 槽 key（官方 包名#rowId；宿主以插件贡献键代，插件自行读取） */
  rowKey?: string;
};

/** 槽位贡献条目（渲染器 + 过滤用元数据） */
interface RowConfigContribution {
  /** 贡献序键（pluginId#index） */
  key: string;
  /** 插件提供的渲染器 */
  renderer: (context: PluginSlotContext) => unknown;
}

/**
 * 订阅并读取 rowConfig 槽的贡献清单
 *
 * @param pluginId 插件贡献键（过滤）
 * @returns 贡献列表（注册表变更自动刷新）
 */
function useRowConfigContributions(pluginId: string): RowConfigContribution[] {
  const version = useSyncExternalStore(
    pluginSlotRegistry.subscribe,
    pluginSlotRegistry.getVersion,
    pluginSlotRegistry.getVersion,
  );
  // info version 仅作订阅依赖：注册表变化时本组件重算贡献清单
  void version;
  return pluginSlotRegistry
    .list('settings.plugins.rowConfig')
    .filter(isRenderablePluginSlotRegistration)
    .filter((registration) => registration.pluginId === pluginId)
    .map((registration, index) => ({
      key: `${registration.pluginId}#${index}`,
      renderer: registration.renderer,
    }));
}

/** 官方 ConfigPageForm 快照消费面（useSyncExternalStore 用） */
interface PageFormState {
  status: 'loading' | 'ready' | 'unavailable';
  value: Record<string, unknown> | undefined;
  revision: number | undefined;
  writable: boolean;
  mode: 'host' | 'memory';
}

/** 官方 ConfigForm 消费面（宿主容器构造 form 用） */
interface ConfigFormLike {
  getSnapshot(): PageFormState;
  subscribe(listener: () => void): () => void;
  mutate(ops: readonly unknown[], expectedRevision?: number): Promise<boolean>;
}

/**
 * 官方 SettingsForm 行为的宿主侧最小保持一致：form 就绪即渲染占位说明（loading 期间）。
 *
 * 注意：不在宿主容器订阅快照——getSnapshot 返回新对象会违反 React useSyncExternalStore
 * 的缓存契约（无限重渲染）；订阅职责归插件组件（官方插件侧 useDraft 模式），容器只构造
 * ConfigPageForm 形态（{state, mutate}）注入 props。
 */
function RowConfigFormHost({ formReady, t }: { formReady: boolean; t: (key: string) => string }): ReactNode {
  // info shell 可用但 configForms 服务缺位（理论不可达）：给出宿主侧说明文案
  if (!formReady) {
    return <p className="ref-settings-proxy-hint">{t('settings.plugins.rowConfig.loading')}</p>;
  }
  return null;
}

/** 渲染归一：undefined/null/boolean 渲染为空（保持一致 PluginSlotOutlet.normalizeRendered 口径） */
function normalizeRendered(rendered: unknown): ReactNode {
  if (rendered === null || rendered === undefined || typeof rendered === 'boolean') {
    return null;
  }
  if (typeof rendered === 'string' || typeof rendered === 'number') {
    return rendered;
  }
  if (typeof rendered === 'object') {
    return rendered as ReactNode;
  }
  return null;
}

/** 单贡献渲染（同步异常就地吞掉：插件缺陷不拖垮配置页，错误边界语义同 Outlet） */
function renderContribution(contribution: RowConfigContribution, context: PluginSlotContext): ReactNode {
  try {
    return normalizeRendered(contribution.renderer(context));
  } catch {
    return null;
  }
}

/**
 * DSH 行配置视图容器（官方 RowDetail 三段式）
 *
 * @param props 插件身份与返回回调
 * @returns 配置视图；插件无 rowConfig 贡献时为 null
 */
export function DshRowConfigView(props: DshRowConfigViewProps): ReactNode {
  const { shell, pluginId, pluginName, rowId, description, detailOwner, onBack, installDir } = props;
  const { t } = useI18n();
  const contributions = useRowConfigContributions(pluginId);
  // info 详情槽位 owner：缺省按插件名与行 id 构造 row 主体（官方 PluginDetailProps {subject}）
  const resolvedDetailOwner = useMemo<PluginDetailOwnerProps>(
    () =>
      detailOwner ??
      buildRowDetailOwner(
        { pluginName, version: null, enabled: true },
        { rowId: rowId ?? pluginName, moduleName: pluginName, enabled: true },
      ),
    [detailOwner, pluginName, rowId],
  );

  // info 官方 formFor(rowId) 同语义：configForms 服务可用时按插件贡献键构造 ConfigPageForm。
  //      shell 直传服务工厂（即时回退），不依赖全局 bind 的完成时机
  let form: ConfigFormLike | null = null;
  if (shell) {
    const service = getDshConfigFormsService(shell);
    const candidate = service?.get(pluginId) as unknown as ConfigFormLike & { pageForm?: unknown };
    if (candidate) {
      form = candidate;
    }
  }

  if (contributions.length === 0) {
    return null;
  }

  /** 槽位上下文基底（rowConfig 槽无会话语义，工作区留空） */
  const baseContext: DshRowConfigSlotContext = {
    threadId: null,
    workspaceRoot: null,
    activeWorkflowId: null,
    t,
    rowKey: pluginId,
  };

  /** summary 形态上下文（官方 renderSlot(..., {view:'summary'})） */
  const summaryContext: DshRowConfigSlotContext = {
    ...baseContext,
    view: 'summary',
    form: undefined,
  };

  /** page 形态上下文（官方 renderSlot(..., {view:'page', form})） */
  const pageContext: DshRowConfigSlotContext = {
    ...baseContext,
    view: 'page',
    form: form
      ? {
          state: form.getSnapshot(),
          mutate: (ops: readonly unknown[], expectedRevision?: number) => form!.mutate(ops, expectedRevision),
        }
      : undefined,
  };

  return (
    // info 官方 PluginManagerPage.page 容器语义：居中列 + max-width 960 + 底部留白
    <div className="ref-dsh-rowconfig" data-plugin-row-detail={pluginId}>
      {/* 官方 detailTop：面包屑（crumb 纯文字钮 + 旋转 chevron） */}
      <div className="ref-dsh-rowconfig-top">
        <button type="button" className="ref-dsh-rowconfig-crumb" onClick={onBack}>
          <svg className="ref-dsh-rowconfig-crumbIcon" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
            <path d="M15 18l-6-6 6-6" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          <span>{t('settings.plugins.rowConfig.back')}</span>
        </button>
        {/* info 官方 plugins.detail.actions 宿主表面：详情页头部操作控件 */}
        <div className="ref-dsh-rowconfig-actions">
          <PluginSlotOutlet
            slotId="settings.plugins.detailActions"
            context={baseContext}
            owner={resolvedDetailOwner}
          />
        </div>
      </div>
      {/* 官方 detailHead：标题（20px/500，与面包屑间距 32px） */}
      <div className="ref-dsh-rowconfig-head" data-plugin-config>
        <h2 className="ref-dsh-rowconfig-title">{pluginName}</h2>
        {/* info 官方 plugins.detail.badge 宿主表面：标题旁插件徽标 */}
        <PluginSlotOutlet
          slotId="plugins.detail.badge"
          context={baseContext}
          owner={resolvedDetailOwner}
        />
      </div>
      {/* 官方 detailMain：rowId 与标题同名不重复显示（官方 rowTitle === row.rowId ? null : detailName） */}
      <div className="ref-dsh-rowconfig-main">
        {rowId && rowId !== pluginName ? (
          <p className="ref-dsh-rowconfig-id">
            <code>{rowId}</code>
          </p>
        ) : null}
        {description ? <p className="ref-dsh-rowconfig-desc">{description}</p> : null}
      </div>
      <PluginSlotOutlet
        slotId="plugins.bundle.activation"
        context={baseContext}
        owner={resolvedDetailOwner}
      />
      {/* 官方 detailSections：summary（行无描述时）/ page（配置表单），分区间距 32px */}
      <div className="ref-dsh-rowconfig-sections" data-plugin-config>
        {/* info 官方语义：行元数据缺 description 才渲染 summary（行简介回落） */}
        {!description
          ? contributions.map((contribution) => (
              <div key={`${contribution.key}:summary`} className="ref-dsh-rowconfig-slot">
                {renderContribution(contribution, summaryContext)}
              </div>
            ))
          : null}
        <RowConfigFormHost formReady={form != null} t={t} />
        {contributions.map((contribution) => (
          <div key={`${contribution.key}:page`} className="ref-dsh-rowconfig-slot">
            {renderContribution(contribution, pageContext)}
          </div>
        ))}
        {/* info 官方插件任务模型设置区：在 bundle 详情页接入 official bundle 的能力 */}
        <PluginSlotOutlet
          slotId="plugins.bundle.settings"
          context={baseContext}
          owner={resolvedDetailOwner}
        />
        {/* info 任务模型设置（Yuna 原生等价实现；官方槽位有贡献时自行让位） */}
        <DshAuxiliaryTaskModels shell={shell} installDir={installDir} />
        {/* info 官方 plugins.detail.section 宿主表面：详情页正文之后的插件扩展分区 */}
        <PluginSlotOutlet
          slotId="plugins.detail.section"
          context={baseContext}
          owner={resolvedDetailOwner}
        />
      </div>
    </div>
  );
}

/** 测试用：读取某插件在 rowConfig 槽的注册条数 */
export function countRowConfigContributions(pluginId: string): number {
  return pluginSlotRegistry.list('settings.plugins.rowConfig').filter((entry) => entry.pluginId === pluginId).length;
}

/** 导出 ConfigForm 类型（面板容器消费） */
export type { DshConfigForm };
