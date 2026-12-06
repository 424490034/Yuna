// info prompt 上下文设置读取单测：全局快照归一 + 工作区覆盖 + 异常降级
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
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

  it('工作区项目层覆盖全局：extra 替换、dirs 追加去重', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'yuna-prompt-settings-'));
    try {
      fs.mkdirSync(path.join(root, '.yuna'), { recursive: true });
      fs.writeFileSync(
        path.join(root, '.yuna', 'settings.json'),
        JSON.stringify({
          settings: {
            'contextFiles.extra': ['project/rule.md'],
            'workspace.additionalDirectories': ['D:/ws-extra', 'D:/extra'],
          },
        }),
        'utf8',
      );
      mockSnapshot = {
        contextFiles: { extra: ['global/rule.md'] },
        workspace: { additionalDirectories: ['D:/extra'] },
      };
      expect(resolvePromptContextSettings(root)).toEqual({
        contextFilesExtra: ['project/rule.md'],
        additionalDirectories: ['D:/extra', 'D:/ws-extra'],
      });
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it('工作区无覆盖时沿用全局', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'yuna-prompt-settings-'));
    try {
      mockSnapshot = {
        contextFiles: { extra: ['global/rule.md'] },
        workspace: { additionalDirectories: ['D:/extra'] },
      };
      expect(resolvePromptContextSettings(root)).toEqual({
        contextFilesExtra: ['global/rule.md'],
        additionalDirectories: ['D:/extra'],
      });
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });
});
