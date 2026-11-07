// info 渠道线程纯核心测试：key 归一、聊天类型、沙箱路径、过期与 LRU、损坏数据解析

import path from 'node:path';
import {
  CHANNEL_THREAD_BINDING_TTL_MS,
  buildChannelThreadBindingKey,
  buildChannelThreadWindowId,
  channelWorkspaceIdentityOf,
  isChannelBindingExpired,
  parseStoredChannelBinding,
  pickLruEvictionKeys,
  resolveChannelThreadChatKind,
  resolveChannelWorkspaceRoot,
  type ChannelThreadBinding,
} from '../channelThreadCore';

/** 构造一条合法绑定 */
function makeBinding(
  key: string,
  threadId: string,
  lastActiveAt: number,
): ChannelThreadBinding {
  return {
    key,
    channelType: 'telegram',
    accountId: 'acc-1',
    externalChatId: key,
    threadId,
    yunaWinId: 'channel-win:telegram:acc-1',
    workspaceRoot: 'D:/work/demo',
    workspaceIdentity: 'folder:d:/work/demo',
    chatKind: 'direct',
    createdAt: lastActiveAt,
    lastActiveAt,
    status: 'active',
  };
}

describe('channelThreadCore key', () => {
  it('key 按渠道/账号/会话归一拼接', () => {
    expect(
      buildChannelThreadBindingKey(' Telegram ', ' Acc1 ', ' Chat-9 '),
    ).toBe('telegram:Acc1:Chat-9');
  });

  it('同 chat 不同 account 生成不同 key', () => {
    const a = buildChannelThreadBindingKey('telegram', 'acc-1', 'chat-9');
    const b = buildChannelThreadBindingKey('telegram', 'acc-2', 'chat-9');
    expect(a).not.toBe(b);
  });

  it('渠道窗口 id 按渠道与账号生成', () => {
    expect(buildChannelThreadWindowId('telegram', 'acc-1')).toBe(
      'channel-win:telegram:acc-1',
    );
  });
});

describe('channelThreadCore chatKind', () => {
  it('telegram 负数 chatId 判定为群聊，正数判定为私聊', () => {
    expect(resolveChannelThreadChatKind('telegram', '-100123')).toBe('group');
    expect(resolveChannelThreadChatKind('telegram', '12345')).toBe('direct');
  });

  it('微信默认私聊，未知渠道返回 unknown', () => {
    expect(resolveChannelThreadChatKind('wechat', 'user-1')).toBe('direct');
    expect(resolveChannelThreadChatKind('unknown-channel', 'chat-1')).toBe(
      'unknown',
    );
  });

  it('onebot 渠道 group: 前缀判定为群聊，否则私聊', () => {
    expect(resolveChannelThreadChatKind('onebot', 'group:67890')).toBe('group');
    expect(resolveChannelThreadChatKind('onebot', 'private:12345')).toBe('direct');
  });

  it('QQ 前缀区分 c2c/group/channel/dm', () => {
    expect(resolveChannelThreadChatKind('qq', 'c2c:user-1')).toBe('direct');
    expect(resolveChannelThreadChatKind('qq', 'dm:guild-1')).toBe('direct');
    expect(resolveChannelThreadChatKind('qq', 'group:group-1')).toBe('group');
    expect(resolveChannelThreadChatKind('qq', 'channel:channel-1')).toBe('channel');
  });
});

describe('channelThreadCore workspace', () => {
  it('默认工作区优先于工作区列表', () => {
    const root = resolveChannelWorkspaceRoot({
      defaultWorkspaceRoot: 'D:/work/main',
      workspaceRoots: ['D:/work/api'],
      userDataDir: 'C:/userData',
      bindingKey: 'telegram:acc-1:chat-9',
    });
    expect(root).toBe(path.resolve('D:/work/main'));
  });

  it('无默认工作区时取工作区列表首项', () => {
    const root = resolveChannelWorkspaceRoot({
      defaultWorkspaceRoot: '   ',
      workspaceRoots: ['  ', 'D:/work/api'],
      userDataDir: 'C:/userData',
      bindingKey: 'telegram:acc-1:chat-9',
    });
    expect(root).toBe(path.resolve('D:/work/api'));
  });

  it('均未配置时回落到 userData 沙箱目录', () => {
    const root = resolveChannelWorkspaceRoot({
      userDataDir: 'C:/userData',
      bindingKey: 'telegram:acc-1:chat-9',
    });
    expect(root).toBe(
      path.join('C:/userData', 'yuna-channel-workspaces', 'telegram_acc-1_chat-9'),
    );
  });

  it('工作区身份键与 folder 前缀同源', () => {
    expect(channelWorkspaceIdentityOf('D:/Work/Demo/')).toBe(
      'folder:d:/work/demo',
    );
  });

  it('私聊未配置工作区时使用账号级控制室', () => {
    const root = resolveChannelWorkspaceRoot({
      userDataDir: 'C:/userData',
      bindingKey: 'qq:bot-1:c2c:user-1',
      channelType: 'qq',
      accountId: 'bot-1',
      chatKind: 'direct',
    });
    expect(root).toBe(
      path.join('C:/userData', 'yuna-channel-workspaces', 'qq_bot-1', 'supervisor'),
    );
  });

  it('群聊使用独立群沙箱且忽略默认工作区', () => {
    const root = resolveChannelWorkspaceRoot({
      defaultWorkspaceRoot: 'D:/work/main',
      userDataDir: 'C:/userData',
      bindingKey: 'qq:bot-1:group:g-1',
      channelType: 'qq',
      accountId: 'bot-1',
      chatKind: 'group',
    });
    expect(root).toBe(
      path.join(
        'C:/userData',
        'yuna-channel-workspaces',
        'qq_bot-1',
        'group',
        'qq_bot-1_group_g-1',
      ),
    );
  });
});

describe('channelThreadCore expire/LRU', () => {
  it('超过 TTL 视为过期', () => {
    const binding = makeBinding('chat-1', 'thread-1', 1000);
    expect(
      isChannelBindingExpired(binding, 1000 + CHANNEL_THREAD_BINDING_TTL_MS - 1),
    ).toBe(false);
    expect(
      isChannelBindingExpired(binding, 1000 + CHANNEL_THREAD_BINDING_TTL_MS + 1),
    ).toBe(true);
  });

  it('超容量时淘汰最久未活跃的绑定', () => {
    const bindings = [
      makeBinding('chat-1', 'thread-1', 300),
      makeBinding('chat-2', 'thread-2', 100),
      makeBinding('chat-3', 'thread-3', 200),
    ];
    expect(pickLruEvictionKeys(bindings, 2)).toEqual(['chat-2']);
  });
});

describe('channelThreadCore parseStored', () => {
  it('合法对象解析成功并重算 key', () => {
    const parsed = parseStoredChannelBinding({
      channelType: 'telegram',
      accountId: 'acc-1',
      externalChatId: 'chat-1',
      threadId: 'thread-1',
      yunaWinId: 'channel-win:telegram:acc-1',
      workspaceRoot: 'D:/work/demo',
      workspaceIdentity: 'folder:d:/work/demo',
      chatKind: 'direct',
      createdAt: 1,
      lastActiveAt: 2,
      status: 'active',
    });
    expect(parsed?.key).toBe('telegram:acc-1:chat-1');
    expect(parsed?.lastActiveAt).toBe(2);
  });

  it('缺字段或类型错误返回 null', () => {
    expect(parseStoredChannelBinding(null)).toBeNull();
    expect(parseStoredChannelBinding({ threadId: 1 })).toBeNull();
    expect(
      parseStoredChannelBinding({
        channelType: 'telegram',
        accountId: 'acc-1',
        externalChatId: 'chat-1',
        threadId: 'thread-1',
        yunaWinId: 'win',
        workspaceRoot: 'D:/work/demo',
        workspaceIdentity: 'folder:d:/work/demo',
        chatKind: 'direct',
        createdAt: 'bad',
        lastActiveAt: 2,
        status: 'active',
      }),
    ).toBeNull();
  });
});
