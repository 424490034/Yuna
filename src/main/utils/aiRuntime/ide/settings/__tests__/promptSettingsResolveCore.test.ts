// info prompt 上下文设置读取单测：全局快照归一 + 异常降级
import { resolvePromptContextSettings } from '../promptSettingsResolveCore';

let mockSnapshot: unknown = undefined;

jest.mock('../../chat/ideYunaSettingsStore', () => ({
  getIdeYunaSettingsStore: () => ({
    get: () => mockSnapshot,
  }),
}));

describe('resolvePromptContextSettings', () => {
  beforeEach(() => {
    mockSnapshot = undefined;
  });

  it('读取并归一两个设置域', () => {
    mockSnapshot = {
      contextFiles: { extra: ['docs/a.md', 'docs/a.md', '/abs.md'] },
      workspace: { additionalDirectories: ['  D:/extra  ', 'D:/extra'] },
    };
    expect(resolvePromptContextSettings()).toEqual({
      contextFilesExtra: ['docs/a.md'],
      additionalDirectories: ['D:/extra'],
    });
  });

  it('快照缺失返回空数组', () => {
    expect(resolvePromptContextSettings()).toEqual({
      contextFilesExtra: [],
      additionalDirectories: [],
    });
  });

  it('异常快照降级为空', () => {
    mockSnapshot = 'not-an-object';
    expect(resolvePromptContextSettings()).toEqual({
      contextFilesExtra: [],
      additionalDirectories: [],
    });
  });
});
