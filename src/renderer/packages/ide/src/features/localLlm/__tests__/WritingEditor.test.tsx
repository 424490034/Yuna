/**
 * Writing 编辑器渲染冒烟测试：三栏布局、工具栏与右侧面板分页。
 */
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import { WritingWorkspace } from '../components/writing/WritingWorkspace';
import type { WritingProjectState } from '../../../../../../../shared/localLlm/writing';

// 测试项目状态
const projectState: WritingProjectState = {
  project: { format: 1, id: 'p1', title: '灯塔', createdAt: 1, updatedAt: 1, modelId: null },
  outline: {
    format: 1,
    chapters: [
      {
        id: 'c1',
        title: '第一章',
        act: '',
        summary: '',
        scenes: [
          { id: 's1', title: '到达', beats: '主角来到灯塔', summary: '', status: 'draft', targetWords: 800 },
        ],
      },
    ],
  },
  texts: { s1: '夜色里，灯塔亮了。' },
  bible: [
    { id: 'wren', name: 'Wren', kind: 'character', aliases: [], triggers: [], priority: 50, always: true, body: '守塔人', problems: [] },
  ],
  state: [],
  guided: {
    step: 'settings',
    settings: { genre: '', premise: '', tone: '', pov: '', style: '' },
    planningChapterId: null,
    writingSceneId: null,
    updatedAt: 0,
  },
  style: '',
};

jest.mock('../apis/localLlmApi', () => ({
  localLlmApi: {
    writingList: jest.fn(async () => [
      { id: 'p1', title: '灯塔', updatedAt: 1, chapterCount: 1, sceneCount: 1, wordCount: 10 },
    ]),
    writingGet: jest.fn(async () => projectState),
    writingJobs: jest.fn(async () => []),
    writingChecks: jest.fn(async () => ({})),
  adventureModels: jest.fn(async () => []),
  remoteTunnelList: jest.fn(async () => []),
    cloudState: jest.fn(async () => ({
      rev: 0,
      providers: [],
      enabledCount: 0,
      availableCount: 0,
      selectedCount: 0,
      refreshedAt: 1,
    })),
    getModeDefaults: jest.fn(async () => ({})),
    getLoadedPreset: jest.fn(async () => null),
  },
}));

jest.mock('../components/ModeReloadBar', () => ({
  ModeReloadBar: () => null,
}));

describe('WritingEditor 布局', () => {
  it('打开项目后显示三栏布局、工具栏与侧栏分页', async () => {
    render(<WritingWorkspace />);
    await waitFor(() => expect(screen.getByText('灯塔')).toBeInTheDocument());
    fireEvent.click(screen.getByText('灯塔'));
    await waitFor(() =>
      expect(screen.getByRole('toolbar', { name: '写作动作' })).toBeInTheDocument(),
    );
    expect(screen.getByRole('tablist', { name: '写作侧栏' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: '场景' })).toBeInTheDocument();
    expect(screen.getByLabelText('设定集')).toBeInTheDocument();
    expect(screen.getByText('保存正文')).toBeInTheDocument();
    expect(screen.getByRole('status')).toBeInTheDocument();
    expect(screen.getByText(/本场景/)).toBeInTheDocument();
    expect(screen.getByText('视角人物（POV）')).toBeInTheDocument();
    expect(screen.getByText('在场人物')).toBeInTheDocument();
    expect(screen.getByText(/章节摘要/)).toBeInTheDocument();
    expect(screen.getByLabelText('删除场景 到达')).toBeInTheDocument();
    expect(screen.getByLabelText('删除章节 第一章')).toBeInTheDocument();
    expect(screen.getByLabelText('上移章节 第一章')).toBeInTheDocument();
    expect(screen.getByLabelText('上移场景 到达')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: '上下文' }));
    expect(screen.getByLabelText('提示词预览').textContent).toContain('主角来到灯塔');
    expect(screen.getByText('常驻')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: '检查' }));
    expect(screen.getByText('检查当前场景')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: '状态' }));
    expect(screen.getByText('打开状态追踪')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: '设定' }));
    expect(screen.getByText('Wren')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: '项目' }));
    expect(screen.getByText('写作向导')).toBeInTheDocument();
  });
});
