// info TraceSettings 页面 Tab 回归测试
// info 校验定时任务入口已下线，同时其余设置 Tab 保持可用

import React from 'react';
import { render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';

// info 固定链路追踪状态，避免发起真实请求
jest.mock('../hooks/useTraceSettings', () => ({
  useTraceSettings: () => ({
    isTraceEnabled: false,
    loading: false,
    toggleTrace: jest.fn(),
  }),
}));

// info 隔离各 Tab 内容组件，仅校验 Tab 入口
jest.mock('../components/TraceDebugCard', () => ({
  TraceDebugCard: () => <div />,
}));

jest.mock('../components/AIKK/AIKKSettings', () => ({
  AIKKSettings: () => <div />,
}));

jest.mock('../components/WebSearchSettings', () => ({
  WebSearchSettings: () => <div />,
}));

jest.mock('../components/FileProcessingTabContent', () => ({
  FileProcessingTabContent: () => <div />,
}));

import { TraceSettingsPage } from '../index';

describe('TraceSettingsPage', () => {
  // info 定时任务 Tab 与文案均已移除
  it('不应展示定时任务入口', () => {
    render(<TraceSettingsPage />);

    expect(screen.queryByText('定时任务')).toBeNull();
    expect(screen.queryByText(/定时任务/)).toBeNull();
  });

  // info 其余设置 Tab 入口保持不变
  it('应保留其余设置 Tab', () => {
    render(<TraceSettingsPage />);

    expect(screen.getByText('精灵球配置')).toBeInTheDocument();
    expect(screen.getByText('链路追踪')).toBeInTheDocument();
    expect(screen.getByText('联网搜索')).toBeInTheDocument();
    expect(screen.getByText('文档处理')).toBeInTheDocument();
  });
});
