/**
 * 本地 LLM 管理页内容组件：读取控制器并组合门控、统一提示与模型库。
 */
import type { ReactElement } from 'react';
import { useState } from 'react';
import { Button, Segmented } from 'antd';
import { CloseOutlined } from '@ant-design/icons';
import styled from 'styled-components';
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
import { localLlmTheme as theme } from '../theme/localLlmTheme';
import {
  FailureBanner,
  FailureText,
  LocalLlmModalSkin,
  PageRoot,
  WorkspaceRoot,
} from '../components/localLlm.styles';
import { useLocalLlmControllerContext } from '../context/LocalLlmControllerContext';
import type { LocalLlmController } from '../hooks/useLocalLlmController';

// 工作区模式
type WorkspaceMode =
  | 'library'
  | 'adventure'
  | 'writing'
  | 'coding'
  | 're'
  | 'dataset'
  | 'wbench'
  | 'developer'
  | 'openrouter'
  | 'voice'
  | 'rag'
  | 'vast';

// 模式切换栏
const ModeBar = styled.div`
  display: flex;
  align-items: center;
  padding: 8px 24px;
  border-bottom: 1px solid ${theme.borderSoft};
  background: ${theme.background};
`;

// 就绪后的工作区属性
interface ReadyWorkspaceProps {
  // 页面控制器
  controller: LocalLlmController;
}

// 就绪后的工作区：统一失败提示 + 模型库
function ReadyWorkspace({ controller }: ReadyWorkspaceProps): ReactElement | null {
  // 当前工作区模式
  const [mode, setMode] = useState<WorkspaceMode>('library');
  // 读取当前快照
  const snapshot = controller.snapshot;
  if (!snapshot) {
    return null;
  }
  return (
    <WorkspaceRoot>
      <ModeBar>
        <Segmented
          value={mode}
          options={[
            { label: '模型库', value: 'library' },
            { label: 'Adventure', value: 'adventure' },
            { label: 'Writing', value: 'writing' },
            { label: 'Coding', value: 'coding' },
            { label: 'Reverse engineering', value: 're' },
            { label: 'Dataset', value: 'dataset' },
            { label: '写作基准', value: 'wbench' },
            { label: '开发者', value: 'developer' },
            { label: 'OpenRouter', value: 'openrouter' },
            { label: '语音', value: 'voice' },
            { label: '文档', value: 'rag' },
            { label: 'GPU 租用', value: 'vast' },
          ]}
          onChange={(value) => setMode(value as WorkspaceMode)}
        />
      </ModeBar>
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
        <ModelLibrary controller={controller} snapshot={snapshot} />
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
  );
}

// 本地 LLM 管理页内容组件
export function LocalLlmContent(): ReactElement {
  // 读取根页面提供的控制器
  const controller = useLocalLlmControllerContext();
  return (
    <PageRoot>
      <LocalLlmModalSkin />
      <ModuleGate controller={controller}>
        <ReadyWorkspace controller={controller} />
      </ModuleGate>
    </PageRoot>
  );
}
