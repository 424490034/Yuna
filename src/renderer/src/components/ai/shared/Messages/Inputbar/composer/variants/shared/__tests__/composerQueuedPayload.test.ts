// info composerQueuedPayload cwd 提取测试
// info 验证 $ workspace token 的 projectLocalPath 被提取为 cwd

import { extractWorkspaceCwd, buildComposerQueuedPayload } from '../composerQueuedPayload';
import type { ComposerSerializedToken } from '../../../types';

// info 构造 workspace token
function makeWorkspaceToken(projectPath: string): ComposerSerializedToken {
  return {
    id: 'workspace-1',
    kind: 'workspace',
    textOffset: 0,
    index: 0,
    label: 'Test Project',
    promptText: 'Test Project',
    payload: { projectLocalPath: projectPath },
  };
}

// info 构造非 workspace token
function makeOtherToken(kind: ComposerSerializedToken['kind'] = 'command'): ComposerSerializedToken {
  return {
    id: `${kind}-1`,
    kind,
    textOffset: 0,
    index: 0,
    label: kind,
    promptText: kind,
  };
}

describe('extractWorkspaceCwd', () => {
  it('从 workspace token 提取 projectLocalPath', () => {
    const cwd = extractWorkspaceCwd([makeWorkspaceToken('/project/alpha')]);
    expect(cwd).toBe('/project/alpha');
  });

  it('无 workspace token 时返回 undefined', () => {
    const cwd = extractWorkspaceCwd([makeOtherToken('command'), makeOtherToken('file')]);
    expect(cwd).toBeUndefined();
  });

  it('空 token 列表返回 undefined', () => {
    expect(extractWorkspaceCwd([])).toBeUndefined();
  });

  it('多个 workspace token 取第一个(设计上单选)', () => {
    const cwd = extractWorkspaceCwd([
      makeWorkspaceToken('/project/first'),
      makeWorkspaceToken('/project/second'),
    ]);
    expect(cwd).toBe('/project/first');
  });

  it('workspace token 无 projectLocalPath 时跳过', () => {
    const token = makeWorkspaceToken('/project/x');
    token.payload = {};
    expect(extractWorkspaceCwd([token])).toBeUndefined();
  });
});

describe('buildComposerQueuedPayload cwd 注入', () => {
  it('含 workspace token 时返回 cwd 字段', () => {
    const payload = buildComposerQueuedPayload(
      {
        text: 'hello',
        tokens: [makeWorkspaceToken('/project/alpha')],
      },
      {
        files: [],
        fileTokenId: () => 'x',
      },
    );
    expect(payload).not.toBeNull();
    expect(payload!.cwd).toBe('/project/alpha');
  });

  it('无 workspace token 时不返回 cwd 字段', () => {
    const payload = buildComposerQueuedPayload(
      {
        text: 'hello',
        tokens: [makeOtherToken('command')],
      },
      {
        files: [],
        fileTokenId: () => 'x',
      },
    );
    expect(payload).not.toBeNull();
    expect(payload!.cwd).toBeUndefined();
  });

  it('extra 载荷与 cwd 共存', () => {
    const payload = buildComposerQueuedPayload(
      {
        text: 'hello',
        tokens: [makeWorkspaceToken('/project/alpha')],
      },
      {
        files: [],
        fileTokenId: () => 'x',
        extra: () => ({ webSearch: true }),
      },
    );
    expect(payload!.cwd).toBe('/project/alpha');
    expect(payload!.webSearch).toBe(true);
  });
});
