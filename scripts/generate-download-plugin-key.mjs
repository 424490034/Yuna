#!/usr/bin/env node
import { generateKeyPairSync } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';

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
 * 主流程
 */
const main = () => {
  const args = parseArgs();
  const outputDir = args.out ? path.resolve(args.out) : '';
  const keyId = args['key-id'] || 'yuna-official-2026-01';
  if (!outputDir) {
    throw new Error(
      '用法：node scripts/generate-download-plugin-key.mjs --out <输出目录> [--key-id <密钥标识>]',
    );
  }
  mkdirSync(outputDir, { recursive: true });
  const pair = generateKeyPairSync('ed25519');
  const privateKey = pair.privateKey
    .export({ type: 'pkcs8', format: 'pem' })
    .toString();
  const publicKey = pair.publicKey
    .export({ type: 'spki', format: 'pem' })
    .toString();

  writeFileSync(path.join(outputDir, 'private-key.pem'), privateKey, {
    encoding: 'utf8',
    mode: 0o600,
  });
  writeFileSync(
    path.join(outputDir, 'trusted-keys.json'),
    `${JSON.stringify(
      {
        version: 1,
        keys: [{ keyId, algorithm: 'ed25519', publicKey }],
      },
      null,
      2,
    )}\n`,
    'utf8',
  );
  process.stdout.write(`generated ${keyId} in ${outputDir}\n`);
};

try {
  main();
} catch (error) {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
}
