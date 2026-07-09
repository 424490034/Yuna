/**
 * openclaw-bundle-config.mjs
 *
 * 集中管理打包 OpenClaw 时需要的额外包列表
 */

export const EXTRA_BUNDLED_PACKAGES = [
  '@whiskeysockets/baileys',

  // 内置频道/运行时扩展依赖，这些包不总是被 OpenClaw 包自身的传递依赖图拉入
  // 但在打包构建中 dist/extensions/<channel>/*.js 解析裸导入时需要
  '@larksuiteoapi/node-sdk',
  '@grammyjs/runner',
  '@grammyjs/transformer-throttler',
  'grammy',
  '@buape/carbon',
  '@discordjs/voice',
  'discord-api-types',
  'opusscript',
  '@tencent-connect/qqbot-connector',
  'mpg123-decoder',
  'silk-wasm',

  // OpenClaw 4.23 内置扩展的运行时依赖
  // acpx 扩展需要 acpx 运行时后端
  'acpx',
  // browser 扩展需要 playwright-core（不跳过，browser 工具核心依赖）
  'playwright-core',

  // Codex 扩展需要被作为外部 extension 一起打进运行时
  '@openclaw/codex',

  // Electron 主进程 QR 登录流程在打包构建中从 bundled OpenClaw 运行时上下文解析这些文件
  'qrcode-terminal',
];

/** Electron 主进程运行时必需包（打包后校验） */
export const ELECTRON_MAIN_RUNTIME_PACKAGES = [
  '@whiskeysockets/baileys',
  'qrcode-terminal',
];
