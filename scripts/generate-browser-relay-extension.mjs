// info 从 IDE 内置 relay 资产同步统一扩展的 relay 后台入口
// info 输出 resources/download-extension/src/relay/background.js
// info 引擎 19.x 起扩展资源改为内嵌扩展 JSON（extension.generated.json），本脚本优先读取该源

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const appRoot = path.resolve(fileURLToPath(new URL('.', import.meta.url)), '..');
// info 新源：引擎内嵌扩展 JSON（19.x 起随包发布的唯一扩展资产）
const embeddedSourceFile = path.join(
  appRoot,
  'build/ide/node_modules/@oh-my-pi/pi-coding-agent/src/tools/browser/relay/extension.generated.json',
);
// info 旧源：18.x 的扩展资产文本（仅作为兼容回退）
const legacySourceFile = path.join(
  appRoot,
  'build/ide/node_modules/@oh-my-pi/pi-coding-agent/src/tools/browser/relay/extension-assets/background.js.txt',
);
const targetDir = path.join(
  appRoot,
  'resources/download-extension/src/relay',
);
const targetFile = path.join(targetDir, 'background.js');

/**
 * 判断后台脚本是否提供 Yuna 扩展依赖的 WebSocket relay 接口。
 * 上游 19.x 内嵌扩展改为原生消息架构，不再暴露 loadSettings/ws/token 等接口。
 */
function isYunaRelayCompatible(script) {
  return script.includes('function loadSettings') && script.includes('WebSocket');
}

/** 读取内嵌扩展 JSON 中的 background.js（19.x 新源；缺失或非文本时返回 null） */
function readEmbeddedBackground() {
  if (!existsSync(embeddedSourceFile)) return null;
  try {
    const bundle = JSON.parse(readFileSync(embeddedSourceFile, 'utf8'));
    const script = bundle?.files?.['background.js'];
    return typeof script === 'string' ? script : null;
  } catch (error) {
    console.warn(`[browser-relay] 内嵌扩展解析失败: ${error instanceof Error ? error.message : String(error)}`);
    return null;
  }
}

/** 读取旧版扩展资产文本（18.x 兼容源；缺失时返回 null） */
function readLegacyBackground() {
  if (!existsSync(legacySourceFile)) return null;
  return readFileSync(legacySourceFile, 'utf8');
}

/** 统一扩展暴露给弹窗的 relay 控制接口 */
const RELAY_CONTROL = `

globalThis.YunaRelay = {
  status: async () => {
    const settings = await loadSettings();
    return {
      available: true,
      port: settings.port,
      hasToken: settings.token.length > 0,
      connected: Boolean(ws && ws.readyState === WebSocket.OPEN),
    };
  },
  saveSettings: async (input) => {
    const port = Number(input && input.port);
    if (!Number.isInteger(port) || port <= 0 || port > 65535) {
      throw new Error("invalid port");
    }
    const current = await loadSettings();
    const token =
      typeof input.token === "string" ? input.token : current.token;
    await chrome.storage.local.set({ port, token });
    ws?.close();
    connect();
    return { port, hasToken: token.length > 0 };
  },
  connect,
};
`;

/** 解析可用的 relay 后台源：优先内嵌扩展，兼容旧资产，均不可用时保留现有文件 */
function resolveBackgroundSource() {
  const embedded = readEmbeddedBackground();
  if (embedded && isYunaRelayCompatible(embedded)) {
    return { script: embedded, label: 'embedded-extension' };
  }
  if (embedded) {
    console.warn(
      '[browser-relay] 内嵌扩展已改为原生消息架构，未提供 Yuna WebSocket relay 接口，改查旧资产',
    );
  }
  const legacy = readLegacyBackground();
  if (legacy && isYunaRelayCompatible(legacy)) {
    return { script: legacy, label: 'extension-assets' };
  }
  return null;
}

const source = resolveBackgroundSource();
if (!source) {
  console.warn(`[browser-relay] 未找到可用的 relay 后台源，保留现有后台入口: ${targetFile}`);
  process.exit(0);
}
console.log(`[browser-relay] relay 后台源: ${source.label}`);

const background = source.script
  .replace(
    'chrome.action.onClicked.addListener(() => void chrome.runtime.openOptionsPage());',
    '',
  )
  .replace(
    /chrome\.storage\.onChanged\.addListener\(\(_changes, areaName\) => \{\n  if \(areaName !== "local"\)\n    return;\n  ws\?\.close\(\);\n  connect\(\);\n\}\);/,
    `chrome.storage.onChanged.addListener((changes, areaName) => {
  if (areaName !== "local" || (!changes.port && !changes.token))
    return;
  ws?.close();
  connect();
});`,
  );

mkdirSync(targetDir, { recursive: true });
const wrapped = background.startsWith('(function')
  ? background
  : `(function () {\n${background}\n${RELAY_CONTROL}\n})();\n`;
writeFileSync(targetFile, wrapped, 'utf8');
console.log(`[browser-relay] 已同步 ${targetFile}`);
