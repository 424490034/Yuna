/** 独立终端窗口打开参数与复用刷新判定单测 */
import {
  buildTerminalWindowExtraParams,
  resolveTerminalFocusPushRoot,
} from '../yunaTerminalWindowSeed';

describe('buildTerminalWindowExtraParams', () => {
  it('携带终端窗口标记、起始页标记与调用方工作区根', () => {
    expect(buildTerminalWindowExtraParams('D:\\work\\proj', true)).toEqual({
      terminalWindow: '1',
      startPage: '1',
      projectPath: 'D:\\work\\proj',
    });
  });

  it('调用方无工作区根时不写入 projectPath（不回落全局快照）', () => {
    const params = buildTerminalWindowExtraParams(null, false);

    expect(params).toEqual({ terminalWindow: '1' });
    expect('projectPath' in params).toBe(false);
    expect('startPage' in params).toBe(false);
  });
});

describe('resolveTerminalFocusPushRoot', () => {
  it('复用命中且有根时返回需推送的工作区根', () => {
    expect(resolveTerminalFocusPushRoot('focused', 'D:\\work\\proj')).toBe('D:\\work\\proj');
  });

  it('新建窗口时不推送（打开参数已随 URL 生效）', () => {
    expect(resolveTerminalFocusPushRoot('created', 'D:\\work\\proj')).toBeNull();
  });

  it('复用命中但调用方无根时不推送', () => {
    expect(resolveTerminalFocusPushRoot('focused', null)).toBeNull();
    expect(resolveTerminalFocusPushRoot('focused', '')).toBeNull();
  });
});
