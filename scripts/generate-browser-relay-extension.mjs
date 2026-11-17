// info 从 IDE 内置 relay 资产同步统一扩展的 relay 后台入口
// info 输出 resources/download-extension/src/relay/background.js

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const appRoot = path.resolve(fileURLToPath(new URL('.', import.meta.url)), '..');
const sourceFile = path.join(
  appRoot,
  'build/ide/node_modules/@oh-my-pi/pi-coding-agent/src/tools/browser/relay/extension-assets/background.js.txt',
);
const targetDir = path.join(
  appRoot,
  'resources/download-extension/src/relay',
);
const targetFile = path.join(targetDir, 'background.js');

if (!existsSync(sourceFile)) {
  console.warn(`[browser-relay] relay 资产缺失，保留现有后台入口: ${sourceFile}`);
  process.exit(0);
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

const background = readFileSync(sourceFile, 'utf8')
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
