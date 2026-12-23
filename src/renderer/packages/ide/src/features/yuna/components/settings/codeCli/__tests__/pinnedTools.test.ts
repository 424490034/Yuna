// info 设置面板侧快捷固定与深链工具测试（与独立页面共用存储键）

import {
  PINNED_TOOLS_STORAGE_KEY,
  readPinnedTools,
  readToolIdFromUrl,
  togglePinnedTool,
  toolBodyDomId,
  writePinnedTools,
} from '../../../../../../../../agent-chat/src/components/settings/codeCli/pinnedTools';
import { readLocal, resetLocalStoreForTests } from '../../../../../../../../agent-chat/src/utils/localStore';

// info 重建 window.location（只覆盖用例关心的字段）
function setLocation(search: string, hash: string): void {
  Object.defineProperty(window, 'location', {
    value: { search, hash },
    writable: true,
    configurable: true,
  });
}

describe('设置面板快捷固定', () => {
  beforeEach(() => {
    resetLocalStoreForTests();
  });

  it('写入遵循共享存储键并去重', () => {
    writePinnedTools(['pi', 'pi', 'hermes']);
    expect(readLocal(PINNED_TOOLS_STORAGE_KEY)).toEqual(['pi', 'hermes']);
    expect(readPinnedTools()).toEqual(['pi', 'hermes']);
  });

  it('切换固定状态', () => {
    expect(togglePinnedTool(['pi'], 'pi')).toEqual([]);
    expect(togglePinnedTool([], 'pi')).toEqual(['pi']);
  });

  it('深链读取兼容 search 与 hash 段', () => {
    setLocation('?tool=claude-code', '');
    expect(readToolIdFromUrl()).toBe('claude-code');
    setLocation('', '#/settings?tool=pi');
    expect(readToolIdFromUrl()).toBe('pi');
    setLocation('', '');
    expect(readToolIdFromUrl()).toBe('');
  });

  it('折叠体 DOM id 与折叠项实现一致（非法字符转连字符）', () => {
    expect(toolBodyDomId('claude-code')).toBe('codecli-tool-body-claude-code');
    expect(toolBodyDomId('my.tool/x')).toBe('codecli-tool-body-my-tool-x');
  });
});
