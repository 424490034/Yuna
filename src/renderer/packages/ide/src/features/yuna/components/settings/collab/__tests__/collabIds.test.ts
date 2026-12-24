/**
 * collabIds — 连接令牌仅内存持有，不写入窗口存储。
 */
import {
  COLLAB_GUEST_TOKEN_KEY,
  COLLAB_HOST_TOKEN_KEY,
  readCollabToken,
  writeCollabToken,
} from '../../../../../../../../agent-chat/src/components/settings/collab/collabIds';

describe('collabIds 连接令牌', () => {
  afterEach(() => {
    writeCollabToken(COLLAB_HOST_TOKEN_KEY, '');
    writeCollabToken(COLLAB_GUEST_TOKEN_KEY, '');
  });

  it('写入后可读取，清除后返回空串', () => {
    writeCollabToken(COLLAB_HOST_TOKEN_KEY, 'host-token');
    expect(readCollabToken(COLLAB_HOST_TOKEN_KEY)).toBe('host-token');

    writeCollabToken(COLLAB_HOST_TOKEN_KEY, '');
    expect(readCollabToken(COLLAB_HOST_TOKEN_KEY)).toBe('');
  });

  it('host 与 guest 令牌互相隔离', () => {
    writeCollabToken(COLLAB_HOST_TOKEN_KEY, 'host-token');
    writeCollabToken(COLLAB_GUEST_TOKEN_KEY, 'guest-token');

    expect(readCollabToken(COLLAB_HOST_TOKEN_KEY)).toBe('host-token');
    expect(readCollabToken(COLLAB_GUEST_TOKEN_KEY)).toBe('guest-token');
  });

  it('不写入 sessionStorage（令牌不落窗口存储）', () => {
    const before = window.sessionStorage.length;

    writeCollabToken(COLLAB_HOST_TOKEN_KEY, 'host-token');
    expect(readCollabToken(COLLAB_HOST_TOKEN_KEY)).toBe('host-token');

    expect(window.sessionStorage.getItem(COLLAB_HOST_TOKEN_KEY)).toBeNull();
    expect(window.sessionStorage.length).toBe(before);
  });
});
