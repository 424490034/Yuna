/**
 * 模块门控：统一处理检查中、未配置、不可用与就绪四种状态。
 *
 * 不可用状态只渲染统一提示，不展示路径、错误码、堆栈、日志或模块技术详情。
 */
import type { ReactElement, ReactNode } from 'react';
import { Spin } from 'antd';
import { FolderOpenOutlined, WarningOutlined } from '@ant-design/icons';
import {
  LOCAL_LLM_UNAVAILABLE_MESSAGE,
  type LocalLlmSnapshot,
} from '../../../../../../../shared/localLlm/contracts';
import type { LocalLlmController } from '../hooks/useLocalLlmController';
import { resolveLocalLlmGateStatus } from '../utils/gate';
import { useLocalLlmT } from '../i18n/useLocalLlmT';
import { ModulePicker } from './ModulePicker';
import { DistributionInstallList } from './DistributionInstallList';
import {
  BodyText,
  CenterFill,
  GateCard,
  GateIcon,
  GateTitle,
  MutedText,
} from './localLlm.styles';

// 模块门控属性
interface ModuleGateProps {
  // 页面控制器
  controller: LocalLlmController;
  // 就绪后渲染的工作区
  children?: ReactNode;
}

// 从快照中取出允许展示的统一文案
function resolveGateMessage(snapshot: LocalLlmSnapshot | null): string {
  return snapshot?.userMessage ?? LOCAL_LLM_UNAVAILABLE_MESSAGE;
}

// 检查中状态
function CheckingView(): ReactElement {
  const t = useLocalLlmT();
  return (
    <CenterFill>
      <GateCard role="status" aria-live="polite">
        <Spin size="large" />
        <GateTitle>{t('llm.正在检查本地模型模块')}</GateTitle>
        <MutedText>{t('llm.请稍候…')}</MutedText>
      </GateCard>
    </CenterFill>
  );
}

// 未配置或不可用状态，仅展示统一文案
function BlockedView(props: {
  // 标题
  title: string;
  // 统一提示
  message: string;
  // 图标
  icon: ReactNode;
  // 是否展示模块来源选择器
  showPicker: boolean;
  // 页面控制器
  controller: LocalLlmController;
}): ReactElement {
  const t = useLocalLlmT();
  // 选择器是否可用
  const canSelect = props.controller.snapshot?.canSelectModule ?? true;
  return (
    <CenterFill>
      <GateCard role="alert">
        <GateIcon aria-hidden="true">{props.icon}</GateIcon>
        <GateTitle>{props.title}</GateTitle>
        <BodyText>{props.message}</BodyText>
        {props.showPicker ? (
          <>
            <MutedText>
              {canSelect
                ? t('llm.请选择模块来源：')
                : t('llm.当前暂不可选择模块来源。')}
            </MutedText>
            <ModulePicker
              pending={props.controller.pending}
              canSelect={canSelect}
              onSelectFolder={props.controller.selectFolder}
              onSelectFile={props.controller.selectFile}
            />
          </>
        ) : null}
        <DistributionInstallList
          modules={props.controller.installableModules}
          pending={props.controller.pending}
          onInstall={props.controller.installModule}
        />
      </GateCard>
    </CenterFill>
  );
}

// 模块门控组件
export function ModuleGate({ controller, children }: ModuleGateProps): ReactElement {
  const t = useLocalLlmT();
  // 当前门控状态
  const status = resolveLocalLlmGateStatus(controller.snapshot, controller.booting);

  // 就绪时直接渲染工作区
  if (status === 'ready') {
    return <>{children}</>;
  }

  return (
    <>
      {status === 'checking' ? <CheckingView /> : null}
      {status === 'unconfigured' ? (
        <BlockedView
          title={t('llm.尚未配置本地模型模块')}
          message={t(`llm.${resolveGateMessage(controller.snapshot)}`)}
          icon={<FolderOpenOutlined />}
          showPicker
          controller={controller}
        />
      ) : null}
      {status === 'unavailable' ? (
        <BlockedView
          title={t('llm.本地模型暂不可用')}
          message={t(`llm.${resolveGateMessage(controller.snapshot)}`)}
          icon={<WarningOutlined />}
          showPicker={controller.snapshot?.canSelectModule === true}
          controller={controller}
        />
      ) : null}
    </>
  );
}
