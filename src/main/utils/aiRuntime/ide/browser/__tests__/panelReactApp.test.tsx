/**
 * @jest-environment jsdom
 */
// info 侧栏 React 面板接线单测：挂载连接、open→ready、发送、流式增量、收尾与共享聊天 UI 交互

import type { ReactNode } from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
// info jest-dom 匹配器（toHaveTextContent 等）：需显式引入以获得类型与运行时支持
import '@testing-library/jest-dom';
import { App } from '../../../../../../../resources/browser-relay/panel-src/App';

// react-markdown 为纯 ESM 包，测试环境用轻量替身渲染正文文本
jest.mock('react-markdown', () => {
  const actualReact = jest.requireActual<typeof import('react')>('react');
  return {
    __esModule: true,
    default: jest.fn((props: { children?: ReactNode }) =>
      actualReact.createElement('div', { 'data-testid': 'md-block' }, props.children),
    ),
  };
});

// remark-gfm 插件替身
jest.mock('remark-gfm', () => ({ __esModule: true, default: () => undefined }));

/** 假 chrome 端口句柄 */
interface FakeChrome {
  /** 记录向后台投递的消息 */
  posted: Record<string, unknown>[];
  /** 取出所有请求体 */
  requests(): Record<string, unknown>[];
  /** 推入一条对话帧 */
  emit(frame: Record<string, unknown>): void;
  /** 推入一个教学步骤事件 */
  emitTeachStep(step: unknown): void;
  /** 记录的连接端口名 */
  connectedNames: string[];
  /** 内存存储（chrome.storage.local 假实现） */
  storageStore: Record<string, unknown>;
}

/** 安装假 chrome 运行时（respond 可选：按请求体自动回执；initialStore 预置存储） */
function installChrome(
  respond?: (body: Record<string, unknown>) => unknown,
  initialStore: Record<string, unknown> = {},
): FakeChrome {
  const posted: Record<string, unknown>[] = [];
  const listeners: Array<(message: unknown) => void> = [];
  const connectedNames: string[] = [];
  const storageStore: Record<string, unknown> = { ...initialStore };
  const port = {
    postMessage: (message: unknown) => {
      const record = message as Record<string, unknown>;
      posted.push(record);
      if (respond && record.kind === 'request' && typeof record.id === 'number') {
        const result = respond(record.request as Record<string, unknown>);
        if (result !== undefined) {
          act(() => {
            listeners.forEach((listener) =>
              listener({ kind: 'response', id: record.id, ok: true, result }),
            );
          });
        }
      }
    },
    onMessage: {
      addListener: (listener: (message: unknown) => void) => {
        listeners.push(listener);
      },
    },
    onDisconnect: {
      addListener: () => undefined,
    },
  };
  (globalThis as unknown as { chrome: unknown }).chrome = {
    runtime: {
      connect: (info: { name: string }) => {
        connectedNames.push(info.name);
        return port;
      },
    },
    windows: {
      getCurrent: () => Promise.resolve({ id: 1 }),
    },
    storage: {
      local: {
        get: (keys: string[]) => {
          const out: Record<string, unknown> = {};
          for (const key of keys) {
            if (key in storageStore) {
              out[key] = storageStore[key];
            }
          }
          return Promise.resolve(out);
        },
        set: (items: Record<string, unknown>) => {
          Object.assign(storageStore, items);
          return Promise.resolve();
        },
      },
    },
  };
  return {
    posted,
    requests: () =>
      posted
        .filter((message) => message.kind === 'request')
        .map((message) => message.request as Record<string, unknown>),
    emit: (frame) => {
      act(() => {
        listeners.forEach((listener) =>
          listener({ kind: 'event', event: { event: 'panel', frame } }),
        );
      });
    },
    emitTeachStep: (step) => {
      act(() => {
        listeners.forEach((listener) =>
          listener({ kind: 'event', event: { event: 'teachStep', step } }),
        );
      });
    },
    connectedNames,
    storageStore,
  };
}

/** 在共享输入区输入文本 */
function typeIntoComposer(text: string): void {
  const textarea = screen.getByRole('textbox') as HTMLTextAreaElement;
  fireEvent.change(textarea, { target: { value: text } });
}

/** 读取共享输入区当前文本 */
function composerValue(): string {
  return (screen.getByRole('textbox') as HTMLTextAreaElement).value;
}

/** 打开 header「更多」菜单（页面操作收口） */
function openMore(): void {
  fireEvent.click(screen.getByRole('button', { name: '更多' }));
}

describe('侧栏 React 面板接线', () => {
  it('挂载后连接 yuna-panel 并拉取模型', async () => {
    const chrome = installChrome();
    render(<App />);
    await waitFor(() => expect(chrome.connectedNames).toContain('yuna-panel'));
    await waitFor(() => expect(chrome.requests().some((body) => body.op === 'models')).toBe(true));
  });

  it('发送前建立会话，ready 后发送并流式渲染、收尾', async () => {
    const chrome = installChrome();
    render(<App />);
    typeIntoComposer('你好');
    fireEvent.click(screen.getByRole('button', { name: '发送' }));
    await waitFor(() => expect(chrome.requests().some((body) => body.op === 'open')).toBe(true));

    chrome.emit({ op: 'ready', sessionKey: 'k1', workspaceRoot: '/ws', models: [] });
    await waitFor(() => expect(screen.getByText(/工作区：\/ws/)).toBeTruthy());
    await waitFor(() =>
      expect(
        chrome
          .requests()
          .some((body) => body.op === 'send' && body.sessionKey === 'k1' && body.text === '你好'),
      ).toBe(true),
    );

    chrome.emit({ op: 'delta', sessionKey: 'k1', text: '回复', kind: 'text' });
    await waitFor(() => expect(screen.getByText('回复')).toBeTruthy());

    chrome.emit({ op: 'done', sessionKey: 'k1', status: 'completed' });
    await waitFor(() => expect(screen.getByRole('button', { name: '发送' })).toBeTruthy());
  });

  it('error 帧停止生成并展示错误', async () => {
    const chrome = installChrome();
    render(<App />);
    chrome.emit({ op: 'error', sessionKey: 'k1', message: '回合失败' });
    await waitFor(() => expect(screen.getByRole('alert').textContent ?? '').toContain('回合失败'));
  });

  it('生成中展示停止按钮并发送 cancel 请求', async () => {
    const chrome = installChrome();
    render(<App />);
    typeIntoComposer('hi');
    fireEvent.click(screen.getByRole('button', { name: '发送' }));
    await waitFor(() => expect(chrome.requests().some((body) => body.op === 'open')).toBe(true));
    chrome.emit({ op: 'ready', sessionKey: 'k1', models: [] });
    await waitFor(() =>
      expect(chrome.requests().some((body) => body.op === 'send' && body.text === 'hi')).toBe(true),
    );

    fireEvent.click(screen.getByRole('button', { name: '停止生成' }));
    await waitFor(() =>
      expect(chrome.requests().some((body) => body.op === 'cancel' && body.sessionKey === 'k1')).toBe(true),
    );
  });

  it('通过模型浮层选择模型后发送携带模型键', async () => {
    const chrome = installChrome();
    render(<App />);
    const models = [{ id: 'm1', provider: 'p', name: 'M1', key: 'p/m1' }];
    chrome.emit({ op: 'models', models });
    await waitFor(() => expect(screen.getByRole('button', { name: '默认模型' })).toBeTruthy());
    fireEvent.click(screen.getByRole('button', { name: '默认模型' }));
    fireEvent.click(screen.getByRole('option', { name: /M1/ }));

    typeIntoComposer('hi');
    fireEvent.click(screen.getByRole('button', { name: '发送' }));
    await waitFor(() => expect(chrome.requests().some((body) => body.op === 'open')).toBe(true));
    chrome.emit({ op: 'ready', sessionKey: 'k1', models });
    await waitFor(() =>
      expect(chrome.requests().some((body) => body.op === 'send' && body.model === 'p/m1')).toBe(true),
    );
  });

  it('截图后以附件形式随消息发送图片', async () => {
    const chrome = installChrome((body) => {
      if (body.op === 'activeTab') {
        return { tabId: 1, url: 'u', title: 't' };
      }
      if (body.op === 'capture') {
        return { image: { type: 'image', data: 'ZZ', mimeType: 'image/png' } };
      }
      return undefined;
    });
    render(<App />);
    openMore();
    fireEvent.click(screen.getByRole('button', { name: '截图' }));
    await waitFor(() => expect(chrome.requests().some((body) => body.op === 'capture')).toBe(true));
    await waitFor(() => expect(screen.getByAltText('待发送截图')).toBeTruthy());

    typeIntoComposer('看图');
    fireEvent.click(screen.getByRole('button', { name: '发送' }));
    await waitFor(() => expect(chrome.requests().some((body) => body.op === 'open')).toBe(true));
    chrome.emit({ op: 'ready', sessionKey: 'k1', models: [] });
    await waitFor(() => {
      const send = chrome.requests().find((body) => body.op === 'send');
      const images = send?.images as Array<{ data?: string }> | undefined;
      expect(images?.[0]?.data).toBe('ZZ');
    });
  });

  it('添加当前标签后发送拼接 chrome-tab 上下文', async () => {
    const chrome = installChrome((body) => {
      if (body.op === 'activeTab') {
        return { tabId: 9, url: 'https://x', title: 'X' };
      }
      return undefined;
    });
    render(<App />);
    openMore();
    fireEvent.click(screen.getByRole('button', { name: '添加当前标签' }));
    await waitFor(() => expect(screen.getByLabelText('移除标签 yuna-tab-9')).toBeTruthy());
    typeIntoComposer('你好');
    fireEvent.click(screen.getByRole('button', { name: '发送' }));
    await waitFor(() => expect(chrome.requests().some((body) => body.op === 'open')).toBe(true));
    chrome.emit({ op: 'ready', sessionKey: 'k1', models: [] });
    await waitFor(() => {
      const send = chrome.requests().find((body) => body.op === 'send');
      expect(String(send?.text)).toContain('chrome-tab');
      expect(String(send?.text)).toContain('yuna-tab-9');
      expect(String(send?.text)).toContain('你好');
    });
  });

  it('新对话开新线程并清空记录', async () => {
    const chrome = installChrome();
    render(<App />);
    typeIntoComposer('hi');
    fireEvent.click(screen.getByRole('button', { name: '发送' }));
    await waitFor(() => expect(chrome.requests().some((body) => body.op === 'open')).toBe(true));
    chrome.emit({ op: 'ready', sessionKey: 'k1', models: [] });
    fireEvent.click(screen.getByRole('button', { name: '新对话' }));
    await waitFor(() =>
      expect(chrome.requests().filter((body) => body.op === 'open').length).toBe(2),
    );
    await waitFor(() => expect(screen.queryByText('hi')).toBeNull());
  });

  it('教学录制：收集步骤并生成教程', async () => {
    const steps = [
      { kind: 'click', name: '登录', url: 'https://a.com' },
      { kind: 'type', name: '账号', value: 'me', url: 'https://a.com' },
    ];
    const chrome = installChrome((body) => {
      if (body.op === 'activeTab') {
        return { tabId: 1, url: 'https://a.com', title: 'A' };
      }
      if (body.op === 'teachStart') {
        return null;
      }
      if (body.op === 'teachStop') {
        return steps;
      }
      return undefined;
    });
    render(<App />);
    openMore();
    fireEvent.click(screen.getByRole('button', { name: '开始录制' }));
    await waitFor(() => expect(chrome.requests().some((body) => body.op === 'teachStart')).toBe(true));

    chrome.emitTeachStep({ kind: 'key', key: 'Enter' });
    await waitFor(() => expect(screen.getByText(/按下 Enter/)).toBeTruthy());

    openMore();
    fireEvent.click(screen.getByRole('button', { name: '停止并生成' }));
    await waitFor(() => expect(chrome.requests().some((body) => body.op === 'teachStop')).toBe(true));
    await waitFor(() => expect(screen.getByText(/完成以上步骤/)).toBeTruthy());
  });

  it('重开恢复持久化记录', async () => {
    installChrome(undefined, {
      'yuna.panel.react': {
        messages: [{ id: 'm1', role: 'user', text: '历史消息' }],
        modelKey: '',
      },
    });
    render(<App />);
    await waitFor(() => expect(screen.getByText('历史消息')).toBeTruthy());
  });

  it('消息变化后持久化', async () => {
    const chrome = installChrome();
    render(<App />);
    await waitFor(() => expect(chrome.storageStore['yuna.panel.react']).toBeDefined());
  });

  it('上传图片随消息发送附件', async () => {
    const chrome = installChrome();
    const { container } = render(<App />);
    const input = container.querySelector('input[type="file"]') as HTMLInputElement;
    const file = new File([new Uint8Array([1, 2, 3])], 'a.png', { type: 'image/png' });
    fireEvent.change(input, { target: { files: [file] } });
    await waitFor(() => expect(screen.getByAltText('待发送图片 1')).toBeTruthy());

    typeIntoComposer('看图');
    fireEvent.click(screen.getByRole('button', { name: '发送' }));
    await waitFor(() => expect(chrome.requests().some((body) => body.op === 'open')).toBe(true));
    chrome.emit({ op: 'ready', sessionKey: 'k1', models: [] });
    await waitFor(() => {
      const send = chrome.requests().find((body) => body.op === 'send');
      const uploads = send?.uploads as Array<{ mimeType?: string }> | undefined;
      expect(uploads?.[0]?.mimeType).toBe('image/png');
    });
  });

  it('历史会话列表与恢复', async () => {
    const chrome = installChrome();
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: '历史会话' }));
    await waitFor(() => expect(chrome.requests().some((body) => body.op === 'pastSessions')).toBe(true));

    chrome.emit({
      op: 'pastSessions',
      sessions: [{ id: 't9', cwd: '/w', title: '旧会话', prompt: '你好', modified: 1 }],
    });
    await waitFor(() => expect(screen.getByText('旧会话')).toBeTruthy());

    fireEvent.click(screen.getByText('旧会话'));
    await waitFor(() =>
      expect(chrome.requests().some((body) => body.op === 'open' && body.resume === 't9')).toBe(true),
    );
  });

  it('点击上传缩略图打开并关闭图片预览', async () => {
    installChrome();
    const { container } = render(<App />);
    const input = container.querySelector('input[type="file"]') as HTMLInputElement;
    fireEvent.change(input, {
      target: { files: [new File([new Uint8Array([1])], 'a.png', { type: 'image/png' })] },
    });
    const thumb = await screen.findByAltText('待发送图片 1');
    fireEvent.click(thumb);
    const dialog = await screen.findByRole('dialog', { name: '图片预览' });
    expect(dialog).toBeTruthy();
    fireEvent.click(dialog);
    await waitFor(() => expect(screen.queryByRole('dialog', { name: '图片预览' })).toBeNull());
  });

  it('生成中排队，收尾后自动发送队列', async () => {
    const chrome = installChrome();
    render(<App />);
    typeIntoComposer('first');
    fireEvent.click(screen.getByRole('button', { name: '发送' }));
    await waitFor(() => expect(chrome.requests().some((body) => body.op === 'open')).toBe(true));
    chrome.emit({ op: 'ready', sessionKey: 'k1', models: [] });
    await waitFor(() =>
      expect(chrome.requests().some((body) => body.op === 'send' && body.text === 'first')).toBe(true),
    );

    typeIntoComposer('second');
    openMore();
    fireEvent.click(screen.getByRole('button', { name: '排队发送' }));
    expect(chrome.requests().some((body) => body.op === 'send' && body.text === 'second')).toBe(false);

    chrome.emit({ op: 'done', sessionKey: 'k1', status: 'completed' });
    await waitFor(() =>
      expect(chrome.requests().some((body) => body.op === 'send' && body.text === 'second')).toBe(true),
    );
  });

  it('设置面板展示状态并可刷新模型', async () => {
    const chrome = installChrome();
    render(<App />);
    const before = chrome.requests().filter((body) => body.op === 'models').length;
    fireEvent.click(screen.getByRole('button', { name: '设置' }));
    await waitFor(() => expect(screen.getByText('可用模型')).toBeTruthy());
    fireEvent.click(screen.getByText('刷新模型'));
    await waitFor(() =>
      expect(chrome.requests().filter((body) => body.op === 'models').length).toBeGreaterThan(before),
    );
  });

  it('ready 携带主题时映射 data-theme 与共享根明暗方案', async () => {
    const chrome = installChrome();
    const { container } = render(<App />);
    typeIntoComposer('hi');
    fireEvent.click(screen.getByRole('button', { name: '发送' }));
    await waitFor(() => expect(chrome.requests().some((body) => body.op === 'open')).toBe(true));
    chrome.emit({
      op: 'ready',
      sessionKey: 'k1',
      models: [],
      theme: { mode: 'light', accent: '#123456' },
    });
    const root = container.querySelector('.yuna-chat-root') as HTMLElement;
    await waitFor(() => expect(document.documentElement.getAttribute('data-theme')).toBe('light'));
    expect(root.getAttribute('data-color-scheme')).toBe('light');
    await waitFor(() => expect(root.style.getPropertyValue('--void-accent')).toBe('#123456'));

    chrome.emit({ op: 'theme', mode: 'dark' });
    await waitFor(() => expect(document.documentElement.getAttribute('data-theme')).toBe('dark'));
    expect(root.getAttribute('data-color-scheme')).toBe('dark');
  });

  it('Enter 发送，Shift+Enter 不发送', async () => {
    const chrome = installChrome();
    render(<App />);
    const textarea = screen.getByRole('textbox');
    typeIntoComposer('hello');
    fireEvent.keyDown(textarea, { key: 'Enter', shiftKey: true });
    expect(chrome.requests().some((body) => body.op === 'open')).toBe(false);
    fireEvent.keyDown(textarea, { key: 'Enter' });
    await waitFor(() => expect(chrome.requests().some((body) => body.op === 'open')).toBe(true));
  });

  it('斜杠 /help 显示命令且不发送', async () => {
    const chrome = installChrome();
    render(<App />);
    typeIntoComposer('/help');
    fireEvent.click(screen.getByRole('button', { name: '发送' }));
    await waitFor(() => expect(screen.getByText(/可用命令/)).toBeTruthy());
    expect(chrome.requests().some((body) => body.op === 'open')).toBe(false);
  });

  it('工具帧运行中显示活动，结束后收敛为步骤', async () => {
    const chrome = installChrome();
    render(<App />);
    chrome.emit({ op: 'tool', sessionKey: 'k1', status: 'call' });
    await waitFor(() => expect(screen.getByText('工具调用中…')).toBeTruthy());
    chrome.emit({ op: 'tool', sessionKey: 'k1', status: 'result' });
    await waitFor(() => expect(screen.queryByText('工具调用中…')).toBeNull());
    expect(screen.getByText('1 步')).toBeTruthy();
  });

  it('thinking 与正文分离为可折叠块', async () => {
    const chrome = installChrome();
    render(<App />);
    chrome.emit({ op: 'delta', sessionKey: 'k1', text: '想一想', kind: 'thinking' });
    chrome.emit({ op: 'delta', sessionKey: 'k1', text: '答案', kind: 'text' });
    await waitFor(() => expect(screen.getByText('想一想')).toBeTruthy());
    expect(screen.getByText('答案')).toBeTruthy();
    expect(screen.getByText('思考过程')).toBeTruthy();
  });

  it('中止时取回排队内容到输入框且不再自动发送', async () => {
    const chrome = installChrome();
    render(<App />);
    typeIntoComposer('first');
    fireEvent.click(screen.getByRole('button', { name: '发送' }));
    await waitFor(() => expect(chrome.requests().some((body) => body.op === 'open')).toBe(true));
    chrome.emit({ op: 'ready', sessionKey: 'k1', models: [] });
    await waitFor(() =>
      expect(chrome.requests().some((body) => body.op === 'send' && body.text === 'first')).toBe(true),
    );
    typeIntoComposer('second');
    openMore();
    fireEvent.click(screen.getByRole('button', { name: '排队发送' }));
    chrome.emit({ op: 'done', sessionKey: 'k1', status: 'aborted' });
    await waitFor(() => expect(composerValue()).toContain('second'));
    expect(chrome.requests().some((body) => body.op === 'send' && body.text === 'second')).toBe(false);
  });

  it('框选截图走 pick→capture 区域', async () => {
    const chrome = installChrome((body) => {
      if (body.op === 'activeTab') {
        return { tabId: 1, url: 'u', title: 't' };
      }
      if (body.op === 'pick') {
        return { kind: 'region', rect: { x: 0, y: 0, width: 10, height: 10 }, viewport: { width: 100, height: 100 } };
      }
      if (body.op === 'capture') {
        return { image: { data: 'RR', mimeType: 'image/png' } };
      }
      return undefined;
    });
    render(<App />);
    openMore();
    fireEvent.click(screen.getByRole('button', { name: '框选截图' }));
    await waitFor(() =>
      expect(chrome.requests().some((body) => body.op === 'pick' && body.mode === 'region')).toBe(true),
    );
    await waitFor(() =>
      expect(
        chrome.requests().some((body) => body.op === 'capture' && body.mode === 'region' && !!body.rect),
      ).toBe(true),
    );
    await waitFor(() => expect(screen.getByAltText('待发送截图')).toBeTruthy());
  });

  it('两次正文之间的连续工具调用折叠为步骤数', async () => {
    const chrome = installChrome();
    render(<App />);
    chrome.emit({ op: 'delta', sessionKey: 'k1', text: '先看看', kind: 'text' });
    chrome.emit({ op: 'tool', sessionKey: 'k1', status: 'call', name: 'bash', args: { command: 'ls' } });
    chrome.emit({ op: 'tool', sessionKey: 'k1', status: 'call', name: 'read', args: { path: 'a.ts' } });
    chrome.emit({ op: 'delta', sessionKey: 'k1', text: '完成', kind: 'text' });
    await waitFor(() => expect(screen.getByText('2 步')).toBeTruthy());
  });

  it('点击待发送截图打开图片预览', async () => {
    installChrome((body) => {
      if (body.op === 'activeTab') {
        return { tabId: 1, url: 'u', title: 't' };
      }
      if (body.op === 'pick') {
        return { kind: 'element', rect: { x: 0, y: 0, width: 10, height: 10 }, viewport: { width: 100, height: 100 } };
      }
      if (body.op === 'capture') {
        return { image: { data: 'RR', mimeType: 'image/png' } };
      }
      return undefined;
    });
    render(<App />);
    openMore();
    fireEvent.click(screen.getByRole('button', { name: '元素截图' }));
    const thumb = await screen.findByAltText('待发送截图');
    fireEvent.click(thumb);
    expect(await screen.findByRole('dialog', { name: '图片预览' })).toBeTruthy();
  });

  it('轮次动作复制写入剪贴板', async () => {
    const writeText = jest.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText },
    });
    const chrome = installChrome();
    render(<App />);
    chrome.emit({ op: 'delta', sessionKey: 'k1', text: '复制我', kind: 'text' });
    const copy = await screen.findByRole('button', { name: '复制' });
    fireEvent.click(copy);
    await waitFor(() => expect(writeText).toHaveBeenCalledWith('复制我'));
  });

  it('轮次动作重试重发该轮用户文本', async () => {
    const chrome = installChrome();
    render(<App />);
    typeIntoComposer('first');
    fireEvent.click(screen.getByRole('button', { name: '发送' }));
    await waitFor(() => expect(chrome.requests().some((body) => body.op === 'open')).toBe(true));
    chrome.emit({ op: 'ready', sessionKey: 'k1', models: [] });
    await waitFor(() =>
      expect(chrome.requests().some((body) => body.op === 'send' && body.text === 'first')).toBe(true),
    );
    chrome.emit({ op: 'delta', sessionKey: 'k1', text: '回答', kind: 'text' });
    chrome.emit({ op: 'done', sessionKey: 'k1', status: 'completed' });
    await waitFor(() => expect(screen.getByRole('button', { name: '重试' })).toBeTruthy());
    fireEvent.click(screen.getByRole('button', { name: '重试' }));
    await waitFor(() =>
      expect(chrome.requests().filter((body) => body.op === 'send' && body.text === 'first').length).toBe(2),
    );
  });

  it('新建快捷指令写入 yuna.shortcuts 存储', async () => {
    const chrome = installChrome((body) => {
      if (body.op === 'panelData') {
        return null;
      }
      return undefined;
    });
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: '设置' }));
    fireEvent.click(screen.getByText('新建快捷指令'));
    fireEvent.change(screen.getByPlaceholderText('morning-triage'), { target: { value: 'Morning Triage' } });
    fireEvent.change(screen.getByPlaceholderText('要让助手做什么？'), { target: { value: '总结今天的收件箱' } });
    fireEvent.click(screen.getByText('保存'));
    await waitFor(() => {
      const stored = chrome.storageStore['yuna.shortcuts'] as Array<{ name: string; prompt: string }> | undefined;
      expect(stored?.[0]?.name).toBe('morning-triage');
      expect(stored?.[0]?.prompt).toBe('总结今天的收件箱');
    });
  });

  it('切换设置主题写入 yuna.panel.settings', async () => {
    const chrome = installChrome((body) => {
      if (body.op === 'panelData') {
        return null;
      }
      return undefined;
    });
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: '设置' }));
    fireEvent.click(screen.getByText('暗色'));
    await waitFor(() => {
      const stored = chrome.storageStore['yuna.panel.settings'] as { theme?: string } | undefined;
      expect(stored?.theme).toBe('dark');
    });
  });
});
