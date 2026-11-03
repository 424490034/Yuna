/**
 * 生成桌宠内置语音提示（edge-tts）。
 *
 * 用法：node scripts/gen-pet-voice-cues.mjs
 * 可选环境变量：
 * - PET_VOICE_PYTHON 指定 python 可执行文件（默认 python）
 * - PET_VOICE_NAME  edge-tts 音色（默认 zh-CN-XiaoyiNeural）
 * - PET_VOICE_PROXY 代理地址（端点直连被拒时使用，例如 http://127.0.0.1:10808）
 *
 * 依赖：python -m edge_tts（建议 >= 7.3.1）
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const cueFile = path.join(
  root,
  'src/renderer/src/features/kkDesktop/components/WhalePet/consts/voiceCues.json',
);
const outDir = path.join(root, 'public/voice');
const voice = process.env.PET_VOICE_NAME || 'zh-CN-XiaoyiNeural';
const proxy = process.env.PET_VOICE_PROXY || '';
const python = process.env.PET_VOICE_PYTHON || 'python';

const cues = JSON.parse(fs.readFileSync(cueFile, 'utf8'));
fs.mkdirSync(outDir, { recursive: true });

for (const [key, cue] of Object.entries(cues)) {
  const target = path.join(outDir, cue.file);
  const args = ['-m', 'edge_tts', '--voice', voice, '--text', cue.text, '--write-media', target];
  if (proxy) {
    args.push('--proxy', proxy);
  }
  process.stdout.write(`[voice] ${key} -> ${path.relative(root, target)}\n`);
  execFileSync(python, args, { stdio: 'inherit', cwd: root });
  const size = fs.statSync(target).size;
  if (size <= 0) {
    throw new Error(`[voice] 生成失败（空文件）：${target}`);
  }
  process.stdout.write(`[voice] ${key} ok (${size} bytes)\n`);
}
