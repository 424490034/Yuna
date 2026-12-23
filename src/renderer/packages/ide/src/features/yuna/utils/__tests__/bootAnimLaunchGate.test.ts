// info 开机动画启动闸门测试：仅主进程放行的首个 IDE 窗口播放，同窗口刷新不重播

import { shouldPlayBootAnimationOnLaunch } from '../../../../../../agent-chat/src/utils/bootAnimRunner';

/** 模拟窗口 URL 查询串 */
const setSearch = (search: string): void => {
  window.history.replaceState({}, '', `/packages/ide/ide.html${search}`);
};

describe('shouldPlayBootAnimationOnLaunch', () => {
  beforeEach(() => {
    window.sessionStorage.clear();
    setSearch('');
  });

  it('URL 无放行参数时不播放', () => {
    setSearch('?yunaWinId=2');
    expect(shouldPlayBootAnimationOnLaunch()).toBe(false);
  });

  it('URL 携带 bootAnim=0 时不播放（后续新开的窗口）', () => {
    setSearch('?bootAnim=0&surface=editor');
    expect(shouldPlayBootAnimationOnLaunch()).toBe(false);
  });

  it('URL 携带 bootAnim=1 时播放一次', () => {
    setSearch('?bootAnim=1');
    expect(shouldPlayBootAnimationOnLaunch()).toBe(true);
  });

  it('同一窗口刷新后不再重复播放', () => {
    setSearch('?bootAnim=1');
    expect(shouldPlayBootAnimationOnLaunch()).toBe(true);
    expect(shouldPlayBootAnimationOnLaunch()).toBe(false);
  });
});