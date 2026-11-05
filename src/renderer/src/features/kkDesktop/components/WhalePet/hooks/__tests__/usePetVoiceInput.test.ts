/**
 * usePetVoiceInput.test.ts — 语音按钮显隐状态机测试
 * 规则：空闲隐藏；录音中/转写中恒显示；转写结束后保留 5s 再隐藏；权限失败保持隐藏。
 */
/** 是否延迟转写（true 时由测试手动 resolve，用于验证并发会话守卫） */
let mockDeferredTranscribe = false;

/** 延迟转写的 resolver（hook 调用 transcribe 时装配） */
let mockResolveTranscribe: ((value: { data: { text: string } }) => void) | null = null;

jest.mock('../../../../../../apis/ai/petDesktop', () => ({
  usePetVoiceStatus: () => [
    { data: { stt: { ok: true } } },
    jest.fn().mockResolvedValue(undefined),
  ],
  usePetSttTranscribe: () => [
    {},
    jest.fn(() => {
      // info 需要控制转写完成时机时返回挂起 Promise
      if (mockDeferredTranscribe) {
        return new Promise<{ data: { text: string } }>((resolve) => {
          mockResolveTranscribe = resolve;
        });
      }
      return Promise.resolve({ data: { text: 'hello' } });
    }),
  ],
}));

import { act, renderHook } from '@testing-library/react';
import { usePetVoiceInput } from '../usePetVoiceInput';

/** 麦克风按钮隐藏延迟（与实现常量保持一致） */
const MIC_VISIBLE_DELAY_MS = 5000;

/** 原始 FileReader 引用（测试结束后还原） */
const originalFileReader = globalThis.FileReader;

/** 测试用 FileReader 桩（同步回填 data URL，便于驱动转写链路） */
class FileReaderStub {
  /** 读取结果 */
  result: string | null = null;

  /** 读取完成回调 */
  onload: (() => void) | null = null;

  /** 同步读取为 data URL */
  readAsDataURL(): void {
    this.result = 'data:audio/webm;base64,AAAA';
    this.onload?.();
  }
}

/** 测试用 MediaRecorder 桩 */
class MediaRecorderStub {
  /** 音频分片回调 */
  ondataavailable: ((event: { data: Blob }) => void) | null = null;

  /** 停止录音回调 */
  onstop: (() => void) | null = null;

  /** 录音 MIME */
  mimeType: string;

  /** 是否在开始录音时产出音频数据（false 用于模拟空录音） */
  static emitData = true;

  /** 构造并记录 MIME */
  constructor(_stream: unknown, options?: { mimeType?: string }) {
    this.mimeType = options?.mimeType ?? 'audio/webm';
  }

  /** 开始录音（按开关产出一次音频数据） */
  start(): void {
    if (MediaRecorderStub.emitData) {
      this.ondataavailable?.({ data: new Blob(['audio'], { type: this.mimeType }) });
    }
  }

  /** 停止录音（同步触发停止回调） */
  stop(): void {
    this.onstop?.();
  }

  /** MIME 支持判定（测试恒支持） */
  static isTypeSupported(): boolean {
    return true;
  }
}

/** 安装麦克风桩（granted=true 返回可用流，false 模拟权限拒绝） */
const installMicrophone = (granted: boolean): jest.Mock => {
  /** getUserMedia 桩 */
  const getUserMedia = granted
    ? jest.fn().mockResolvedValue({ getTracks: () => [{ stop: jest.fn() }] })
    : jest.fn().mockRejectedValue(new Error('denied'));
  Object.defineProperty(window.navigator, 'mediaDevices', {
    configurable: true,
    value: { getUserMedia },
  });
  return getUserMedia;
};

/** 排空微任务链（等待 mock 转写 Promise 的 then/catch/finally 全部完成） */
const flushTranscribe = async (): Promise<void> => {
  await act(async () => {
    for (let i = 0; i < 6; i += 1) {
      await Promise.resolve();
    }
  });
};

beforeEach(() => {
  jest.useFakeTimers();
  MediaRecorderStub.emitData = true;
  mockDeferredTranscribe = false;
  mockResolveTranscribe = null;
  (globalThis as unknown as Record<string, unknown>).FileReader = FileReaderStub;
  (globalThis as unknown as Record<string, unknown>).MediaRecorder = MediaRecorderStub;
  (window as unknown as Record<string, unknown>).MediaRecorder = MediaRecorderStub;
});

afterEach(() => {
  jest.useRealTimers();
  jest.clearAllMocks();
  (globalThis as unknown as Record<string, unknown>).FileReader = originalFileReader;
});

it('空闲时按钮隐藏', () => {
  const { result } = renderHook(() => usePetVoiceInput());
  expect(result.current.micVisible).toBe(false);
});

it('开始录音后按钮可见', async () => {
  installMicrophone(true);
  const { result } = renderHook(() => usePetVoiceInput());
  await act(async () => {
    await result.current.startRecording();
  });
  expect(result.current.recording).toBe(true);
  expect(result.current.micVisible).toBe(true);
});

it('转写结束后保留 5s 再隐藏', async () => {
  installMicrophone(true);
  const { result } = renderHook(() => usePetVoiceInput());
  await act(async () => {
    await result.current.startRecording();
  });
  expect(result.current.micVisible).toBe(true);
  act(() => {
    result.current.stopAndTranscribe();
  });
  // info 停止后进入转写，按钮保持可见
  expect(result.current.transcribing).toBe(true);
  expect(result.current.micVisible).toBe(true);
  await flushTranscribe();
  expect(result.current.transcribing).toBe(false);
  expect(result.current.micVisible).toBe(true);
  // info 保留期 4999ms 内仍可见，满 5000ms 后隐藏
  act(() => {
    jest.advanceTimersByTime(MIC_VISIBLE_DELAY_MS - 1);
  });
  expect(result.current.micVisible).toBe(true);
  act(() => {
    jest.advanceTimersByTime(1);
  });
  expect(result.current.micVisible).toBe(false);
});

it('麦克风权限失败时保持隐藏', async () => {
  installMicrophone(false);
  const { result } = renderHook(() => usePetVoiceInput());
  await act(async () => {
    await result.current.startRecording();
  });
  expect(result.current.recording).toBe(false);
  expect(result.current.micVisible).toBe(false);
});

it('保留期内重新开始录音则不会被隐藏', async () => {
  installMicrophone(true);
  const { result } = renderHook(() => usePetVoiceInput());
  await act(async () => {
    await result.current.startRecording();
  });
  act(() => {
    result.current.stopAndTranscribe();
  });
  await flushTranscribe();
  expect(result.current.micVisible).toBe(true);
  // info 保留期内再次开始录音：应取消待执行的隐藏
  await act(async () => {
    await result.current.startRecording();
  });
  expect(result.current.recording).toBe(true);
  act(() => {
    jest.advanceTimersByTime(MIC_VISIBLE_DELAY_MS);
  });
  expect(result.current.micVisible).toBe(true);
});

it('旧转写结束时不会隐藏新录音的按钮', async () => {
  installMicrophone(true);
  mockDeferredTranscribe = true;
  const { result } = renderHook(() => usePetVoiceInput());
  await act(async () => {
    await result.current.startRecording();
  });
  act(() => {
    result.current.stopAndTranscribe();
  });
  expect(result.current.transcribing).toBe(true);
  // info 转写未完成时开始新录音
  await act(async () => {
    await result.current.startRecording();
  });
  expect(result.current.recording).toBe(true);
  // info 旧转写此刻才完成
  await act(async () => {
    mockResolveTranscribe?.({ data: { text: 'hello' } });
    await Promise.resolve();
  });
  await flushTranscribe();
  act(() => {
    jest.advanceTimersByTime(MIC_VISIBLE_DELAY_MS);
  });
  expect(result.current.micVisible).toBe(true);
});

it('无音频数据时停止录音仍启动 5s 隐藏', async () => {
  installMicrophone(true);
  MediaRecorderStub.emitData = false;
  const { result } = renderHook(() => usePetVoiceInput());
  await act(async () => {
    await result.current.startRecording();
  });
  act(() => {
    result.current.stopAndTranscribe();
  });
  expect(result.current.micVisible).toBe(true);
  act(() => {
    jest.advanceTimersByTime(MIC_VISIBLE_DELAY_MS);
  });
  expect(result.current.micVisible).toBe(false);
});
