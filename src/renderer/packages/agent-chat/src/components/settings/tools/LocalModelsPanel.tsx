// info 本地模型管理面板
// info 通用模型 / 转换内核 / GPT-SoVITS 三 tab 聚合

import { Suspense, lazy, useCallback, useMemo, useState } from 'react';
import { useI18n } from '../../../i18n';
import { SettingsTabBody, SettingsTabGroup, type SettingsTabDefinition } from '../settingsTabGroup';
import { SettingsTabPanel } from '../settingsTabBar.styles';
import { SettingsPanelSkeleton } from '../SettingsPanelSkeleton';
import { LocalModelsGeneralTab } from './LocalModelsGeneralTab';
import { LocalModelPackCard } from './LocalModelPackCard';
import { useGptSovitsInstalled } from './gptsovits/useGptSovitsInstalled';
import { useLocalModels } from './useLocalModels';
import { useLocalModelPack } from './useLocalModelPack';

const FileeSettingsPanel = lazy(() =>
  import('./filee/FileeSettingsPanel').then((m) => ({ default: m.FileeSettingsPanel })),
);
const GptSovitsConfigSection = lazy(() =>
  import('./gptsovits/GptSovitsConfigSection').then((m) => ({ default: m.GptSovitsConfigSection })),
);

/** 本地模型面板 tab id */
export type LocalModelsTabId = 'general' | 'conversion' | 'gptsovits';

/** 本地模型管理面板属性 */
export interface LocalModelsPanelProps {
  /** 渲染进程 shell（用于同步 TTS 引擎设置；null 时仅本地状态） */
  shell?: NonNullable<Window['yunaShell']> | null;
}

/** 本地模型管理面板 */
export function LocalModelsPanel({ shell = null }: LocalModelsPanelProps) {
  const { t } = useI18n();
  const controller = useLocalModels(t, shell);
  const { installed: gptSovitsInstalled, refresh: refreshGptSovitsInstalled } =
    useGptSovitsInstalled();
  /** 整合包变化后刷新模型与 GPT-SoVITS 状态 */
  const refreshAll = controller.refreshAll;
  const handlePackChanged = useCallback(async (): Promise<void> => {
    await refreshAll().catch(() => undefined);
    await refreshGptSovitsInstalled().catch(() => undefined);
  }, [refreshAll, refreshGptSovitsInstalled]);
  const pack = useLocalModelPack({ t, onChanged: handlePackChanged });
  const [tab, setTab] = useState<LocalModelsTabId>('general');
  // info 已访问过的 tab：首次访问才挂载，之后保持挂载以保留面板状态
  const [visited, setVisited] = useState<ReadonlySet<LocalModelsTabId>>(
    () => new Set<LocalModelsTabId>(['general']),
  );

  /** 切换 tab（首次访问登记以便按需挂载） */
  const handleTabChange = useCallback(
    (next: LocalModelsTabId) => {
      setTab(next);
      setVisited((prev) => {
        if (prev.has(next)) {
          return prev;
        }
        const nextVisited = new Set(prev);
        nextVisited.add(next);
        return nextVisited;
      });
      // info 安装 GPT-SoVITS 后回到通用模型时同步刷新可选状态
      if (next === 'general') {
        void refreshGptSovitsInstalled();
      }
    },
    [refreshGptSovitsInstalled],
  );

  /** Tab 文案定义 */
  const tabs = useMemo<SettingsTabDefinition<LocalModelsTabId>[]>(
    () => [
      { id: 'general', label: t('settings.tab.localModelsGeneral') },
      { id: 'conversion', label: t('settings.tab.fileeEngine') },
      { id: 'gptsovits', label: t('settings.tab.localModelsGptSovits') },
    ],
    [t],
  );

  return (
    <SettingsTabPanel>
      <LocalModelPackCard controller={pack} t={t} />
      <SettingsTabGroup tabs={tabs} active={tab} onChange={handleTabChange} ariaLabel={t('settings.tabsAria')} />
      <SettingsTabBody hidden={tab !== 'general'}>
        <LocalModelsGeneralTab
          controller={controller}
          packStatus={pack.status}
          gptSovitsInstalled={gptSovitsInstalled === true}
        />
      </SettingsTabBody>
      <SettingsTabBody hidden={tab !== 'conversion'}>
        <Suspense fallback={<SettingsPanelSkeleton />}>
          {visited.has('conversion') ? (
            <FileeSettingsPanel active={tab === 'conversion'} />
          ) : null}
        </Suspense>
      </SettingsTabBody>
      <SettingsTabBody hidden={tab !== 'gptsovits'}>
        <Suspense fallback={<SettingsPanelSkeleton />}>
          {visited.has('gptsovits') ? (
            <div className="ref-settings-panel">
              <GptSovitsConfigSection />
            </div>
          ) : null}
        </Suspense>
      </SettingsTabBody>
    </SettingsTabPanel>
  );
}

export default LocalModelsPanel;
