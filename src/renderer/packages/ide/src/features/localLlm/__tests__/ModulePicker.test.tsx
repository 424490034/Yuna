/**
 * 模块选择器的图标按钮语义、loading 与防重测试。
 */
import { fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import { ModulePicker } from '../components/ModulePicker';
import type { LocalLlmAction } from '../hooks/useLocalLlmController';

// 模块选择器属性
interface PickerProps {
  // 进行中的动作
  pending: ReadonlySet<LocalLlmAction>;
  // 是否允许选择
  canSelect: boolean;
  // 选择文件夹回调
  onSelectFolder: () => void;
  // 选择文件回调
  onSelectFile: () => void;
}

// 渲染选择器并返回属性桩
function renderPicker(overrides: Partial<PickerProps> = {}): PickerProps {
  const props: PickerProps = {
    pending: new Set(),
    canSelect: true,
    onSelectFolder: jest.fn(),
    onSelectFile: jest.fn(),
    ...overrides,
  };
  render(
    <ModulePicker
      pending={props.pending}
      canSelect={props.canSelect}
      onSelectFolder={props.onSelectFolder}
      onSelectFile={props.onSelectFile}
    />,
  );
  return props;
}

describe('ModulePicker', () => {
  it('提供带 title 与 aria-label 的文件夹和文件图标按钮', () => {
    const props = renderPicker();
    const folder = screen.getByRole('button', { name: '选择模块文件夹' });
    const file = screen.getByRole('button', { name: '选择模块文件' });

    expect(folder).toHaveAttribute('title', '选择模块文件夹');
    expect(file).toHaveAttribute('title', '选择模块文件');
    expect(folder).toBeEnabled();
    expect(file).toBeEnabled();

    fireEvent.click(folder);
    fireEvent.click(file);
    expect(props.onSelectFolder).toHaveBeenCalledTimes(1);
    expect(props.onSelectFile).toHaveBeenCalledTimes(1);
  });

  it('任一路径进行中时显示 loading 并禁用两个按钮，点击不触发回调', () => {
    const props = renderPicker({ pending: new Set<LocalLlmAction>(['selectFolder']) });
    const folder = screen.getByRole('button', { name: '选择模块文件夹' });
    const file = screen.getByRole('button', { name: '选择模块文件' });

    expect(folder).toHaveClass('ant-btn-loading');
    expect(folder).toBeDisabled();
    expect(file).toBeDisabled();
    fireEvent.click(folder);
    fireEvent.click(file);
    expect(props.onSelectFolder).not.toHaveBeenCalled();
    expect(props.onSelectFile).not.toHaveBeenCalled();
  });

  it('文件选择进行中时文件按钮显示 loading 且两个按钮禁用', () => {
    renderPicker({ pending: new Set<LocalLlmAction>(['selectFile']) });
    const folder = screen.getByRole('button', { name: '选择模块文件夹' });
    const file = screen.getByRole('button', { name: '选择模块文件' });

    expect(file).toHaveClass('ant-btn-loading');
    expect(folder).toBeDisabled();
    expect(file).toBeDisabled();
  });

  it('不允许选择模块时两个按钮均禁用', () => {
    const props = renderPicker({ canSelect: false });
    const folder = screen.getByRole('button', { name: '选择模块文件夹' });
    const file = screen.getByRole('button', { name: '选择模块文件' });

    expect(folder).toBeDisabled();
    expect(file).toBeDisabled();
    fireEvent.click(folder);
    fireEvent.click(file);
    expect(props.onSelectFolder).not.toHaveBeenCalled();
    expect(props.onSelectFile).not.toHaveBeenCalled();
  });
});
