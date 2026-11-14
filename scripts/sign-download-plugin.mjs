#!/usr/bin/env node
import { createHash, sign } from 'node:crypto';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';

/** 签名文件名称 */
const SIGNATURE_FILE = 'plugin.sig';

/** 签名载荷协议版本 */
const SIGNATURE_SCHEMA = 'yuna-download-plugin-signature-v1';

/**
 * 读取命令行参数
 * @returns 参数对象
 */
const parseArgs = () => {
  const args = process.argv.slice(2);
  const result = {};
  for (let index = 0; index < args.length; index += 1) {
    const current = args[index];
    if (!current.startsWith('--')) {
      continue;
    }
    const key = current.slice(2);
    const value = args[index + 1];
    if (!value || value.startsWith('--')) {
      throw new Error(`参数 ${current} 缺少值`);
    }
    result[key] = value;
    index += 1;
  }
  return result;
};

/**
 * 递归列出插件文件
 * @param root 插件根目录
 * @returns 相对路径列表
 */
const listFiles = (root) => {
  const result = [];
  const walk = (current, relative) => {
    const entries = readdirSync(current, { withFileTypes: true });
    for (const entry of entries) {
      if (entry.name === SIGNATURE_FILE && !relative) {
        continue;
      }
      const source = path.join(current, entry.name);
      const childRelative = relative
        ? `${relative}/${entry.name}`
        : entry.name;
      if (entry.isDirectory()) {
        walk(source, childRelative);
      } else if (entry.isFile()) {
        result.push(childRelative);
      }
    }
  };
  walk(root, '');
  return result.sort();
};

/**
 * 计算插件包摘要
 * @param root 插件根目录
 * @returns SHA-256 摘要
 */
const computeDigest = (root) => {
  const hash = createHash('sha256');
  for (const relative of listFiles(root)) {
    const content = readFileSync(path.join(root, relative));
    hash.update(relative.replace(/\\/g, '/'));
    hash.update('\0');
    hash.update(createHash('sha256').update(content).digest());
  }
  return hash.digest('hex');
};

/**
 * 主流程
 */
const main = () => {
  const args = parseArgs();
  const directory = args.dir ? path.resolve(args.dir) : '';
  const keyFile = args.key ? path.resolve(args.key) : '';
  const keyId = args['key-id'] || '';
  if (!directory || !keyFile || !keyId) {
    throw new Error(
      '用法：node scripts/sign-download-plugin.mjs --dir <插件目录> --key <私钥.pem> --key-id <密钥标识>',
    );
  }

  const manifestPath = path.join(directory, 'plugin.json');
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
  if (typeof manifest.id !== 'string' || typeof manifest.version !== 'string') {
    throw new Error('plugin.json 缺少 id 或 version');
  }

  const digest = computeDigest(directory);
  const payload = JSON.stringify({
    schema: SIGNATURE_SCHEMA,
    keyId,
    id: manifest.id,
    version: manifest.version,
    digest,
  });
  const privateKey = readFileSync(keyFile, 'utf8');
  const signature = sign(null, Buffer.from(payload), privateKey).toString(
    'base64',
  );
  writeFileSync(
    path.join(directory, SIGNATURE_FILE),
    `${JSON.stringify(
      {
        version: 1,
        algorithm: 'ed25519',
        keyId,
        signature,
      },
      null,
      2,
    )}\n`,
    'utf8',
  );
  process.stdout.write(
    `signed ${manifest.id}@${manifest.version} with ${keyId}\n`,
  );
};

try {
  main();
} catch (error) {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
}
