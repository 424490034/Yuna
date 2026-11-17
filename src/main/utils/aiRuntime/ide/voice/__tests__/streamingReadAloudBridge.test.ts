/**
 * 流式朗读接线桥单测（开关门控、增量流转发、结束排空、中止/停止清理）
 *
 * @jest-environment node
 */

// info 隔离播放链路与设置读取：只验证接线桥的会话编排
jest.mock('../streamingVocalizer', () => ({
  streamingVocalizer: {
    begin: jest.fn(),
    push: jest.fn(),
    flush: jest.fn(() => Promise.resolve()),
    clear: jest.fn(),
    isSpeaking: jest.fn(() => false),
  },
}));

jest.mock('../voiceSettingsCore', () => ({
  resolveStreamReadAloudEnabled: jest.fn(() => false),
}));

import { streamingVocalizer } from '../streamingVocalizer';
import { resolveStreamReadAloudEnabled } from '../voiceSettingsCore';
import {
  beginStreamingReadAloud,
  cancelStreamingReadAloud,
  feedStreamingReadAloud,
  finishStreamingReadAloud,
} from '../streamingReadAloudBridge';

/** 流式朗读器替身 */
const vocalizerMock = jest.mocked(streamingVocalizer);
/** 开关读取替身 */
const enabledMock = jest.mocked(resolveStreamReadAloudEnabled);

beforeEach(() => {
  cancelStreamingReadAloud();
  jest.clearAllMocks();
  enabledMock.mockReturnValue(false);
});

describe('streamingReadAloudBridge', () => {
  it('开关关闭时不触碰播放链路', () => {
    beginStreamingReadAloud('thread-1');
    feedStreamingReadAloud('thread-1', '你好');
    finishStreamingReadAloud('thread-1', false);

    expect(vocalizerMock.begin).not.toHaveBeenCalled();
    expect(vocalizerMock.push).not.toHaveBeenCalled();
    expect(vocalizerMock.flush).not.toHaveBeenCalled();
    expect(vocalizerMock.clear).not.toHaveBeenCalled();
  });

  it('开关开启时按开始/增量/结束驱动流式朗读器', () => {
    enabledMock.mockReturnValue(true);
    beginStreamingReadAloud('thread-1');
    feedStreamingReadAloud('thread-1', '你好');
    feedStreamingReadAloud('thread-2', '别人的回复');
    finishStreamingReadAloud('thread-1', false);

    expect(vocalizerMock.begin).toHaveBeenCalledWith({ entry: 'readAloud' });
    expect(vocalizerMock.push).toHaveBeenCalledTimes(1);
    expect(vocalizerMock.push).toHaveBeenCalledWith('你好');
    expect(vocalizerMock.flush).toHaveBeenCalledTimes(1);
    expect(vocalizerMock.clear).not.toHaveBeenCalled();
  });

  it('轮次中止时清空且不再排空', () => {
    enabledMock.mockReturnValue(true);
    beginStreamingReadAloud('thread-1');
    feedStreamingReadAloud('thread-1', '你好');
    finishStreamingReadAloud('thread-1', true);

    expect(vocalizerMock.clear).toHaveBeenCalledTimes(1);
    expect(vocalizerMock.flush).not.toHaveBeenCalled();
  });

  it('停止后忽略后续增量', () => {
    enabledMock.mockReturnValue(true);
    beginStreamingReadAloud('thread-1');
    cancelStreamingReadAloud();
    feedStreamingReadAloud('thread-1', '停止后的增量');

    expect(vocalizerMock.clear).toHaveBeenCalledTimes(1);
    expect(vocalizerMock.push).not.toHaveBeenCalled();
  });

  it('无会话但仍有流式播放时停止也会清空', () => {
    vocalizerMock.isSpeaking.mockReturnValueOnce(true);
    cancelStreamingReadAloud();

    expect(vocalizerMock.clear).toHaveBeenCalledTimes(1);
  });

  it('其他线程开始时清空旧会话并重新开始', () => {
    enabledMock.mockReturnValue(true);
    beginStreamingReadAloud('thread-1');
    feedStreamingReadAloud('thread-1', '第一路');
    beginStreamingReadAloud('thread-2');

    expect(vocalizerMock.clear).toHaveBeenCalledTimes(1);
    expect(vocalizerMock.begin).toHaveBeenCalledTimes(2);
    feedStreamingReadAloud('thread-1', '旧线程增量');
    expect(vocalizerMock.push).toHaveBeenCalledTimes(1);
  });
});
