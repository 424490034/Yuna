/**
 * 本地 LLM 管理页内容组件：读取控制器并组合门控、统一提示与模型库。
 */
import type { ReactElement } from 'react';
import { Button } from 'antd';
import { CloseOutlined } from '@ant-design/icons';
import { ModelLibrary } from '../components/ModelLibrary';
import { ModuleGate } from '../components/ModuleGate';
import {
  FailureBanner,
  FailureText,
  PageRoot,
  WorkspaceRoot,
} from '../components/localLlm.styles';
import { useLocalLlmControllerContext } from '../context/LocalLlmControllerContext';
import type { LocalLlmController } from '../hooks/useLocalLlmController';

// 就绪后的工作区属性
interface ReadyWorkspaceProps {
  // 页面控制器
  controller: LocalLlmController;
}

// 就绪后的工作区：统一失败提示 + 模型库
function ReadyWorkspace({ controller }: ReadyWorkspaceProps): ReactElement | null {
  // 读取当前快照
  const snapshot = controller.snapshot;
  if (!snapshot) {
    return null;
  }
  return (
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
      <ModelLibrary controller={controller} snapshot={snapshot} />
    </WorkspaceRoot>
  );
}

// 本地 LLM 管理页内容组件
export function LocalLlmContent(): ReactElement {
  // 读取根页面提供的控制器
  const controller = useLocalLlmControllerContext();
  return (
    <PageRoot>
      <ModuleGate controller={controller}>
        <ReadyWorkspace controller={controller} />
      </ModuleGate>
    </PageRoot>
  );
}
