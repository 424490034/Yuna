// info eval 写入追踪环境测试：钩子落盘与子进程环境注入
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

import {
  EVAL_TOUCH_LOG_ENV,
  EVAL_TOUCH_SYNC_ENV,
  buildEvalTouchEnv,
  prepareEvalTouch,
  stageEvalTouchHook,
} from '../evalTouchHookEnv';

describe('evalTouchHookEnv', () => {
  let baseDir = '';

  beforeEach(() => {
    baseDir = fs.mkdtempSync(path.join(os.tmpdir(), 'yuna-touch-'));
  });

  afterEach(() => {
    fs.rmSync(baseDir, { recursive: true, force: true });
  });

  it('落盘钩子文件并复用同内容目录', () => {
    const dir = stageEvalTouchHook(baseDir);
    for (const name of ['sitecustomize.py', '_yuna_pyhook.py', '_yuna_preload.cjs', '_yuna_touch.cjs']) {
      expect(fs.existsSync(path.join(dir, name))).toBe(true);
    }
    expect(stageEvalTouchHook(baseDir)).toBe(dir);
  });

  it('注入 PYTHONPATH/NODE_OPTIONS/BUN_OPTIONS 与日志变量', () => {
    const dir = stageEvalTouchHook(baseDir);
    const logFile = path.join(baseDir, 'logs', 'cell.jsonl');
    const env = buildEvalTouchEnv(dir, logFile, {
      PYTHONPATH: path.join(baseDir, 'user'),
      NODE_OPTIONS: '--max-old-space-size=512',
    });
    expect(env.PYTHONPATH?.split(path.delimiter)[0]).toBe(dir);
    expect(env.PYTHONPATH).toContain(path.join(baseDir, 'user'));
    expect(env.NODE_OPTIONS).toContain('--require');
    expect(env.NODE_OPTIONS).toContain('--max-old-space-size=512');
    expect(env.BUN_OPTIONS).toContain('--preload=');
    expect(env[EVAL_TOUCH_LOG_ENV]).toBe(logFile);
    expect(env[EVAL_TOUCH_SYNC_ENV]).toBe('1');
  });

  it('重复注入不叠加预载', () => {
    const dir = stageEvalTouchHook(baseDir);
    const first = buildEvalTouchEnv(dir, 'log.jsonl', {});
    const second = buildEvalTouchEnv(dir, 'log.jsonl', first);
    expect(second.NODE_OPTIONS).toBe(first.NODE_OPTIONS);
    expect(second.PYTHONPATH).toBe(first.PYTHONPATH);
  });

  it('prepareEvalTouch 创建日志目录', () => {
    const logFile = path.join(baseDir, 'logs', 'cell.jsonl');
    const touch = prepareEvalTouch(baseDir, logFile);
    expect(touch.logFile).toBe(logFile);
    expect(fs.existsSync(path.dirname(logFile))).toBe(true);
    expect(fs.existsSync(path.join(touch.hookDir, 'sitecustomize.py'))).toBe(true);
  });
});
