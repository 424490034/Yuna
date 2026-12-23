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
import { OpenRouterWorkspace } from '../components/cloud/OpenRouterWorkspace';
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
} from '../theme/plinthShell.styles';
import { useLocalLlmControllerContext } from '../context/LocalLlmControllerContext';
import type { LocalLlmController } from '../hooks/useLocalLlmController';

// 就绪后的工作区属性
interface ReadyWorkspaceProps {
  // 页面控制器
  controller: LocalLlmController;
}

// 就绪后的工作区：左导航骨架 + 统一失败提示 + 当前功能页
function ReadyWorkspace({ controller }: ReadyWorkspaceProps): ReactElement | null {
  // 当前工作区模式
  const [mode, setMode] = useState<RailMode>('library');
  // 读取当前快照
  const snapshot = controller.snapshot;
  if (!snapshot) {
    return null;
  }
  return (
    <AppShell>
      <RailNav mode={mode} onMode={setMode} />
      <MainCol>
        <TopBar>
          <TopStatusPill snapshot={snapshot} />
          <TopActions>
            <Button
              type="text"
              shape="circle"
              icon={<ReloadOutlined />}
              title="刷新状态"
              aria-label="刷新状态"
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
                title="关闭提示"
                aria-label="关闭提示"
                onClick={controller.dismissFailure}
              />
            </FailureBanner>
          ) : null}
          {mode === 'library' ? (
            <ModelLibrary
              controller={controller}
              snapshot={snapshot}
              onGoChat={() => setMode('coding')}
            />
          ) : mode === 'vast' ? (
            <VastWorkspace />
          ) : mode === 'rag' ? (
            <RagWorkspace />
          ) : mode === 'voice' ? (
            <VoiceWorkspace />
          ) : mode === 'openrouter' ? (
            <OpenRouterWorkspace />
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
  return (
    <PageRoot>
      <LocalLlmModalSkin />
      <SlabSkin />
      <ModuleGate controller={controller}>
        <ReadyWorkspace controller={controller} />
      </ModuleGate>
    </PageRoot>
  );
}
