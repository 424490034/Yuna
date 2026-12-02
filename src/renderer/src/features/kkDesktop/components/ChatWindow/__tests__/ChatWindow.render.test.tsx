/**
 * ChatWindow 渲染与交互测试。
 * 覆盖：历史渲染（role 分左右）、画线标记、发送派发总线事件（附件随行）、
 * 删除按钮二次确认、发送中禁用与提示、空态引导、清空记忆。
 */
/** 记忆 RPC 桩（用例内重设响应） */
let memoryResponse: (body: { action?: string }) => unknown = () => ({
  data: { ok: true, messages: [], petIds: [] },
});

jest.mock('../../../../../apis/ai/petDesktop', () => ({
  usePetChatMemoryRpc: () => [
    {},
    jest.fn((config: { data: { action?: string } }) => Promise.resolve(memoryResponse(config.data))),
  ],
  usePetAttachmentRpc: () => [{}, jest.fn(() => Promise.resolve({ data: { ok: false, error: 'skip' } }))],
  usePetVoiceStatus: () => [{ data: { stt: { ok: false }, tts: { ok: false, volume: 0 } } }, jest.fn()],
  usePetSttTranscribe: () => [{}, jest.fn()],
}));

import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import React from 'react';
import { ChatWindow } from '../index';
import {
  PET_CHAT_REPLY_EVENT,
  PET_CHAT_SEND_EVENT,
  type PetChatReplyDetail,
  type PetChatSendDetail,
} from '../../WhalePet/petMenuModel';
import type { PetChatMessage } from '../../WhalePet/hooks/petChatModel';

/** 构造消息 */
const message = (ts: number, role: 'user' | 'assistant', text: string): PetChatMessage => ({
  ts,
  role,
  text,
});

/** 三轮历史夹具（最近 2 轮应会带上） */
const threeRounds: PetChatMessage[] = [
  message(1, 'user', '最早提问'),
  message(1, 'assistant', '最早回答'),
  message(2, 'user', '第二问'),
  message(2, 'assistant', '第二答'),
  message(3, 'user', '第三问'),
  message(3, 'assistant', '第三答'),
];

/** 收集总线事件 */
const collect = (name: string): CustomEvent[] => {
  /** 事件数组 */
  const events: CustomEvent[] = [];
  window.addEventListener(name, (event) => events.push(event as CustomEvent));
  return events;
};

describe('ChatWindow 渲染', () => {
  beforeEach(() => {
    memoryResponse = () => ({ data: { ok: true, messages: threeRounds, petIds: [] } });
  });

  test('打开时渲染历史并按记忆窗口画线', async () => {
    render(<ChatWindow petId="main" open onClose={jest.fn()} memoryRounds={2} />);
    await waitFor(() => expect(screen.getByText('第三问')).toBeInTheDocument());
    expect(screen.getByText('最早提问')).toBeInTheDocument();
    // info 画线文案出现在最早轮与第二轮之间
    expect(screen.getByText(/以上不带上 · 以下会带上/)).toBeInTheDocument();
  });

  test('关闭时不渲染任何内容', () => {
    const { container } = render(<ChatWindow petId="main" open={false} onClose={jest.fn()} />);
    expect(container.querySelector('[data-chat-window]')).toBeNull();
  });

  test('空历史显示引导文案', async () => {
    memoryResponse = () => ({ data: { ok: true, messages: [], petIds: [] } });
    render(<ChatWindow petId="main" open onClose={jest.fn()} />);
    expect(await screen.findByText(/和我说点什么吧/)).toBeInTheDocument();
  });
});

describe('ChatWindow 发送', () => {
  beforeEach(() => {
    memoryResponse = () => ({ data: { ok: true, messages: threeRounds, petIds: [] } });
  });

  test('Enter 发送派发 PET_CHAT_SEND_EVENT 且清空输入', async () => {
    /** 发送事件收集 */
    const sent = collect(PET_CHAT_SEND_EVENT);
    render(<ChatWindow petId="main" open onClose={jest.fn()} />);
    // info 先等初次记忆加载完成，避免异步 setState 落在 act 之外
    await screen.findByText('第三问');
    /** 输入框 */
    const input = screen.getByPlaceholderText(/和桌宠说点什么/) as HTMLTextAreaElement;
    fireEvent.change(input, { target: { value: '  你好呀  ' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(sent).toHaveLength(1);
    expect((sent[0] as CustomEvent<PetChatSendDetail>).detail).toEqual({
      petId: 'main',
      text: '你好呀',
    });
    expect(input.value).toBe('');
  });

  test('Shift+Enter 不发送（保留换行语义）', async () => {
    const sent = collect(PET_CHAT_SEND_EVENT);
    render(<ChatWindow petId="main" open onClose={jest.fn()} />);
    await screen.findByText('第三问');
    const input = screen.getByPlaceholderText(/和桌宠说点什么/) as HTMLTextAreaElement;
    fireEvent.change(input, { target: { value: '多行' } });
    fireEvent.keyDown(input, { key: 'Enter', shiftKey: true });
    expect(sent).toHaveLength(0);
  });

  test('发送中禁用输入与按钮，收尾事件后恢复', async () => {
    render(<ChatWindow petId="main" open onClose={jest.fn()} />);
    await screen.findByText('第三问');
    const input = screen.getByPlaceholderText(/和桌宠说点什么/) as HTMLTextAreaElement;
    fireEvent.change(input, { target: { value: '在吗' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    // info 派发后进入发送中：输入框禁用、显示发送中
    await waitFor(() => expect(input).toBeDisabled());
    expect(screen.getByText('桌宠正在想…')).toBeInTheDocument();
    // info 派发收尾事件解除忙态
    act(() => {
      window.dispatchEvent(
        new CustomEvent<PetChatReplyDetail>(PET_CHAT_REPLY_EVENT, {
          detail: { petId: 'main', ok: true },
        }),
      );
    });
    await waitFor(() => expect(input).not.toBeDisabled());
  });
  test('收尾失败时回显错误提示', async () => {
    render(<ChatWindow petId="main" open onClose={jest.fn()} />);
    await screen.findByText('第三问');
    const input = screen.getByPlaceholderText(/和桌宠说点什么/) as HTMLTextAreaElement;
    fireEvent.change(input, { target: { value: '在吗' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    act(() => {
      window.dispatchEvent(
        new CustomEvent<PetChatReplyDetail>(PET_CHAT_REPLY_EVENT, {
          detail: { petId: 'main', ok: false, error: '模型不可用' },
        }),
      );
    });
    expect(await screen.findByText('模型不可用')).toBeInTheDocument();
  });
});

describe('ChatWindow 记忆清理', () => {
  test('删除按钮二次确认后才调用 deletePairs', async () => {
    /** 记忆请求记录 */
    const calls: Array<{ action?: string; tsList?: number[] }> = [];
    memoryResponse = (body) => {
      calls.push(body as { action?: string });
      return { data: { ok: true, messages: threeRounds, petIds: [] } };
    };
    render(<ChatWindow petId="main" open onClose={jest.fn()} memoryRounds={2} />);
    await screen.findByText('第三问');
    /** 首个删除按钮 */
    const deleteButtons = screen.getAllByTitle('删除这一轮');
    fireEvent.click(deleteButtons[0]);
    expect(screen.getByText('确认删除？')).toBeInTheDocument();
    expect(calls.some((item) => item.action === 'memory:deletePairs')).toBe(false);
    fireEvent.click(screen.getByText('确认删除？'));
    await waitFor(() =>
      expect(calls.some((item) => item.action === 'memory:deletePairs')).toBe(true),
    );
  });

  test('清空按钮调用 memory:clear', async () => {
    /** 记忆请求记录 */
    const calls: string[] = [];
    memoryResponse = (body) => {
      calls.push(body.action ?? '');
      return { data: { ok: true, messages: threeRounds, petIds: [] } };
    };
    render(<ChatWindow petId="main" open onClose={jest.fn()} />);
    await screen.findByText('第三问');
    fireEvent.click(screen.getByText('清空'));
    await waitFor(() => expect(calls).toContain('memory:clear'));
  });
});
