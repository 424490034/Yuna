// src/main/utils/nodeServer/server/channels/qq/onebot/onebotProtocol.ts
// info OneBot v11 协议编解码纯核心：帧判别 / 文本提取 / 动作序列化（无 IO，可独立单测）

// info OneBot 消息段类型
export type OneBotMessageSegment = { type: string; data: Record<string, unknown> };

// info OneBot 事件帧（message/meta_event/notice/request 四类 post_type）
export interface OneBotEventFrame {
  // info 事件大类
  post_type: 'message' | 'meta_event' | 'notice' | 'request';
  // info 消息子类型（私聊/群聊）
  message_type?: 'private' | 'group';
  // info 事件子类型（如 normal/heartbeat/lifecycle）
  sub_type?: string;
  // info 平台消息 id（去重键）
  message_id: number;
  // info 发送者 QQ 号
  user_id: number;
  // info 群号（仅群聊）
  group_id?: number;
  // info 原始消息文本
  raw_message?: string;
  // info 结构化消息段
  message?: OneBotMessageSegment[] | string;
  // info 发送者信息
  sender?: { nickname?: string; card?: string; user_id?: number };
  // info 事件时间戳（秒）
  time: number;
  // info 收到事件的机器人账号
  self_id?: number;
  // info 元事件子类型
  meta_event_type?: string;
  // info 通知事件子类型（如 group_recall）
  notice_type?: string;
  /** 请求事件类型：group / friend */
  request_type?: string;
  /** 请求标识，用于同意或拒绝 */
  flag?: string;
  // info 通知操作者 QQ 号（如撤回执行人）
  operator_id?: number;
  // info 协议端状态快照
  status?: unknown;
}

// info 动作回包帧
export interface OneBotActionResponse {
  // info 处理状态
  status: string;
  // info 返回码（0 为成功）
  retcode: number;
  // info 响应数据
  data: unknown;
  // info 请求回显标识
  echo?: string;
}

// info 任意 WS 帧判别联合
export type OneBotWsFrame = OneBotEventFrame | OneBotActionResponse;

// info 解析 WS 帧文本；无效 JSON 返回 null
export function parseWsFrame(raw: string): OneBotWsFrame | null {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return null;
    }
    return parsed as OneBotWsFrame;
  } catch {
    return null;
  }
}

// info 判别是否为事件帧（post_type 存在）
export function isEventFrame(frame: OneBotWsFrame | null): frame is OneBotEventFrame {
  return frame !== null && typeof (frame as OneBotEventFrame).post_type === 'string';
}

// info 判别是否为动作回包（有 retcode 且非事件帧）
export function isActionResponse(frame: OneBotWsFrame | null): frame is OneBotActionResponse {
  return (
    frame !== null &&
    !isEventFrame(frame) &&
    typeof (frame as OneBotActionResponse).retcode === 'number'
  );
}

// info 从消息段数组提取 @ 占位文本（data 缺失/null 时降级为空占位，不抛异常）
function atSegmentText(data: Record<string, unknown> | null | undefined): string {
  if (!data) {
    return '';
  }
  const qq = data.qq;
  return qq === 'all' ? ' @全体成员 ' : ` @${String(qq ?? '')} `;
}

// info 从事件帧提取纯文本（忽略非文本段噪声，at 转占位）
export function extractPlainText(frame: OneBotEventFrame): string {
  const message = frame.message;
  if (typeof message === 'string') {
    return message.trim();
  }
  if (!Array.isArray(message)) {
    return (frame.raw_message ?? '').trim();
  }
  const parts: string[] = [];
  for (const segment of message) {
    if (segment?.type === 'text' && typeof segment.data?.text === 'string') {
      parts.push(segment.data.text);
    } else if (segment?.type === 'at') {
      // info 畸形 at 段（data 缺失/null）降级为空占位，保持与 text 分支同等防御
      parts.push(atSegmentText(segment.data));
    }
  }
  return parts.join('').replace(/\s+/g, ' ').trim();
}

// info 从事件帧提取全部 image 段（url 必填，file 可选）
export function extractImageSegments(
  frame: OneBotEventFrame,
): Array<{ url: string; file?: string }> {
  const message = frame.message;
  if (!Array.isArray(message)) {
    return [];
  }
  const images: Array<{ url: string; file?: string }> = [];
  for (const segment of message) {
    if (segment?.type !== 'image') {
      continue;
    }
    const url = segment.data?.url;
    if (typeof url === 'string' && url.trim()) {
      images.push({
        url: url.trim(),
        ...(typeof segment.data?.file === 'string' ? { file: segment.data.file } : {}),
      });
    }
  }
  return images;
}

// info 构造出站动作帧 JSON（action/params/echo 三段式）
export function buildActionPayload(
  action: string,
  params: Record<string, unknown>,
  echo: string,
): string {
  return JSON.stringify({ action, params, echo });
}
