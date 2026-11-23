#!/usr/bin/env node

/**
 * 扩展身份绑定：从固定公钥推导 Chromium 扩展 ID，并校验清单与登记身份一致。
 */

import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { SOURCE_DIR, fail, readJson } from './download-extension-files.mjs';

// 身份登记文件
export const IDENTITY_FILE = join(SOURCE_DIR, 'extension-id.json');

// Chromium 清单中的公钥字段
const CHROMIUM_KEY_FIELD = 'key';

/**
 * 从 Base64 公钥推导 Chromium 扩展 ID
 * @param {string} publicKeyBase64 Base64 编码的 SPKI 公钥
 * @returns {string} 32 位 [a-p] 扩展 ID
 */
export function computeChromiumExtensionId(publicKeyBase64) {
  if (typeof publicKeyBase64 !== 'string' || !publicKeyBase64.trim()) {
    fail('Chromium 清单缺少 key 公钥');
  }
  const der = Buffer.from(publicKeyBase64, 'base64');
  if (der.length === 0) {
    fail('Chromium 清单 key 不是合法 Base64');
  }
  const digest = createHash('sha256').update(der).digest('hex').slice(0, 32);
  return Array.from(digest)
    .map((nibble) => String.fromCharCode(97 + Number.parseInt(nibble, 16)))
    .join('');
}

/**
 * 读取登记的扩展身份
 * @returns {{ chrome: string; edge: string; firefox: string }}
 */
export function readExtensionIdentity() {
  const raw = readJson(IDENTITY_FILE);
  for (const key of ['chrome', 'edge', 'firefox']) {
    if (typeof raw[key] !== 'string' || !raw[key]) {
      fail(`extension-id.json 缺少 ${key}`);
    }
  }
  if (raw.chrome !== raw.edge) {
    fail('extension-id.json 中 chrome 与 edge 必须使用同一固定扩展 ID');
  }
  return { chrome: raw.chrome, edge: raw.edge, firefox: raw.firefox };
}

/**
 * 解析清单绑定的扩展 ID
 * @param {string} flavor 浏览器形态
 * @param {Record<string, unknown>} manifest 扩展清单
 * @returns {string}
 */
export function resolveManifestExtensionId(flavor, manifest) {
  if (flavor === 'chrome' || flavor === 'edge') {
    return computeChromiumExtensionId(manifest[CHROMIUM_KEY_FIELD]);
  }
  if (flavor === 'firefox') {
    const id = manifest.browser_specific_settings?.gecko?.id;
    if (typeof id !== 'string' || !id) {
      fail('Firefox 清单缺少 browser_specific_settings.gecko.id');
    }
    return id;
  }
  fail(`未知扩展形态：${flavor}`);
}

/**
 * 校验清单固定 ID 与登记身份一致
 * @param {{ flavor: string; manifest: Record<string, unknown>; identity: { chrome: string; edge: string; firefox: string } }} input 校验入参
 * @returns {string} 扩展 ID
 */
export function assertManifestIdentity({ flavor, manifest, identity }) {
  const resolved = resolveManifestExtensionId(flavor, manifest);
  const expected =
    flavor === 'firefox'
      ? identity.firefox
      : flavor === 'edge'
        ? identity.edge
        : identity.chrome;
  if (resolved !== expected) {
    fail(
      `${flavor} 扩展 ID 与 extension-id.json 不一致：清单=${resolved}，登记=${expected}`,
    );
  }
  return resolved;
}
