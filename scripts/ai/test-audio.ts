
import { AIAudioAgent } from '../../src/main/utils/aiAudio/index';
import * as fs from 'fs';

async function main() {
  console.log('正在初始化 AI Audio Agent...');
  const agent = AIAudioAgent.getInstance();

  const text = '你好，这是一个语音合成测试。';
  console.log(`\n[TTS] 输入文本: ${text}`);

  try {
    // 1. 测试 TTS
    console.log('[TTS] 开始生成语音...');
    const audioPath = await agent.textToSpeech(text);
    console.log(`[TTS] 生成成功，文件路径: ${audioPath}`);

    // 验证文件存在
    if (fs.existsSync(audioPath)) {
        const stats = fs.statSync(audioPath);
        console.log(`[TTS] 文件大小: ${stats.size} bytes`);
    } else {
        console.error('[TTS] 文件生成失败，未找到文件。');
        return;
    }

    // 2. 测试 STT
    console.log('\n[STT] 开始语音转文字...');
    const transcription = await agent.speechToText(audioPath);
    console.log(`[STT] 识别结果: ${transcription}`);

    if (transcription.includes('语音合成测试')) {
        console.log('[Test] 测试通过！');
    } else {
        console.warn('[Test] 识别结果与预期不完全匹配，可能是模型差异。');
    }

  } catch (error) {
    console.error('发生错误:', error);
  }
}

main();
