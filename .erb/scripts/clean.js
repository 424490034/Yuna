/**
 * 清理构建产物脚本
 *
 * 用途：删除构建生成的目录，用于打包前的清理工作
 * 清理目录：
 * - release/app/dist: Vite 构建输出目录
 * - build/Release: 原生模块编译输出
 * - release/build: electron-builder 打包输出
 */

import { rimrafSync } from 'rimraf';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

// 获取当前文件所在目录
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootPath = path.resolve(__dirname, '../..');

// 需要清理的目录列表
const foldersToRemove = [
  path.join(rootPath, 'dist'),
  path.join(rootPath, 'dist-electron'),
  path.join(rootPath, 'release/build'),
];

// 遍历并删除目录
foldersToRemove.forEach((folder) => {
  if (fs.existsSync(folder)) {
    console.log(`Cleaning: ${folder}`);
    rimrafSync(folder);
  }
});

console.log('Clean completed');
