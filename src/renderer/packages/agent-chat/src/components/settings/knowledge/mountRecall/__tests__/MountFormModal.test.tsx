// info 挂载编辑弹窗开关字段的注册、回填、切换与提交回归测试
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { MountFormModal } from '../MountFormModal';
import type { KnowledgeMountRecord } from '../../../../../apis/knowledgeMount';

// info 弹窗壳桩：只渲染标题、表单、正文与保存/取消按钮，聚焦表单字段行为
jest.mock('../../../../common/editorThemeModal.styles', () => {
  const react = jest.requireActual<typeof import('react')>('react');
  type ModalProps = {
    open: boolean;
    title: string;
    onOk: () => void;
    onCancel: () => void;
    children?: ReactNode;
  };
  return {
    EditorThemeModal: ({ open, title, onOk, onCancel, children }: ModalProps) =>
      open
        ? react.createElement(
            'div',
            null,
            react.createElement('h3', null, title),
            children,
            react.createElement('button', { type: 'button', onClick: onOk }, '保存'),
            react.createElement('button', { type: 'button', onClick: onCancel }, '取消'),
          )
        : null,
  };
});

// info 测试用知识库
const BASES = [{ id: 7, name: '工作事项知识库' }];

// info 构造编辑对象
function makeRecord(overrides: Partial<KnowledgeMountRecord> = {}): KnowledgeMountRecord {
  return {
    id: 'mount-1',
    targetKind: 'project',
    targetId: 'D:\\code\\ncw-workspace',
    knowledgeBaseId: 7,
    enabled: false,
    recallEnabled: false,
    writeMode: 'audit',
    extractionInstructions: '',
    createdAt: 1,
    updatedAt: 2,
    ...overrides,
  };
}

// info 公共弹窗入参
const BASE_PROPS = {
  open: true,
  bases: BASES,
  workspaceRoot: 'D:\\code\\ncw-workspace',
  saving: false,
  onCancel: jest.fn(),
};

describe('MountFormModal 开关字段', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('新增挂载时两个开关默认开启，且点击可以切换', async () => {
    render(<MountFormModal {...BASE_PROPS} onSubmit={jest.fn(async () => undefined)} />);

    const switches = await screen.findAllByRole('switch');
    expect(switches).toHaveLength(2);
    expect(switches[0]).toHaveAttribute('aria-checked', 'true');
    expect(switches[1]).toHaveAttribute('aria-checked', 'true');

    fireEvent.click(switches[0]);
    expect(switches[0]).toHaveAttribute('aria-checked', 'false');
    fireEvent.click(switches[0]);
    expect(switches[0]).toHaveAttribute('aria-checked', 'true');
  });

  it('编辑已关闭挂载时按原值回填，不改开关直接保存仍提交关闭状态', async () => {
    const onSubmit = jest.fn(async () => undefined);
    render(<MountFormModal {...BASE_PROPS} record={makeRecord()} onSubmit={onSubmit} />);

    const switches = await screen.findAllByRole('switch');
    expect(switches[0]).toHaveAttribute('aria-checked', 'false');
    expect(switches[1]).toHaveAttribute('aria-checked', 'false');

    fireEvent.click(screen.getByRole('button', { name: '保存' }));
    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
    expect(onSubmit).toHaveBeenCalledWith(
      expect.objectContaining({
        id: 'mount-1',
        enabled: false,
        recallEnabled: false,
      }),
    );
  });

  it('编辑时切换两个开关后提交用户选择的新状态', async () => {
    const onSubmit = jest.fn(async () => undefined);
    render(<MountFormModal {...BASE_PROPS} record={makeRecord()} onSubmit={onSubmit} />);

    const switches = await screen.findAllByRole('switch');
    fireEvent.click(switches[0]);
    fireEvent.click(switches[1]);
    expect(switches[0]).toHaveAttribute('aria-checked', 'true');
    expect(switches[1]).toHaveAttribute('aria-checked', 'true');

    fireEvent.click(screen.getByRole('button', { name: '保存' }));
    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
    expect(onSubmit).toHaveBeenCalledWith(
      expect.objectContaining({
        id: 'mount-1',
        enabled: true,
        recallEnabled: true,
      }),
    );
  });
});
