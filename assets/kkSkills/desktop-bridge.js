#!/usr/bin/env node
/* eslint-disable no-misleading-character-class, no-useless-escape */
// 桌面消息桥接 - 让 AI 消息自动推送到精灵球
// 使用方法: 在 AGENTS.md 里调用这个脚本
/* eslint-disable @typescript-eslint/no-require-imports */
const http = require('http');

const DESKTOP_ENDPOINTS = [
  { port: 18788, path: '/notify' },
  { port: 13114, path: '/api/ai/aiKK/notify/receive' },
  { port: 14520, path: '/api/ai/aiKK/notify/receive' },
];

/**
 * 清理文本用于 TTS 播报
 * 移除 emoji、颜文字、markdown 格式等
 */
function cleanForTTS(text) {
  return text
    // 移除 emoji
    .replace(/[\u{1F300}-\u{1F9FF}]/gu, '')
    .replace(/[\u{2600}-\u{27BF}]/gu, '')
    .replace(/[\u{1F000}-\u{1F02F}]/gu, '')
    .replace(/[\u{1F0A0}-\u{1F0FF}]/gu, '')
    .replace(/[✨❤️💕🎀🔍📚📊💬🎯✅❌⚠️💡🌟🚀📝🎉🤖👀📋🔧💝🌸⚡🎨🎓💼🧠♡♥❤💕💖💗💙💚💛💜🧡]/gu, '')
    
    // 移除颜文字
    .replace(/[ヮωっﾟ･ᵜᵕóòôöōǒǑōｏＯ✧*ﾟ:：]+/g, '')
    .replace(/\([^)]{0,20}?[ノ∀◕ω♡✧๑•̀́∀๑][^)]{0,20}?\)/g, '')
    .replace(/[ᵤᵦノﾉノ]+/g, '')
    
    // 移除 markdown 格式
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/\*([^*]+)\*/g, '$1')
    .replace(/\`([^\`]+)\`/g, '$1')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/^[-*+]\s+/gm, '')
    .replace(/^\d+\.\s+/gm, '')
    
    // 移除链接
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/https?:\/\/[^\s]+/g, '')
    
    // 换行转空格（不转标点）
    .replace(/\n{2,}/g, '。')
    .replace(/\n/g, '，')
    
    // 清理多余空格
    .replace(/\s{2,}/g, ' ')
    .replace(/^\s+/, '')
    .replace(/\s+$/, '')
    .trim();
}

/**
 * 根据文本自动检测情绪
 */
function detectEmotion(text) {
  // 思考/分析（优先级最高）
  if (text.match(/让我.*看看|分析|检查|研究|查一下|想想|思考|emmm|hmm|让我康康|先看看|排查|诊断|对比|梳理/)) return 'thinking';
  // 惊讶/意外
  if (text.match(/天哪|居然|不敢相信|竟然|没想到|什么[?？!！]|真的吗|哇塞|我靠|amazing|wow|omg|发现了|原来是/i)) return 'surprised';
  // 担忧/紧急
  if (text.match(/错误|崩溃|警告|紧急|危险|注意.*安全|小心|完蛋|糟了|坏了|出事|不妙|严重|卡死|挂了/)) return 'fearful';
  // 难过/抱歉
  if (text.match(/抱歉|对不起|失败|不好意思|遗憾|可惜|糟糕|出错|报错|bug|没找到|找不到|搞砸/i)) return 'sad';
  // 生气/烦躁
  if (text.match(/生气|愤怒|气死|可恶|烦死|讨厌|受不了|太过分|无语|离谱/)) return 'angry';
  // 平静/安慰/晚安
  if (text.match(/休息|晚安|睡觉|早安|注意身体|注意休息|保重|辛苦|别急|没事|放心|陪你|在的|慢慢/)) return 'calm';
  // 超级兴奋（多个感叹号或强烈词）
  if (text.match(/[!！]{3,}|太棒了|哇啊|超级|amazing|incredible|牛逼|绝了|爆|炸/i)) return 'excited';
  // 开心/成功
  if (text.match(/[!！]{2,}|太棒|成功|完成|耶|恭喜|开心|搞定|好哒|漂亮|厉害|优秀|给力|赞|爽|哈哈|嘻嘻|干得好|通过|完美|发布|上线/)) return 'happy';
  // 确认/收到
  if (text.match(/收到|好的|明白|了解|没问题|可以|马上|开始|好哒/)) return 'calm';
  // 默认 calm
  return 'calm';
}

async function notifyDesktop(type, payload) {
  // 如果是语音响应，清理文本
  if (type === 'agent-response' && payload.content) {
    const originalContent = payload.content;
    payload.content = cleanForTTS(payload.content);

    // 自动检测情绪
    if (!payload.emotion) {
      payload.emotion = detectEmotion(originalContent);
    }

    console.log('🧹 文本清理:');
    console.log('   原文:', originalContent.substring(0, 80) + '...');
    console.log('   清理后:', payload.content.substring(0, 80) + '...');
    console.log('   🎭 情绪:', payload.emotion || 'auto');
  }

  const data = JSON.stringify({ type, payload });

  for (const endpoint of DESKTOP_ENDPOINTS) {
    try {
      await _trySend(data, endpoint);
      console.log('✅ 桌面通知已发送 (端口 ' + endpoint.port + endpoint.path + ')');
      return;
    } catch (_e) {
      // 继续尝试下一个兼容端口
    }
  }
  console.log('⚠️ 桌面应用未运行（通知端口均不可达）');
}

function _trySend(data, endpoint) {
  return new Promise((resolve, reject) => {
    const options = {
      hostname: '127.0.0.1',
      port: endpoint.port,
      path: endpoint.path,
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(data),
      },
      timeout: 2000,
    };

    const req = http.request(options, (res) => {
      if (res.statusCode === 200) {
        resolve(true);
      } else {
        reject(new Error('HTTP ' + res.statusCode));
      }
    });

    req.on('error', reject);
    req.on('timeout', () => {
      req.destroy();
      reject(new Error('Timeout'));
    });

    req.write(data);
    req.end();
  });
}

// CLI 使用
if (require.main === module) {
  const args = process.argv.slice(2);
  
  if (args.length < 2) {
    console.log('用法: node desktop-bridge.js <type> <content>');
    console.log('示例: node desktop-bridge.js agent-response "我收到了"');
    process.exit(1);
  }
  
  const type = args[0];
  const content = args.slice(1).join(' ');
  
  let payload;
  if (type === 'user-message') {
    payload = { 
      sender: '用户', 
      content: content,
      channel: 'main'
    };
  } else if (type === 'agent-response') {
    const emotion = detectEmotion(content);
    payload = { 
      content: content,
      emotion: emotion
    };
  } else {
    payload = { 
      message: content
    };
  }
  
  notifyDesktop(type, payload).then(() => {
    process.exit(0);
  }).catch((e) => {
    console.error(e.message);
    process.exit(1);
  });
}

module.exports = { notifyDesktop, cleanForTTS, detectEmotion };
