/**
 * 本地 LLM 管理页内容组件：左导航 + 顶栏状态胶囊 + 各功能工作区。
 */
import type { ReactElement } from 'react';
import { useState } from 'react';
import { Button } from 'antd';
import { CloseOutlined, ReloadOutlined } from '@ant-design/icons';
import { ModelLibrary } from '../components/ModelLibrary';
import { AdventureWorkspace } from '../components/adventure/AdventureWorkspace';
import { WritingWorkspace } from '../components/writing/WritingWorkspace';
import { CodingWorkspace } from '../components/coding/CodingWorkspace';
import { ReWorkspace } from '../components/re/ReWorkspace';
import { DatasetWorkspace } from '../components/dataset/DatasetWorkspace';
import { WbenchWorkspace } from '../components/wbench/WbenchWorkspace';
import { DeveloperWorkspace } from '../components/developer/DeveloperWorkspace';
import { CloudModelsWorkspace } from '../components/cloud/CloudModelsWorkspace';
import { VoiceWorkspace } from '../components/voice/VoiceWorkspace';
import { RagWorkspace } from '../components/rag/RagWorkspace';
import { VastWorkspace } from '../components/vast/VastWorkspace';
import { ModuleGate } from '../components/ModuleGate';
import { RailNav } from '../components/plinth/RailNav';
import type { RailMode } from '../components/plinth/RailNav';
import { TopStatusPill } from '../components/plinth/TopStatusPill';
import {
  FailureBanner,
  FailureText,
  LocalLlmModalSkin,
  PageRoot,
  WorkspaceRoot,
} from '../components/localLlm.styles';
import {
  AppShell,
  MainCol,
  TopBar,
  TopActions,
  SlabSkin,
  TabPill,
} from '../theme/plinthShell.styles';
import { StudioWorkspace } from '../components/studio/StudioWorkspace';
import type { StudioTarget } from '../components/studio/StudioWorkspace';
import { FindModelsView } from '../components/studio/FindModelsView';
import { SettingsWorkspace } from '../components/studio/SettingsWorkspace';
import { MonitorWorkspace } from '../components/studio/MonitorWorkspace';
import { VisionWorkspace } from '../components/vision/VisionWorkspace';
import { DownloadBadge } from '../components/download/DownloadBadge';
import styled from 'styled-components';
import { localLlmTheme as theme } from '../theme/localLlmTheme';
import { useLocalLlmControllerContext } from '../context/LocalLlmControllerContext';
import { useIdeThemeSync } from '../hooks/useIdeThemeSync';
import { useLocalLlmWindowDrag } from '../hooks/useLocalLlmWindowDrag';
import type { LocalLlmController } from '../hooks/useLocalLlmController';
import { LocalLlmGateChrome } from '../components/plinth/LocalLlmGateChrome';
import { resolveLocalLlmGateStatus } from '../utils/gate';
import { useLocalLlmT } from '../i18n/useLocalLlmT';

// 模型页列容器（含顶部页签）
const LibraryHubWrap = styled.div`
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  background: ${theme.background};
`;

// 模型页「我的模型 / 找模型」胶囊页签行
const HubTabs = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 12px 24px 0;
`;

// 就绪后的工作区属性
interface ReadyWorkspaceProps {
  // 页面控制器
  controller: LocalLlmController;
}

// 就绪后的工作区：左导航骨架 + 统一失败提示 + 当前功能页
function ReadyWorkspace({ controller }: ReadyWorkspaceProps): ReactElement | null {
  // 界面文案翻译函数
  const t = useLocalLlmT();
  // 当前工作区模式
  const [mode, setMode] = useState<RailMode>('studio');
  // 模型页内的页签：我的模型 / 找模型
  const [hubTab, setHubTab] = useState<'mine' | 'find'>('mine');
  // 读取当前快照
  const snapshot = controller.snapshot;
  if (!snapshot) {
    return null;
  }
  // 工作台快捷跳转
  const handleStudioNavigate = (target: StudioTarget): void => {
    if (target === 'find') {
      setHubTab('find');
      setMode('library');
      return;
    }
    if (target === 'library') {
      setHubTab('mine');
      setMode('library');
      return;
    }
    setMode(target);
  };
  return (
    <AppShell>
      <RailNav mode={mode} onMode={setMode} />
      <MainCol>
        <TopBar data-local-llm-drag-region>
          <TopStatusPill snapshot={snapshot} />
          <TopActions>
            <DownloadBadge />
            <Button
              type="text"
              shape="circle"
              icon={<ReloadOutlined />}
              title={t('llm.刷新状态')}
              aria-label={t('llm.刷新状态')}
              onClick={() => void controller.refresh()}
            />
          </TopActions>
        </TopBar>
        <WorkspaceRoot>
          {controller.failureMessage ? (
            <FailureBanner role="alert">
              <FailureText>{controller.failureMessage}</FailureText>
              <Button
                type="text"
                shape="circle"
                size="small"
                icon={<CloseOutlined />}
                title={t('llm.关闭提示')}
                aria-label={t('llm.关闭提示')}
                onClick={controller.dismissFailure}
              />
            </FailureBanner>
          ) : null}
          {mode === 'studio' ? (
            <StudioWorkspace
              controller={controller}
              snapshot={snapshot}
              onNavigate={handleStudioNavigate}
            />
          ) : mode === 'library' ? (
            <LibraryHubWrap>
              <HubTabs>
                <TabPill type="button" $active={hubTab === 'mine'} onClick={() => setHubTab('mine')}>
                  {t('llm.我的模型')}
                </TabPill>
                <TabPill type="button" $active={hubTab === 'find'} onClick={() => setHubTab('find')}>
                  {t('llm.找模型')}
                </TabPill>
              </HubTabs>
              {hubTab === 'mine' ? (
                <ModelLibrary
                  controller={controller}
                  snapshot={snapshot}
                  onGoChat={() => setMode('coding')}
                />
              ) : (
                <FindModelsView />
              )}
            </LibraryHubWrap>
          ) : mode === 'monitor' ? (
            <MonitorWorkspace />
          ) : mode === 'vision' ? (
            <VisionWorkspace controller={controller} snapshot={snapshot} />
          ) : mode === 'settings' ? (
            <SettingsWorkspace
              snapshot={snapshot}
              onRefresh={() => void controller.refresh()}
              onScan={() => void controller.scanModels()}
              scanning={controller.pending.has('scanModels')}
              onGoDeveloper={() => setMode('developer')}
            />
          ) : mode === 'vast' ? (
            <VastWorkspace />
          ) : mode === 'rag' ? (
            <RagWorkspace />
          ) : mode === 'voice' ? (
            <VoiceWorkspace />
          ) : mode === 'openrouter' ? (
            <CloudModelsWorkspace />
          ) : mode === 'developer' ? (
            <DeveloperWorkspace />
          ) : mode === 'wbench' ? (
            <WbenchWorkspace />
          ) : mode === 'dataset' ? (
            <DatasetWorkspace />
          ) : mode === 'coding' ? (
            <CodingWorkspace />
          ) : mode === 're' ? (
            <ReWorkspace />
          ) : mode === 'writing' ? (
            <WritingWorkspace />
          ) : (
            <AdventureWorkspace />
          )}
        </WorkspaceRoot>
      </MainCol>
    </AppShell>
  );
}

// 本地 LLM 管理页内容组件
export function LocalLlmContent(): ReactElement {
  // 读取根页面提供的控制器
  const controller = useLocalLlmControllerContext();
  // 本地模型窗口主题始终跟随 IDE 外观设置
  useIdeThemeSync();
  // 顶栏拖动（原生 app-region + pointer 兜底）
  useLocalLlmWindowDrag();
  // 门控状态没有工作区外壳，补窗口拖动条与窗口操作菜单
  const gateReady = resolveLocalLlmGateStatus(controller.snapshot, controller.booting) === 'ready';
  return (
    <PageRoot>
      <LocalLlmModalSkin />
      <SlabSkin />
      {gateReady ? null : <LocalLlmGateChrome />}
      <ModuleGate controller={controller}>
        <ReadyWorkspace controller={controller} />
      </ModuleGate>
    </PageRoot>
  );
}
