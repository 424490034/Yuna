/**
 * 本地语音模型读写测试：只读写 voice 域模型字段，不切换运行时引擎。
 */
import {
  persistLocalSttModel,
  persistLocalTtsModel,
  readLocalVoiceModelSelection,
} from '../../../../../../agent-chat/src/utils/ttsEngineSettings';

/** 构造 shell 替身（invoke 结果按 action 配置） */
function makeShell(getResult?: unknown) {
  const invoke = jest.fn(async (action: string) => {
    if (action === 'settings:get') {
      return getResult;
    }
    return undefined;
  });
  return { invoke } as unknown as NonNullable<Window['yunaShell']> & { invoke: jest.Mock };
}

describe('ttsEngineSettings 本地模型读写', () => {
  it('读取本地识别档位与合成模型（忽略运行时引擎）', async () => {
    const shell = makeShell({
      voice: { ttsEngine: 'edge', sttLocalModel: 'small', localTtsModel: 'kokoro' },
    });
    await expect(readLocalVoiceModelSelection(shell)).resolves.toEqual({
      sttLocalModel: 'small',
      localTtsModel: 'kokoro',
    });
  });

  it('保存识别档位只写 sttLocalModel', async () => {
    const shell = makeShell();
    await persistLocalSttModel(shell, 'small');
    expect(shell.invoke).toHaveBeenCalledWith('settings:set', {
      voice: { sttLocalModel: 'small' },
    });
  });

  it('保存合成模型只写 localTtsModel，不切换 ttsEngine', async () => {
    const shell = makeShell();
    await persistLocalTtsModel(shell, 'piper-zh');
    const [, patch] = shell.invoke.mock.calls[0] as [string, { voice: Record<string, unknown> }];
    expect(patch).toEqual({ voice: { localTtsModel: 'piper-zh' } });
    expect(patch.voice).not.toHaveProperty('ttsEngine');
  });
});
