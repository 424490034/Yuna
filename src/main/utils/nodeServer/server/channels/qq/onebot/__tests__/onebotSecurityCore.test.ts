// src/main/utils/nodeServer/server/channels/qq/onebot/__tests__/onebotSecurityCore.test.ts
// info OneBot 入站安全决策测试：白名单 fail-closed、@ 触发、角色 fail-closed、脱敏

import {
  decideInbound,
  isMentionedInText,
  maskQqId,
  resolveRoles,
  type OneBotSecurityOptions,
} from '../onebotSecurityCore';
import type { OneBotEventFrame, OneBotMessageSegment } from '../onebotProtocol';

// info 安全选项基座（群/私聊白名单各一）
const BASE_OPTIONS: OneBotSecurityOptions = {
  allowUsers: ['111'],
  allowGroups: ['67890'],
  replyOnlyWhenMentioned: true,
  mentionAliases: ['小助手'],
  selfAccountId: '10000',
};

// info 构造群消息帧
function groupFrame(message: OneBotMessageSegment[] | string, userId = 111): OneBotEventFrame {
  return {
    post_type: 'message',
    message_type: 'group',
    message_id: 1,
    user_id: userId,
    group_id: 67890,
    message,
    raw_message: '',
    time: 1,
  };
}

// info 构造私聊消息帧
function privateFrame(userId = 111): OneBotEventFrame {
  return {
    post_type: 'message',
    message_type: 'private',
    message_id: 2,
    user_id: userId,
    message: [{ type: 'text', data: { text: '你好' } }],
    time: 1,
  };
}

// info 构造畸形 at 段（data 缺失，双段断言构造类型外形态）
function malformedAtSegment(): OneBotMessageSegment {
  return { type: 'at' } as unknown as OneBotMessageSegment;
}

describe('decideInbound 白名单', () => {
  it('白名单为空时群聊全拒（fail-closed）', () => {
    const decision = decideInbound(groupFrame([]), { ...BASE_OPTIONS, allowGroups: [] });
    expect(decision.allowed).toBe(false);
    if (!decision.allowed) expect(decision.reason).toContain('白名单');
  });

  it('白名单为空时私聊全拒（fail-closed）', () => {
    const decision = decideInbound(privateFrame(), { ...BASE_OPTIONS, allowUsers: [] });
    expect(decision.allowed).toBe(false);
  });

  it('群号在 allowGroups 内放行（用户不在 allowUsers 不影响群聊）', () => {
    const decision = decideInbound(groupFrame([]), BASE_OPTIONS);
    expect(decision.allowed).toBe(true);
    if (decision.allowed) expect(decision.isGroup).toBe(true);
  });

  it('群号不在 allowGroups 拒绝', () => {
    const decision = decideInbound(groupFrame([]), { ...BASE_OPTIONS, allowGroups: ['999'] });
    expect(decision.allowed).toBe(false);
  });

  it('私聊发送者不在 allowUsers 拒绝', () => {
    const decision = decideInbound(privateFrame(222), BASE_OPTIONS);
    expect(decision.allowed).toBe(false);
  });

  it('私聊发送者在 allowUsers 放行且不受 @ 限制', () => {
    const decision = decideInbound(privateFrame(), BASE_OPTIONS);
    expect(decision.allowed).toBe(true);
    if (decision.allowed) expect(decision.isGroup).toBe(false);
  });

  it('非 message 事件拒绝', () => {
    const frame = { post_type: 'meta_event', message_id: 0, user_id: 1, time: 1 } as unknown as OneBotEventFrame;
    expect(decideInbound(frame, BASE_OPTIONS).allowed).toBe(false);
  });
});

describe('decideInbound @ 触发（群聊）', () => {
  it('replyOnlyWhenMentioned=true 且未 @ 时拒绝', () => {
    const decision = decideInbound(
      groupFrame([{ type: 'text', data: { text: '普通发言' } }]),
      BASE_OPTIONS,
    );
    expect(decision.allowed).toBe(false);
  });

  it('at 段指向机器人账号时放行', () => {
    const decision = decideInbound(
      groupFrame([
        { type: 'at', data: { qq: 10000 } },
        { type: 'text', data: { text: ' 在吗' } },
      ]),
      BASE_OPTIONS,
    );
    expect(decision.allowed).toBe(true);
  });

  it('at 全体成员时放行', () => {
    const decision = decideInbound(
      groupFrame([{ type: 'at', data: { qq: 'all' } }, { type: 'text', data: { text: ' 都看' } }]),
      BASE_OPTIONS,
    );
    expect(decision.allowed).toBe(true);
  });

  it('mentionAliases 文本别名命中放行', () => {
    const decision = decideInbound(
      groupFrame([{ type: 'text', data: { text: '小助手 帮我查下' } }]),
      BASE_OPTIONS,
    );
    expect(decision.allowed).toBe(true);
  });

  it('replyOnlyWhenMentioned=false 时无需 @ 直接放行', () => {
    const decision = decideInbound(
      groupFrame([{ type: 'text', data: { text: '随便聊聊' } }]),
      { ...BASE_OPTIONS, replyOnlyWhenMentioned: false },
    );
    expect(decision.allowed).toBe(true);
  });

  it('畸形 at 段（缺 data）不抛异常且按未 @ 处理', () => {
    expect(() => decideInbound(groupFrame([malformedAtSegment()]), BASE_OPTIONS)).not.toThrow();
    const decision = decideInbound(groupFrame([malformedAtSegment()]), BASE_OPTIONS);
    expect(decision.allowed).toBe(false);
  });

  it('isMentionedInText 畸形 at 段不抛异常', () => {
    const frame = groupFrame([malformedAtSegment()]);
    expect(() => isMentionedInText(frame, BASE_OPTIONS)).not.toThrow();
    expect(isMentionedInText(frame, BASE_OPTIONS)).toBe(false);
  });
});

describe('resolveRoles 角色 fail-closed', () => {
  it('owner 名单命中返回 owner', () => {
    expect(resolveRoles({ senderUserId: '1', ownerIds: ['1'], adminIds: [] })).toBe('owner');
  });

  it('admin 名单命中返回 admin', () => {
    expect(resolveRoles({ senderUserId: '2', ownerIds: ['1'], adminIds: ['2'] })).toBe('admin');
  });

  it('不在任何名单返回 guest（不静默提权）', () => {
    expect(resolveRoles({ senderUserId: '3', ownerIds: ['1'], adminIds: ['2'] })).toBe('guest');
  });
});

describe('maskQqId 日志脱敏', () => {
  it('长号保留前3后2', () => {
    expect(maskQqId('123456789')).toBe('123***89');
  });

  it('短号全掩', () => {
    expect(maskQqId('1234')).toBe('****');
  });

  it('边界长度 5 全掩', () => {
    expect(maskQqId('12345')).toBe('*****');
  });

  it('边界长度 6 保留前3后2', () => {
    expect(maskQqId('123456')).toBe('123***56');
  });
});
