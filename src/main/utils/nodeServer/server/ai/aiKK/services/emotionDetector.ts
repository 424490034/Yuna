/** 统一情绪检测器，提供全局唯一的情绪判断逻辑 */

/** 支持的情绪类型 */
export type EmotionType =
  | 'happy'
  | 'sad'
  | 'angry'
  | 'surprised'
  | 'fearful'
  | 'disgusted'
  | 'thinking'
  | 'calm';

/** 情绪检测规则定义 */
interface EmotionRule {
  /** 情绪类型 */
  emotion: EmotionType;
  /** 匹配正则 */
  pattern: RegExp;
}

/** 情绪检测规则表（优先级从高到低） */
const EMOTION_RULES: EmotionRule[] = [
  /* 开心/兴奋情绪 */
  {
    emotion: 'happy',
    pattern: /[!！]{2,}|太棒|太厉害|成功|完成|耶|哇|恭喜|开心|棒|好哒|搞定|好的|收到|没问题|可以|漂亮|厉害|优秀|不错|给力|牛|赞|爽|妙|绝|哈哈|嘻嘻|嘿嘿|加油|冲|干得好/,
  },
  /* 惊讶情绪 */
  {
    emotion: 'surprised',
    pattern: /天哪|居然|不敢相信|竟然|意想不到|没想到|什么|真的吗|哇塞|我靠|卧槽|神了|amazing|wow|omg/i,
  },
  /* 悲伤情绪 */
  {
    emotion: 'sad',
    pattern: /呜|难过|伤心|失败|抱歉|对不起|不好意思|遗憾|可惜|糟糕|不行|出错|报错|bug|崩了|挂了|凉了/i,
  },
  /* 害怕/紧张情绪 */
  {
    emotion: 'fearful',
    pattern: /错误|崩溃|警告|紧急|危险|注意|小心|完蛋|糟了|坏了|出事|不妙|异常|断开|断连|超时|不健康|告警/,
  },
  /* 愤怒情绪 */
  {
    emotion: 'angry',
    pattern: /生气|愤怒|气死|可恶|烦死|讨厌|受不了|太过分|无语|离谱|荒唐/,
  },
  /* 厌恶情绪 */
  {
    emotion: 'disgusted',
    pattern: /恶心|讨厌|烦|垃圾|辣鸡|渣/,
  },
  /* 思考/好奇情绪 */
  {
    emotion: 'thinking',
    pattern: /好奇|为什么|怎么|想想|思考|分析|理解|考虑|琢磨/,
  },
  /* 平静/温柔情绪 */
  {
    emotion: 'calm',
    pattern: /休息|晚安|睡觉|安静|轻柔|温柔|早安|注意身体|保重|辛苦|慢慢|别急|没事|放心|陪你|在的|已恢复|已连接|恢复正常/,
  },
];

/** 情绪检测器（静态工具类），统一所有情绪判断逻辑 */
export class EmotionDetector {
  /** 根据文本内容检测情绪，返回情绪类型字符串 */
  static detect(text: string): string {
    for (const rule of EMOTION_RULES) {
      if (rule.pattern.test(text)) {
        return rule.emotion;
      }
    }
    return 'happy';
  }

  /** 获取所有支持的情绪列表 */
  static getSupportedEmotions(): EmotionType[] {
    return EMOTION_RULES.map((r) => r.emotion);
  }
}
