// src/main/utils/nodeServer/server/channels/qq/onebot/onebotVoiceReply.ts
// info OneBot 语音回复：把最终整段文本合成 wav 并通过 send_record 发出，任何失败仅告警不阻断文本

import fs from 'node:fs';
import { pathToFileURL } from 'node:url';

import { ONEBOT_DEFAULT_VOICE_MAX_CHARS, type OneBotConfig } from '../onebot.types';
import { DEFAULT_LOCAL_TTS_MODEL } from '../../../../../../../shared/ide/localVoiceModels';
import { synthesizeToWavFile, type SynthesizeToWavResult } from './onebotTtsSynth';

// info 语音回复配置切片（由 OneBotConfig 提供，测试可只传相关字段）
export type VoiceReplyConfig = Pick<
  OneBotConfig,
  'voiceOutputEnabled' | 'voiceModel' | 'voiceName' | 'voiceMaxChars'
>;

// info 语音回复输入
export interface VoiceReplyInput {
  // info 出站会话标识（group:xxx / private:xxx）
  externalChatId: string;
  // info 最终整段文本
  text: string;
}

// info 语音回复可注入依赖（便于单测替换发送、合成与删除）
export interface VoiceReplyDeps {
  // info 协议端动作发送
  sendAction: (action: string, params: Record<string, unknown>) => Promise<unknown>;
  // info wav 临时输出目录
  outDir: string;
  // info 合成实现（缺省走本地 TTS）
  synthesize?: (params: Parameters<typeof synthesizeToWavFile>[0]) => Promise<SynthesizeToWavResult>;
  // info 临时文件删除实现（缺省 fs.unlink）
  removeFile?: (filePath: string) => Promise<void>;
  // info 告警回调
  onWarn?: (message: string) => void;
}

// info 解析后的会话目标
type VoiceReplyTarget =
  | { kind: 'group'; groupId: number }
  | { kind: 'private'; userId: number };

// info 解析 group:/private: 前缀目标，非法返回 null
function resolveTarget(externalChatId: string): VoiceReplyTarget | null {
  if (externalChatId.startsWith('group:')) {
    const groupId = Number(externalChatId.slice('group:'.length));
    return Number.isFinite(groupId) ? { kind: 'group', groupId } : null;
  }
  if (externalChatId.startsWith('private:')) {
    const userId = Number(externalChatId.slice('private:'.length));
    return Number.isFinite(userId) ? { kind: 'private', userId } : null;
  }
  return null;
}

// info 读取文本长度上限（配置非法回落默认值）
function resolveMaxChars(config: VoiceReplyConfig): number {
  const value = config.voiceMaxChars;
  return typeof value === 'number' && Number.isFinite(value) && value > 0
    ? Math.floor(value)
    : ONEBOT_DEFAULT_VOICE_MAX_CHARS;
}

// info 默认删除临时文件实现
async function removeTempFile(filePath: string): Promise<void> {
  await fs.promises.unlink(filePath);
}

// info 判断是否需要合成语音（开关开启、文本非空且未超上限）
export function shouldSynthesizeVoice(input: VoiceReplyInput, config: VoiceReplyConfig): boolean {
  if (config.voiceOutputEnabled !== true) {
    return false;
  }
  const text = input.text.trim();
  if (!text) {
    return false;
  }
  return Array.from(text).length <= resolveMaxChars(config);
}

// info 发送语音回复：返回是否成功发出，失败只走告警，绝不抛出
export async function sendVoiceReply(
  input: VoiceReplyInput,
  config: VoiceReplyConfig,
  deps: VoiceReplyDeps,
): Promise<boolean> {
  const warn = deps.onWarn ?? (() => undefined);
  if (!shouldSynthesizeVoice(input, config)) {
    return false;
  }
  const target = resolveTarget(input.externalChatId);
  if (!target) {
    warn(`未知会话标识，跳过语音回复（${input.externalChatId}）`);
    return false;
  }
  const synthesize = deps.synthesize ?? synthesizeToWavFile;
  const removeFile = deps.removeFile ?? removeTempFile;
  let result: SynthesizeToWavResult;
  try {
    result = await synthesize({
      text: input.text.trim(),
      model: config.voiceModel ?? DEFAULT_LOCAL_TTS_MODEL,
      ...(config.voiceName ? { voice: config.voiceName } : {}),
      outDir: deps.outDir,
    });
  } catch (error) {
    warn(`语音合成异常：${String(error)}`);
    return false;
  }
  if (!result.ok) {
    warn(`语音合成失败：${result.reason}`);
    return false;
  }
  const record = pathToFileURL(result.filePath).href;
  const params: Record<string, unknown> =
    target.kind === 'group'
      ? { group_id: target.groupId, record }
      : { user_id: target.userId, record };
  let sent = false;
  try {
    await deps.sendAction('send_record', params);
    sent = true;
  } catch (error) {
    warn(`语音发送失败：${String(error)}`);
  }
  try {
    await removeFile(result.filePath);
  } catch (error) {
    warn(`临时语音文件删除失败：${String(error)}`);
  }
  return sent;
}
