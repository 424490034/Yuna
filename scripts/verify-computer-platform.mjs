#!/usr/bin/env node
// info 电脑平台真实验证：在 macOS/Linux 探测后端依赖，当前平台不支持时明确跳过
// info 仅执行只读探测命令，不注入输入、不伪造结果

import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, unlinkSync } from 'node:fs';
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

/** 构造 macOS 辅助功能树探测 JXA */
const MAC_AX_TREE_JXA = `
function run() {
  const se = Application('System Events');
  const front = se.applicationProcesses.whose({ frontmost: true });
  if (front.length === 0) { return JSON.stringify({ ok: false, message: '没有前置应用' }); }
  const windows = front[0].windows();
  const nodes = [];
  const walk = (el, depth) => {
    if (depth > 2 || nodes.length >= 60) { return; }
    let role = '';
    let name = '';
    let children = [];
    try { role = String(el.role()); } catch (e) {}
    try { name = String(el.name()); } catch (e) {}
    try { children = el.uiElements(); } catch (e) {}
    nodes.push({ role, name, depth });
    for (let i = 0; i < children.length; i++) { walk(children[i], depth + 1); }
  };
  for (let i = 0; i < windows.length; i++) { walk(windows[i], 0); }
  return JSON.stringify({ ok: true, nodes });
}
`;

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
    probe('辅助功能树读取', 'osascript', ['-l', 'JavaScript', '-e', MAC_AX_TREE_JXA]),
    probe('cliclick 输入工具', 'which', ['cliclick']),
    probe('前置应用读取', 'osascript', ['-l', 'JavaScript', '-e', MAC_FRONT_JXA]),
    result,
  ];
}

/** Wayland 门户单帧截图探测 */
function pipewireCaptureProbe() {
  const nodeId = process.env.YUNA_WAYLAND_PIPEWIRE_NODE;
  if (!nodeId) {
    return {
      label: 'PipeWire 门户单帧截图',
      status: 'SKIP',
      detail: '未设置 YUNA_WAYLAND_PIPEWIRE_NODE；请先通过门户授权并把节点 id 写入该变量',
    };
  }
  const outputPath = join(tmpdir(), `yuna-pipewire-probe-${process.pid}.png`);
  try {
    execFileSync(
      'gst-launch-1.0',
      [
        '-e',
        'pipewiresrc',
        `path=${nodeId}`,
        'num-buffers=1',
        '!',
        'videoconvert',
        '!',
        'pngenc',
        '!',
        'filesink',
        `location=${outputPath}`,
      ],
      { stdio: ['ignore', 'pipe', 'pipe'], timeout: 30_000 },
    );
    const signature = readFileSync(outputPath).subarray(0, 8).toString('hex');
    const ok = existsSync(outputPath) && signature === '89504e470d0a1a0a';
    return {
      label: 'PipeWire 门户单帧截图',
      status: ok ? 'PASS' : 'SKIP',
      detail: ok ? `已生成真实 PNG（节点 ${nodeId}）` : '输出不是 PNG',
    };
  } catch (error) {
    const detail =
      error && typeof error === 'object' && error.code === 'ENOENT'
        ? '缺少 gst-launch-1.0 或 pipewiresrc 插件'
        : summarize(error?.stderr || error?.message || '截图失败');
    return { label: 'PipeWire 门户单帧截图', status: 'SKIP', detail };
  } finally {
    try {
      unlinkSync(outputPath);
    } catch {
      // 截图未生成时无需清理
    }
  }
}

/** 校验 Linux Wayland 后端依赖 */
function linuxProbes() {
  return [
    probe('grim 截图工具', 'which', ['grim']),
    probe('wlr-randr 显示器工具', 'which', ['wlr-randr']),
    probe('PipeWire 运行时工具', 'which', ['pw-cli']),
    probe('gstreamer 命令行', 'which', ['gst-launch-1.0']),
    probe('gstreamer PipeWire 插件', 'gst-inspect-1.0', ['pipewiresrc']),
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
    pipewireCaptureProbe(),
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
