/**
 * @jest-environment node
 */
// info 启动恢复参数消费测试：参数解析、非法路径拒绝、有效路径触发恢复、无参数不恢复

import os from 'node:os';
import path from 'node:path';

import {
  PANEL_RESUME_LAUNCH_PREFIX,
  consumePanelResumeLaunch,
  isResumePathWithinRoots,
  parsePanelResumeLaunchArg,
  type PanelResumeLaunchLog,
} from '../resumeLaunch';

/** 测试根目录 */
const HOME = os.tmpdir();

/** 允许根目录 */
const ROOTS = [HOME];

/** 有效会话文件路径 */
const VALID_PATH = path.join(HOME, 'sessions', 'thread-1.jsonl');

/** 构造恢复参数 */
function resumeArg(value: string): string {
  return PANEL_RESUME_LAUNCH_PREFIX + value;
}

/** 记录日志的测试适配器 */
function createLog(): { log: PanelResumeLaunchLog; info: string[]; error: string[] } {
  const info: string[] = [];
  const error: string[] = [];
  return {
    info,
    error,
    log: {
      info: (message) => info.push(message),
      error: (message) => error.push(message),
    },
  };
}

describe('启动恢复参数解析', () => {
  it('解析有效参数并保留规范化绝对路径', () => {
    const parsed = parsePanelResumeLaunchArg([resumeArg(VALID_PATH)], {
      home: HOME,
      roots: ROOTS,
    });
    expect(parsed).toMatchObject({ present: true, path: path.normalize(VALID_PATH) });
  });

  it('无参数时标识为未携带', () => {
    expect(parsePanelResumeLaunchArg([], { home: HOME, roots: ROOTS })).toEqual({ present: false });
  });

  it('拒绝空值、相对路径、URL、控制字符、穿越与非预期目录', () => {
    const outside = path.join(path.parse(HOME).root, 'outside', 'a.jsonl');
    const cases = [
      resumeArg(''),
      resumeArg('sessions/a.jsonl'),
      resumeArg('file:///sessions/a.jsonl'),
      resumeArg('bad\u0000path'),
      resumeArg(path.join(HOME, '..', 'secret.jsonl')),
      resumeArg(outside),
    ];
    for (const value of cases) {
      const parsed = parsePanelResumeLaunchArg([value], { home: HOME, roots: ROOTS });
      expect(parsed.present).toBe(true);
      expect(parsed.path).toBeUndefined();
      expect(parsed.reason).toBeTruthy();
    }
  });

  it('根目录判断拒绝越界路径', () => {
    const outside = path.join(path.parse(HOME).root, 'outside');
    expect(isResumePathWithinRoots(VALID_PATH, ROOTS)).toBe(true);
    expect(isResumePathWithinRoots(outside, ROOTS)).toBe(false);
  });
});

describe('启动恢复参数消费', () => {
  it('无参数时不触发恢复', async () => {
    const restore = jest.fn(async () => undefined);
    const result = await consumePanelResumeLaunch({ argv: [], restore });
    expect(result.status).toBe('none');
    expect(restore).not.toHaveBeenCalled();
  });

  it('有效参数在启动前调用恢复且日志不含路径', async () => {
    const restore = jest.fn(async () => undefined);
    const { log, info } = createLog();
    const result = await consumePanelResumeLaunch({
      argv: [resumeArg(VALID_PATH)],
      options: { home: HOME, roots: ROOTS },
      restore,
      log,
    });
    expect(restore).toHaveBeenCalledWith(path.normalize(VALID_PATH));
    expect(result.status).toBe('resumed');
    expect(info.length).toBeGreaterThan(0);
    expect(info.join('\n')).not.toContain(VALID_PATH);
  });

  it('非法参数失败且不触发恢复，日志不泄露路径', async () => {
    const restore = jest.fn(async () => undefined);
    const { log, error } = createLog();
    const result = await consumePanelResumeLaunch({
      argv: [resumeArg('relative/secret.jsonl')],
      options: { home: HOME, roots: ROOTS },
      restore,
      log,
    });
    expect(result.status).toBe('invalid');
    expect(restore).not.toHaveBeenCalled();
    expect(error.length).toBeGreaterThan(0);
    expect(error.join('\n')).not.toContain('secret.jsonl');
  });

  it('提供历史列表时按既有恢复逻辑选择会话', async () => {
    const sessions = [
      {
        path: VALID_PATH,
        id: 'thread-1',
        cwd: HOME,
        title: null,
        prompt: '',
        modified: Date.now(),
      },
    ];
    const restore = jest.fn(async () => undefined);
    const result = await consumePanelResumeLaunch({
      argv: [resumeArg(VALID_PATH)],
      options: { home: HOME, roots: ROOTS, sessions, now: Date.now() },
      restore,
    });
    expect(result.status).toBe('resumed');
    expect(restore).toHaveBeenCalledWith(VALID_PATH);
  });

  it('历史列表未命中时回退且不触发恢复', async () => {
    const restore = jest.fn(async () => undefined);
    const result = await consumePanelResumeLaunch({
      argv: [resumeArg(VALID_PATH)],
      options: { home: HOME, roots: ROOTS, sessions: [], now: Date.now() },
      restore,
    });
    expect(result.status).toBe('fallback');
    expect(restore).not.toHaveBeenCalled();
  });
});
