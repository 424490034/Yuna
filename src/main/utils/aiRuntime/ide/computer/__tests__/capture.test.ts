/**
 * @jest-environment node
 */
// info 截图用例：尺寸/坐标帧一致、多显示器选择、锁屏提示与失败不伪造成功

import { captureDesktop, probeCapturePermission } from '../capture';
import { parseDisplays } from '../coordinates';
import type { PowerShellResult, PowerShellRunner } from '../powershell';

/** 主显示器 */
const PRIMARY = {
  device: '\\\\.\\DISPLAY1',
  primary: true,
  x: 0,
  y: 0,
  width: 1920,
  height: 1080,
  workX: 0,
  workY: 0,
  workWidth: 1920,
  workHeight: 1040,
  scaleFactor: 1,
};

/** 副显示器 */
const SECONDARY = {
  device: '\\\\.\\DISPLAY2',
  primary: false,
  x: 1920,
  y: 0,
  width: 1280,
  height: 720,
  workX: 1920,
  workY: 0,
  workWidth: 1280,
  workHeight: 680,
  scaleFactor: 1,
};

/** 构造 PowerShell 结果 */
function resultOf(value: unknown): PowerShellResult {
  return {
    stdout: JSON.stringify(value),
    stderr: '',
    exitCode: 0,
    timedOut: false,
  };
}

/** 按脚本标记回放的 runner */
function runnerOf(handlers: {
  session?: unknown;
  capture?: unknown;
  probe?: unknown;
}): PowerShellRunner {
  return {
    run: jest.fn(async (script: string) => {
      if (script.includes('yuna-capture-probe')) {
        return resultOf(handlers.probe ?? { ok: true, width: 16, height: 16 });
      }
      if (script.includes('yuna-capture')) {
        return resultOf(
          handlers.capture ?? {
            ok: true,
            path: 'C:\\Temp\\shot.png',
            width: 1920,
            height: 1080,
          },
        );
      }
      return resultOf(
        handlers.session ?? {
          ok: true,
          sessionId: 1,
          connectState: 0,
          desktopName: 'Default',
          desktopError: 0,
          foregroundHandle: 1,
          visibleWindowCount: 5,
        },
      );
    }),
  };
}

describe('captureDesktop', () => {
  const displays = parseDisplays([PRIMARY, SECONDARY]);

  it('整屏截图尺寸与坐标帧一致', async () => {
    const capture = await captureDesktop(
      { runner: runnerOf({}), displays },
      { outputPath: 'C:\\Temp\\shot.png' },
    );

    expect(capture).toMatchObject({
      displayId: '\\\\.\\DISPLAY1',
      width: 1920,
      height: 1080,
      coordinateWidth: 1920,
      coordinateHeight: 1080,
      region: null,
      notice: null,
    });
    expect(capture.screenState.screenLocked).toBe(false);
  });

  it('区域截图保留整屏坐标帧', async () => {
    const capture = await captureDesktop(
      {
        runner: runnerOf({
          capture: { ok: true, path: 'C:\\Temp\\region.png', width: 300, height: 200 },
        }),
        displays,
      },
      {
        outputPath: 'C:\\Temp\\region.png',
        region: { x: 100, y: 50, width: 300, height: 200 },
      },
    );

    expect(capture.width).toBe(300);
    expect(capture.height).toBe(200);
    expect(capture.coordinateWidth).toBe(1920);
    expect(capture.region).toEqual({ x: 100, y: 50, width: 300, height: 200 });
  });

  it('显式选择副显示器时使用其坐标与尺寸', async () => {
    const capture = await captureDesktop(
      {
        runner: runnerOf({
          capture: { ok: true, path: 'C:\\Temp\\b.png', width: 1280, height: 720 },
        }),
        displays,
      },
      { displayId: '\\\\.\\DISPLAY2', outputPath: 'C:\\Temp\\b.png' },
    );

    expect(capture.displayId).toBe('\\\\.\\DISPLAY2');
    expect(capture.coordinateWidth).toBe(1280);
  });

  it('锁屏时截图成功也要附明确提示', async () => {
    const capture = await captureDesktop(
      {
        runner: runnerOf({
          session: {
            ok: true,
            sessionId: 1,
            connectState: 0,
            desktopName: 'Winlogon',
            desktopError: 0,
            foregroundHandle: 0,
            visibleWindowCount: 0,
          },
        }),
        displays,
      },
      { outputPath: 'C:\\Temp\\shot.png' },
    );

    expect(capture.screenState.screenLocked).toBe(true);
    expect(capture.notice).toContain('锁定');
  });

  it('截图脚本失败时明确报错而不是返回空图', async () => {
    await expect(
      captureDesktop(
        {
          runner: runnerOf({
            capture: { ok: false, code: 'CAPTURE_FAILED', message: '句柄无效' },
          }),
          displays,
        },
        { outputPath: 'C:\\Temp\\shot.png' },
      ),
    ).rejects.toMatchObject({ code: 'CAPTURE_FAILED' });
  });

  it('区域越界与显示器不存在时均明确拒绝', async () => {
    await expect(
      captureDesktop(
        { runner: runnerOf({}), displays },
        {
          outputPath: 'C:\\Temp\\shot.png',
          region: { x: 1900, y: 0, width: 100, height: 100 },
        },
      ),
    ).rejects.toMatchObject({ code: 'INVALID_ARGUMENT' });

    await expect(
      captureDesktop(
        { runner: runnerOf({}), displays },
        { displayId: '\\\\.\\DISPLAY9', outputPath: 'C:\\Temp\\shot.png' },
      ),
    ).rejects.toMatchObject({ code: 'DISPLAY_NOT_FOUND' });
  });
});

describe('probeCapturePermission', () => {
  it('真实小图捕获成功视为已授权', async () => {
    await expect(probeCapturePermission(runnerOf({}))).resolves.toBe('granted');
  });

  it('GDI 捕获失败视为拒绝', async () => {
    await expect(
      probeCapturePermission(
        runnerOf({
          probe: { ok: false, code: 'CAPTURE_FAILED', message: '拒绝访问' },
        }),
      ),
    ).resolves.toBe('denied');
  });

  it('PowerShell 不可用时视为不可用', async () => {
    const runner: PowerShellRunner = {
      run: jest.fn(async () => {
        throw new Error('spawn 失败');
      }),
    };
    await expect(probeCapturePermission(runner)).resolves.toBe('unavailable');
  });
});
