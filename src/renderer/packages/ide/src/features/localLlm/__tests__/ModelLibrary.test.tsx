/**
 * 模型库与详情面板的交互冒烟测试。
 */
import { fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import type { LocalLlmSnapshot } from '../../../../../../../shared/localLlm/contracts';
import { ModelLibrary } from '../components/ModelLibrary';
import {
  createControllerStub,
  READY_SNAPSHOT,
} from './helpers/localLlmTestUtils';

// 渲染模型库
function renderLibrary(
  snapshot: LocalLlmSnapshot = READY_SNAPSHOT,
  controller = createControllerStub({ snapshot }),
) {
  return {
    controller,
    ...render(<ModelLibrary controller={controller} snapshot={snapshot} />),
  };
}

describe('ModelLibrary', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('渲染摘要、工具栏与模型表格，并可选中模型查看详情', () => {
    renderLibrary();

    expect(screen.getByRole('heading', { name: '本地模型' })).toBeInTheDocument();
    // 摘要为统计块形态：数字与标签分列
    expect(screen.getByText('模型')).toBeInTheDocument();
    expect(screen.getByText('实例')).toBeInTheDocument();
    expect(screen.getByText('已加载')).toBeInTheDocument();
    expect(screen.getByLabelText('搜索模型')).toBeInTheDocument();
    // 模型列表为行卡片形态：断言列表容器与行存在
    expect(screen.getByRole('button', { name: '查看 Qwen2.5 7B Instruct 的详情' })).toBeInTheDocument();
    // 名称同时出现在行卡与运行石板中
    expect(screen.getAllByText('Qwen2.5 7B Instruct').length).toBeGreaterThan(0);
    // 未选中模型时详情栏只给出选择提示
    expect(screen.getByText('选择一个模型')).toBeInTheDocument();

    fireEvent.click(screen.getByLabelText('查看 Qwen2.5 7B Instruct 的详情'));
    expect(screen.getByRole('heading', { name: '模型信息' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: '加载参数' })).toBeInTheDocument();
    expect(screen.getByText('卸载实例')).toBeInTheDocument();
    expect(screen.getByText('加载模型')).toBeInTheDocument();
    // 已就绪实例可卸载
    expect(screen.getByRole('button', { name: '卸载模型实例' })).toBeEnabled();
  });

  it('实例存在活跃请求时按 canUnload 禁用卸载按钮', () => {
    const lockedSnapshot: LocalLlmSnapshot = {
      ...READY_SNAPSHOT,
      instances: READY_SNAPSHOT.instances.map((instance) => ({
        ...instance,
        activeRequests: 1,
        canUnload: false,
      })),
    };
    renderLibrary(lockedSnapshot);

    fireEvent.click(screen.getByLabelText('查看 Qwen2.5 7B Instruct 的详情'));
    const unload = screen.getByRole('button', {
      name: '实例存在活跃请求，暂不可卸载',
    });
    expect(unload).toBeDisabled();
    expect(screen.getAllByText('实例存在活跃请求，暂不可卸载。').length).toBeGreaterThan(0);
  });

  it('搜索无结果时展示空状态并可恢复', () => {
    renderLibrary();
    const search = screen.getByLabelText('搜索模型');

    fireEvent.change(search, { target: { value: '不存在的模型' } });
    expect(screen.getByText('没有可展示的模型')).toBeInTheDocument();
    expect(screen.queryByLabelText('查看 Qwen2.5 7B Instruct 的详情')).toBeNull();

    fireEvent.change(search, { target: { value: 'qwen' } });
    expect(screen.getAllByText('Qwen2.5 7B Instruct').length).toBeGreaterThan(0);
  });

  it('可编辑模型自定义标签并同步到表格与详情', () => {
    renderLibrary();
    fireEvent.click(screen.getByLabelText('查看 Qwen2.5 7B Instruct 的详情'));
    fireEvent.change(screen.getByLabelText('模型标签'), {
      target: { value: '我的 Qwen' },
    });
    expect(screen.getAllByText('我的 Qwen').length).toBeGreaterThan(0);
    expect(screen.queryByLabelText('查看 Qwen2.5 7B Instruct 的详情')).toBeNull();
  });
});
