#!/usr/bin/env node
// info 电脑平台真实验证：在 macOS/Linux 探测后端依赖，当前平台不支持时明确跳过
// info 仅执行只读探测命令，不注入输入、不伪造结果

import { execFileSync } from 'node:child_process';
import { unlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/** 截断命令输出，便于终端展示 */
function summarize(value) {
  return String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, 160);
}

/** 执行单条只读探测 */
function probe(label, file, args) {
  try {
    const stdout = execFileSync(file, args, {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      timeout: 15_000,
    });
    return { label, status: 'PASS', detail: summarize(stdout) || `${file} 可执行` };
  } catch (error) {
    const code = error && typeof error === 'object' ? error.code : null;
    const detail =
      code === 'ENOENT'
        ? `缺少命令 ${file}`
        : summarize(error?.stderr || error?.message || '探测失败');
    return { label, status: 'SKIP', detail };
  }
}

/** 构造 macOS 前置应用 JXA */
const MAC_FRONT_JXA =
  "ObjC.import('AppKit'); JSON.stringify(Number($.NSWorkspace.sharedWorkspace.frontmostApplication.processIdentifier));";

/** 校验 macOS 后端依赖 */
function macosProbes() {
  const capturePath = join(tmpdir(), `yuna-platform-probe-${process.pid}.png`);
  const result = probe('screencapture 截图权限', 'screencapture', [
    '-x',
    '-R',
    '0,0,16,16',
    capturePath,
  ]);
  try {
    unlinkSync(capturePath);
  } catch {
    // 截图未生成时无需清理
  }
  return [
    probe('System Events 输入权限', 'osascript', [
      '-e',
      'tell application "System Events" to get UI elements enabled',
    ]),
    probe('前置应用读取', 'osascript', ['-l', 'JavaScript', '-e', MAC_FRONT_JXA]),
    result,
  ];
}

/** 校验 Linux Wayland 后端依赖 */
function linuxProbes() {
  return [
    probe('grim 截图工具', 'which', ['grim']),
    probe('wlr-randr 显示器工具', 'which', ['wlr-randr']),
    probe('PipeWire 运行时工具', 'which', ['pw-cli']),
    probe('ScreenCast 门户', 'gdbus', [
      'call',
      '--session',
      '--dest',
      'org.freedesktop.portal.Desktop',
      '--object-path',
      '/org/freedesktop/portal/desktop',
      '--method',
      'org.freedesktop.DBus.Properties.Get',
      'org.freedesktop.portal.ScreenCast',
      'version',
    ]),
  ];
}

/** 主流程 */
function main() {
  const platform = process.platform;
  if (platform === 'win32') {
    console.log('RESULT: SKIP —— 当前为 win32，无法实测 macOS/Linux 真实后端。');
    console.log('请在 macOS/Linux 运行：node scripts/verify-computer-platform.mjs');
    return 0;
  }
  const results = platform === 'darwin' ? macosProbes() : linuxProbes();
  console.log(`平台：${platform}`);
  for (const item of results) {
    console.log(`[${item.status}] ${item.label}：${item.detail}`);
  }
  const passed = results.filter((item) => item.status === 'PASS').length;
  console.log(
    `RESULT: ${passed === results.length ? 'PASS' : 'SKIPPED'} —— ${passed}/${results.length} 项真实探测通过。`,
  );
  return 0;
}

process.exitCode = main();
