/**
 * @jest-environment node
 */
// info 真实桌面输入验收（默认跳过，YUAN_OMP_DESKTOP_INPUT_ACCEPT=1 启用）
// info 覆盖：真实点击聚焦输入框、Unicode 文本注入、坐标与窗口物理像素一致、worker 正常关闭

import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { encodePowerShellCommand } from '../powershell';
import { DesktopInputController } from '../input';
import { killProcessTree } from '../inputWorkerProcess';

jest.setTimeout(90_000);

/** 环境未开启时整组跳过（常驻 CI 不操作真实桌面） */
const maybe =
  process.env.YUAN_OMP_DESKTOP_INPUT_ACCEPT === '1' ? describe : describe.skip;

/** 输入标记 */
const MARKER = 'OMPINPUT7412';

/** 等待（毫秒） */
function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** 轮询文件内容 */
async function waitForFile(
  file: string,
  predicate: (text: string) => boolean,
  timeoutMs: number,
): Promise<string | null> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (existsSync(file)) {
      const text = readFileSync(file, 'utf8');
      if (predicate(text)) {
        return text;
      }
    }
    await sleep(150);
  }
  return null;
}

/** 验收窗体脚本：顶层窗口内放一个文本框，写出屏幕物理矩形并回写输入内容 */
function harnessScript(rectPath: string, outputPath: string): string {
  return `$ProgressPreference = 'SilentlyContinue'
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
Add-Type @"
using System;
using System.Runtime.InteropServices;
public static class YunaAcceptDpi {
  [DllImport("user32.dll", SetLastError = true)]
  public static extern bool SetProcessDpiAwarenessContext(IntPtr value);
}
"@
[void][YunaAcceptDpi]::SetProcessDpiAwarenessContext([IntPtr](-4))
$form = New-Object System.Windows.Forms.Form
$form.Text = 'OMP Input Accept'
$form.StartPosition = 'Manual'
$form.Location = New-Object System.Drawing.Point(120, 120)
$form.Size = New-Object System.Drawing.Size(460, 200)
$form.TopMost = $true
$box = New-Object System.Windows.Forms.TextBox
$box.Location = New-Object System.Drawing.Point(24, 24)
$box.Size = New-Object System.Drawing.Size(380, 32)
$box.Font = New-Object System.Drawing.Font('Segoe UI', 14)
$box.Add_TextChanged({ [IO.File]::WriteAllText('${outputPath.replace(/\\/g, '\\\\')}', $box.Text) })
$form.Controls.Add($box)
$timer = New-Object System.Windows.Forms.Timer
$timer.Interval = 300
$timer.Add_Tick({
  $origin = $box.PointToScreen([System.Drawing.Point]::new(0, 0))
  $payload = [ordered]@{ x = $origin.X; y = $origin.Y; width = $box.Width; height = $box.Height }
  [IO.File]::WriteAllText('${rectPath.replace(/\\/g, '\\\\')}', ($payload | ConvertTo-Json -Compress))
  $timer.Stop()
})
$form.Add_Shown({ $form.Activate(); $box.Focus(); $timer.Start() })
[void]$form.ShowDialog()
`;
}

maybe('真实桌面输入验收', () => {
  const dir = mkdtempSync(join(tmpdir(), 'omp-input-accept-'));
  const rectPath = join(dir, 'rect.json');
  const outputPath = join(dir, 'output.txt');
  /** 验收窗体进程 */
  let harness: ChildProcess | null = null;

  afterAll(async () => {
    const child = harness;
    if (child) {
      try {
        child.kill();
      } catch {
        // info 窗体可能已退出
      }
      // info 等待窗体进程退出，超时再按进程树强制清理，避免遗留句柄挂住 jest
      await new Promise<void>((resolve) => {
        let settled = false;
        const done = (): void => {
          if (settled) return;
          settled = true;
          resolve();
        };
        child.once('exit', done);
        setTimeout(done, 2_000).unref?.();
      });
      await killProcessTree(child.pid).catch(() => undefined);
    }
    rmSync(dir, { recursive: true, force: true });
  });

  it('点击聚焦后注入 Unicode 文本，读回内容一致', async () => {
    harness = spawn(
      'powershell.exe',
      [
        '-NoLogo',
        '-NoProfile',
        '-NonInteractive',
        '-STA',
        '-ExecutionPolicy',
        'Bypass',
        '-EncodedCommand',
        encodePowerShellCommand(harnessScript(rectPath, outputPath)),
      ],
      // info windowsHide=true 会让窗体首个窗口按隐藏状态创建，验收窗体必须可见
      { windowsHide: false, stdio: 'ignore' },
    );
    const rectText = await waitForFile(
      rectPath,
      (text) => text.includes('"width"'),
      20_000,
    );
    expect(rectText).not.toBeNull();
    const rect = JSON.parse(rectText ?? '{}') as {
      x: number;
      y: number;
      width: number;
      height: number;
    };
    expect(rect.width).toBeGreaterThan(0);
    expect(rect.height).toBeGreaterThan(0);

    const controller = new DesktopInputController({
      supervisor: { requestTimeoutMs: 20_000, stopTimeoutMs: 2_000 },
    });
    try {
      await controller.execute({
        action: {
          kind: 'click',
          x: Math.round(rect.x + rect.width / 2),
          y: Math.round(rect.y + rect.height / 2),
        },
        readOnlyMode: false,
        interactiveUi: true,
      });
      await controller.execute({
        action: { kind: 'type', text: MARKER },
        readOnlyMode: false,
        interactiveUi: true,
      });
      const output = await waitForFile(
        outputPath,
        (text) => text.includes(MARKER),
        10_000,
      );
      expect(output).toContain(MARKER);
    } finally {
      await controller.close();
    }
  });
});
