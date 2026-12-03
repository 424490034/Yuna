/**
 * ChatWindow 快速对话弹框测试：渲染、Enter 派发、Shift+Enter 换行、收尾关闭与错误回显。
 */
jest.mock('../../../../../apis/ai/petDesktop', () => ({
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

/** 宠物锚点 */
const PET = { x: 1200, y: 700, size: 260 };

beforeAll(() => {
  // info jsdom 未实现 canvas；输入框自适应只依赖 measureText 宽度
  Object.defineProperty(HTMLCanvasElement.prototype, 'getContext', {
    configurable: true,
    value: jest.fn(() => ({ font: '', measureText: () => ({ width: 40 }) })),
  });
});

/** 收集发送事件 */
const collectSent = (): CustomEvent[] => {
  const events: CustomEvent[] = [];
  window.addEventListener(PET_CHAT_SEND_EVENT, (event) => events.push(event as CustomEvent));
  return events;
};

describe('ChatWindow 快速对话弹框', () => {
  test('打开时只渲染快速输入框与工具行，不渲染历史列表', () => {
    render(<ChatWindow petId="main" open onClose={jest.fn()} pet={PET} />);
    expect(screen.getByPlaceholderText('说点什么…')).toBeInTheDocument();
    expect(document.querySelector('[data-chat-window]')).not.toBeNull();
    expect(screen.queryByText('和桌宠聊聊')).not.toBeInTheDocument();
  });

  test('关闭时不渲染', () => {
    render(<ChatWindow petId="main" open={false} onClose={jest.fn()} pet={PET} />);
    expect(document.querySelector('[data-chat-window]')).toBeNull();
  });

  test('Enter 派发发送事件，收尾成功后关闭', async () => {
    const sent = collectSent();
    const onClose = jest.fn();
    render(<ChatWindow petId="main" open onClose={onClose} pet={PET} />);
    const input = screen.getByPlaceholderText('说点什么…') as HTMLTextAreaElement;
    fireEvent.change(input, { target: { value: '  你好呀  ' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(sent).toHaveLength(1);
    expect((sent[0] as CustomEvent<PetChatSendDetail>).detail).toEqual({
      petId: 'main',
      text: '你好呀',
    });
    expect(input).toBeDisabled();
    act(() => {
      window.dispatchEvent(
        new CustomEvent<PetChatReplyDetail>(PET_CHAT_REPLY_EVENT, {
          detail: { petId: 'main', ok: true },
        }),
      );
    });
    await waitFor(() => expect(onClose).toHaveBeenCalled());
  });

  test('Shift+Enter 不发送（保留换行语义）', () => {
    const sent = collectSent();
    render(<ChatWindow petId="main" open onClose={jest.fn()} pet={PET} />);
    const input = screen.getByPlaceholderText('说点什么…') as HTMLTextAreaElement;
    fireEvent.change(input, { target: { value: '多行' } });
    fireEvent.keyDown(input, { key: 'Enter', shiftKey: true });
    expect(sent).toHaveLength(0);
  });

  test('收尾失败时留在弹框内回显错误', async () => {
    const onClose = jest.fn();
    render(<ChatWindow petId="main" open onClose={onClose} pet={PET} />);
    const input = screen.getByPlaceholderText('说点什么…') as HTMLTextAreaElement;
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
    // info 失败保留草稿，避免用户重打
    expect((screen.getByPlaceholderText('说点什么…') as HTMLTextAreaElement).value).toBe('在吗');
    expect(onClose).not.toHaveBeenCalled();
  });
});
