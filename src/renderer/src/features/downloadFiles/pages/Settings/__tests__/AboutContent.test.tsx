import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { setCurrentLocale } from '../../../i18n';
import { AboutContent } from '../components/AboutContent';

jest.mock('../../../../../apis/aria2/app', () => {
  const info = {
    name: 'Yuna',
    version: '0.0.3',
    channel: 'latest',
    commit: 'abc123',
    license: 'MIT',
    links: {
      homepage: 'https://example.com/project',
      repository: 'https://example.com/project.git',
      issues: 'https://example.com/project/issues',
    },
    paths: {
      userDataPath: 'C:/data',
      settingsFolder: 'C:/data',
      systemConfigFile: 'C:/data/yuan-system.json',
      userConfigFile: 'C:/data/yuan-user.json',
      logFolder: 'C:/logs',
      logFile: 'C:/logs/main.log',
    },
  };
  const mocks = {
    openFolder: jest.fn().mockResolvedValue({
      data: { target: 'logs', path: 'C:/logs', opened: true },
    }),
    openExternal: jest.fn().mockResolvedValue({
      data: { url: 'https://example.com/project', opened: true },
    }),
  };
  return {
    useGetAppInfo: () => [{ data: info, loading: false }],
    useOpenAppFolder: () => [{}, mocks.openFolder],
    useOpenExternalLink: () => [{}, mocks.openExternal],
    __mocks: mocks,
  };
});

jest.mock('../../../../../hooks/useMessage', () => {
  const mocks = {
    success: jest.fn(),
    error: jest.fn(),
    info: jest.fn(),
    warning: jest.fn(),
  };
  return { useMessage: () => mocks, __mocks: mocks };
});

/** 应用 API mock */
const appMocks = (
  jest.requireMock('../../../../../apis/aria2/app') as {
    __mocks: { openFolder: jest.Mock; openExternal: jest.Mock };
  }
).__mocks;

/** 消息 API mock */
const messageMocks = (
  jest.requireMock('../../../../../hooks/useMessage') as {
    __mocks: { success: jest.Mock; error: jest.Mock };
  }
).__mocks;

describe('AboutContent', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    setCurrentLocale('en');
  });

  afterEach(() => {
    setCurrentLocale('zh-CN');
  });

  it('展示版本、构建信息、许可证与路径', () => {
    render(<AboutContent engineVersion="1.36.0" />);

    expect(screen.getByText('Yuna')).toBeInTheDocument();
    expect(screen.getByText('0.0.3')).toBeInTheDocument();
    expect(screen.getByText('Aria2 1.36.0')).toBeInTheDocument();
    expect(screen.getByText('latest')).toBeInTheDocument();
    expect(screen.getByText('abc123')).toBeInTheDocument();
    expect(screen.getByText('MIT')).toBeInTheDocument();
    expect(screen.getByText('C:/logs/main.log')).toBeInTheDocument();
    expect(screen.getByText('C:/data')).toBeInTheDocument();
  });

  it('打开日志目录并反馈结果', async () => {
    render(<AboutContent engineVersion="1.36.0" />);

    fireEvent.click(screen.getByRole('button', { name: 'Open log folder' }));

    await waitFor(() => {
      expect(appMocks.openFolder).toHaveBeenCalledWith({
        data: { target: 'logs' },
      });
    });
    expect(messageMocks.success).toHaveBeenCalledWith('Folder opened');
  });

  it('资源链接通过后端打开', async () => {
    render(<AboutContent engineVersion="1.36.0" />);

    fireEvent.click(screen.getByRole('button', { name: 'Project homepage' }));

    await waitFor(() => {
      expect(appMocks.openExternal).toHaveBeenCalledWith({
        data: { url: 'https://example.com/project' },
      });
    });
  });
});
