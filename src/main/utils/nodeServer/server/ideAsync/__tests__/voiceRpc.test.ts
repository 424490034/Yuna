import { systemTtsHost } from '../../../../aiRuntime/ide/voice/systemTtsHost';
import ideVoiceSpeak, { ideVoiceStop } from '../voiceRpc';

jest.mock('../../../../aiRuntime/ide/voice/systemTtsHost', () => ({
  systemTtsHost: {
    speak: jest.fn(),
    stop: jest.fn(),
  },
}));

/** 朗读宿主替身 */
const speakMock = jest.mocked(systemTtsHost.speak);
const stopMock = jest.mocked(systemTtsHost.stop);

/** 构造路由处理入参（仅保留请求体） */
function buildProps(body: unknown): Parameters<typeof ideVoiceSpeak>[0] {
  return { requestBody: { body } } as unknown as Parameters<typeof ideVoiceSpeak>[0];
}

beforeEach(() => {
  jest.clearAllMocks();
});

describe('朗读接口 · speak', () => {
  it('文本为空或仅空白时拒绝受理', async () => {
    await expect(ideVoiceSpeak(buildProps({ text: '' }))).resolves.toEqual({
      ok: false,
      error: 'empty-text',
    });
    await expect(ideVoiceSpeak(buildProps({ text: '   ' }))).resolves.toEqual({
      ok: false,
      error: 'empty-text',
    });
    await expect(ideVoiceSpeak(buildProps({}))).resolves.toEqual({
      ok: false,
      error: 'empty-text',
    });
    expect(speakMock).not.toHaveBeenCalled();
  });

  it('正常文本去空白后入队并立即返回成功', async () => {
    speakMock.mockResolvedValue(undefined);

    const result = await ideVoiceSpeak(buildProps({ text: '  你好，世界  ' }));

    expect(result).toEqual({ ok: true });
    expect(speakMock).toHaveBeenCalledTimes(1);
    expect(speakMock).toHaveBeenCalledWith('你好，世界', 0);
  });

  it('入队异常时返回失败原因', async () => {
    speakMock.mockImplementation(() => {
      throw new Error('朗读通道不可用');
    });

    const result = await ideVoiceSpeak(buildProps({ text: '测试' }));

    expect(result).toEqual({ ok: false, error: '朗读通道不可用' });
  });
});

describe('朗读接口 · stop', () => {
  it('调用宿主停止并返回成功', async () => {
    const result = await ideVoiceStop();

    expect(result).toEqual({ ok: true });
    expect(stopMock).toHaveBeenCalledTimes(1);
  });
});
