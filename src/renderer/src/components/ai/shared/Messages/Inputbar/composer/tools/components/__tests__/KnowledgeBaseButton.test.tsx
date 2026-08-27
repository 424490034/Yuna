// src/renderer/src/components/ai/shared/Messages/Inputbar/composer/tools/components/__tests__/KnowledgeBaseButton.test.tsx
// info KnowledgeBaseToolRuntime 契约测试（启动器注册 + 弹窗选择回写 + 禁用拦截）

import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';

import { KnowledgeBaseToolRuntime } from '../KnowledgeBaseButton';
import type { ToolLauncherApi } from '../../../toolRuntime/types';
import type { KnowledgeBase } from '../../../toolRuntime/ComposerToolRuntimeProvider';

// info 工具运行时可覆盖项（launcher/onSelect 之外）
interface RuntimeOverrides {
  // info 当前选中的知识库列表
  selectedBases?: KnowledgeBase[];
  // info 可选的知识库列表
  selectableKnowledgeBases?: KnowledgeBase[];
  // info 是否禁用
  disabled?: boolean;
  // info 禁用原因
  disabledReason?: string;
}

// info jsdom 缺失的 ResizeObserver 桩（统一 Modal 高度自适应依赖它）
class ResizeObserverStub {
  // info 观察目标（空实现）
  observe(): void {}

  // info 取消观察（空实现）
  unobserve(): void {}

  // info 断开连接（空实现）
  disconnect(): void {}
}

beforeAll(() => {
  window.ResizeObserver =
    ResizeObserverStub as unknown as typeof window.ResizeObserver;
});

// info 造测试知识库数据
function makeBase(id: string, name: string): KnowledgeBase {
  return { id, name } as KnowledgeBase;
}

// info 可捕获注册内容的 launcher mock
function makeLauncher() {
  const registered: Array<Record<string, unknown>> = [];
  const launcher = {
    registerLaunchers: jest.fn((items: Array<Record<string, unknown>>) => {
      registered.push(...items);
      return () => {};
    }),
  } as unknown as ToolLauncherApi;

  return { launcher, registered };
}

// info 渲染辅助：组装运行时 props 并挂载
function renderRuntime(overrides: RuntimeOverrides = {}) {
  const onSelect = jest.fn();
  const { launcher, registered } = makeLauncher();

  const utils = render(
    <KnowledgeBaseToolRuntime
      launcher={launcher}
      selectedBases={[]}
      selectableKnowledgeBases={[
        makeBase('kb-1', '产品文档'),
        makeBase('kb-2', '工程规范'),
      ]}
      onSelect={onSelect}
      {...overrides}
    />,
  );

  return { ...utils, onSelect, registered };
}

// info 取第一个注册项的 action 并触发
function triggerAction(registered: Array<Record<string, unknown>>) {
  const action = registered[0].action as () => void;
  act(() => {
    action();
  });
}

describe('KnowledgeBaseToolRuntime 知识库选择弹窗', () => {
  it('默认不可见，通过启动器 action 打开弹窗并渲染列表', () => {
    const { registered } = renderRuntime();

    // info headless 运行时默认不渲染弹窗
    expect(screen.queryByText('选择知识库')).toBeNull();

    // info 仅向启动器注册一个工具入口
    expect(registered).toHaveLength(1);
    expect(registered[0].label).toBe('知识库');

    triggerAction(registered);

    expect(screen.getByText('选择知识库')).toBeInTheDocument();
    expect(screen.getByText('产品文档')).toBeInTheDocument();
    expect(screen.getByText('工程规范')).toBeInTheDocument();
  });

  it('点击条目可切换勾选，确定时按临时选中集合回写 onSelect', async () => {
    const { registered, onSelect } = renderRuntime({
      selectedBases: [makeBase('kb-1', '产品文档')],
    });

    triggerAction(registered);

    // info kb-1 已选，点击 kb-2 追加后应同时包含两者
    fireEvent.click(screen.getByText('工程规范'));

    // info 点击底部「确定」按钮（antd 会插入空格渲染为「确 定」）
    fireEvent.click(screen.getByRole('button', { name: /确\s*定/ }));

    await waitFor(() => {
      expect(onSelect).toHaveBeenCalledTimes(1);
    });
    const submitted = onSelect.mock.calls[0][0] as KnowledgeBase[];
    expect(submitted.map((base) => base.id).sort()).toEqual(['kb-1', 'kb-2']);
  });

  it('再次点击已选项取消勾选，确定时不回写被取消项', async () => {
    const { registered, onSelect } = renderRuntime({
      selectedBases: [makeBase('kb-1', '产品文档'), makeBase('kb-2', '工程规范')],
    });

    triggerAction(registered);
    fireEvent.click(screen.getByText('工程规范'));
    fireEvent.click(screen.getByRole('button', { name: /确\s*定/ }));

    await waitFor(() => {
      expect(onSelect).toHaveBeenCalledWith([makeBase('kb-1', '产品文档')]);
    });
  });

  it('无可选知识库时禁用启动器，action 不打开弹窗', () => {
    const { registered } = renderRuntime({ selectableKnowledgeBases: [] });

    // info 无可选知识库时启动器禁用并携带原因
    expect(registered[0].disabled).toBe(true);
    expect(registered[0].disabledReason).toBe(
      '暂无可用知识库，请先创建知识库',
    );

    triggerAction(registered);

    expect(screen.queryByText('选择知识库')).toBeNull();
  });

  it('点击取消关闭弹窗且不回写 onSelect', async () => {
    const { registered, onSelect } = renderRuntime({
      selectedBases: [makeBase('kb-1', '产品文档')],
    });

    triggerAction(registered);

    // info 点击已选项制造临时勾选变更（若直接确认会触发 onSelect）
    fireEvent.click(screen.getByText('工程规范'));

    // info 点击底部「取消」按钮（antd 会插入空格渲染为「取 消」）
    fireEvent.click(screen.getByRole('button', { name: /取\s*消/ }));

    // info antd 关闭后默认保留 DOM 子树，需断言容器转为隐藏态
    await waitFor(() => {
      expect(
        document.querySelector('.ant-modal-wrap')?.getAttribute('style') ?? '',
      ).toContain('display: none');
    });

    // info 取消路径不应回写外部状态
    expect(onSelect).not.toHaveBeenCalled();

    // info 再次打开弹窗时临时勾选被重置为外部选中集合（仅 kb-1）
    triggerAction(registered);
    const checkboxes = screen.getAllByRole('checkbox');
    expect(checkboxes).toHaveLength(2);
    expect(checkboxes[0]).toBeChecked();
    expect(checkboxes[1]).not.toBeChecked();
  });
});
