/**
 * 模块门控各状态与统一提示测试。
 */
import { render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import {
  LOCAL_LLM_UNAVAILABLE_MESSAGE,
  type LocalLlmSnapshot,
} from '../../../../../../../shared/localLlm/contracts';
import { ModuleGate } from '../components/ModuleGate';
import {
  createControllerStub,
  READY_SNAPSHOT,
  UNAVAILABLE_SNAPSHOT,
} from './helpers/localLlmTestUtils';

// 未配置模块的快照
const UNCONFIGURED_SNAPSHOT: LocalLlmSnapshot = {
  ...READY_SNAPSHOT,
  managerState: 'unconfigured',
  configured: false,
  module: null,
  capabilities: null,
  models: [],
  instances: [],
  activities: [],
  userMessage: null,
  canSelectModule: true,
  canScanModels: false,
};

// 校验中模块的快照
const VALIDATING_SNAPSHOT: LocalLlmSnapshot = {
  ...READY_SNAPSHOT,
  managerState: 'validating',
};

describe('ModuleGate', () => {
  it('首次订阅尚未拿到快照时展示检查中', () => {
    render(<ModuleGate controller={createControllerStub({ booting: true })} />);
    expect(screen.getByText('正在检查本地模型模块')).toBeInTheDocument();
    expect(screen.queryByText(LOCAL_LLM_UNAVAILABLE_MESSAGE)).not.toBeInTheDocument();
  });

  it('验证中或启动中的快照展示检查中', () => {
    render(
      <ModuleGate
        controller={createControllerStub({ snapshot: VALIDATING_SNAPSHOT })}
      />,
    );
    expect(screen.getByText('正在检查本地模型模块')).toBeInTheDocument();
  });

  it('未配置时展示统一提示与两个模块选择按钮', () => {
    render(
      <ModuleGate
        controller={createControllerStub({ snapshot: UNCONFIGURED_SNAPSHOT })}
      />,
    );
    expect(screen.getByText(LOCAL_LLM_UNAVAILABLE_MESSAGE)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '选择模块文件夹' })).toBeEnabled();
    expect(screen.getByRole('button', { name: '选择模块文件' })).toBeEnabled();
  });

  it('就绪时渲染工作区内容', () => {
    render(
      <ModuleGate controller={createControllerStub({ snapshot: READY_SNAPSHOT })}>
        <div>模型库工作区</div>
      </ModuleGate>,
    );
    expect(screen.getByText('模型库工作区')).toBeInTheDocument();
    expect(screen.queryByText(LOCAL_LLM_UNAVAILABLE_MESSAGE)).not.toBeInTheDocument();
    expect(screen.queryByText('正在检查本地模型模块')).not.toBeInTheDocument();
  });

  it('不可用时只展示统一提示，不泄漏模块标识、平台或版本等技术细节', () => {
    const { container } = render(
      <ModuleGate
        controller={createControllerStub({ snapshot: UNAVAILABLE_SNAPSHOT })}
      />,
    );
    expect(screen.getByText(LOCAL_LLM_UNAVAILABLE_MESSAGE)).toBeInTheDocument();
    const text = container.textContent ?? '';
    expect(text).not.toContain('developer.local-llm');
    expect(text).not.toContain('local-llm-module');
    expect(text).not.toContain('win32');
    expect(text).not.toContain('x64');
    expect(text).not.toContain('1.0.0');
    expect(text).not.toContain('moduleId');
    // 不可用快照允许重新选择模块来源
    expect(screen.getByRole('button', { name: '选择模块文件夹' })).toBeEnabled();
    expect(screen.getByRole('button', { name: '选择模块文件' })).toBeEnabled();
  });

  it('不可用但不允许重新选择时不渲染模块按钮', () => {
    render(
      <ModuleGate
        controller={createControllerStub({
          snapshot: { ...UNAVAILABLE_SNAPSHOT, canSelectModule: false },
        })}
      />,
    );
    expect(screen.getByText(LOCAL_LLM_UNAVAILABLE_MESSAGE)).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: '选择模块文件夹' }),
    ).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '选择模块文件' })).not.toBeInTheDocument();
  });

  it('没有快照且非检查中时按不可用处理且不展示技术详情', () => {
    const { container } = render(<ModuleGate controller={createControllerStub()} />);
    expect(screen.getByText('本地模型暂不可用')).toBeInTheDocument();
    expect(container.textContent).toContain(LOCAL_LLM_UNAVAILABLE_MESSAGE);
    expect(
      screen.queryByRole('button', { name: '选择模块文件夹' }),
    ).not.toBeInTheDocument();
  });
});
