/**
 * 技能路由提示首渲染冻结与缓存落盘测试：
 * 命中/未命中都冻结首轮文本，后续轮次即使压缩完成也不再漂移。
 */
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';

import {
  collectCachedHints,
  type HintModelResolver,
} from '../skillHintCompressor';
import {
  clearFrozenSkillHintsForTests,
  forgetFrozenSkillHints,
  getSkillHintStore,
} from '../skillHintStore';
import {
  buildSkillHintRequest,
  buildUnusableHintKey,
} from '../skillRoutingHintCore';

/** 不触发模型调用的解析器（后台压缩静默降级） */
const noModelResolver: HintModelResolver = {
  resolveModel: () => undefined,
};

describe('技能路由提示冻结', () => {
  let root: string;

  beforeEach(async () => {
    root = await fs.mkdtemp(path.join(os.tmpdir(), 'skill-hint-freeze-'));
    clearFrozenSkillHintsForTests();
  });

  afterEach(async () => {
    clearFrozenSkillHintsForTests();
    await fs.rm(root, { recursive: true, force: true, maxRetries: 3, retryDelay: 50 });
  });

  it('首轮未命中冻结 preview，后续压缩落库不改写首轮文本', () => {
    const description = 'x'.repeat(260);
    const request = buildSkillHintRequest('demo', description);
    expect(request).toBeDefined();
    const req = request!;

    const first = collectCachedHints(root, [req], noModelResolver, 'thread-a');
    expect(first.get(req.key)).toBe(req.placeholder);

    getSkillHintStore(root).putHint(req.key, '压缩后的路由提示', 'model-a');
    const second = collectCachedHints(root, [req], noModelResolver, 'thread-a');
    expect(second.get(req.key)).toBe(req.placeholder);

    const otherThread = collectCachedHints(root, [req], noModelResolver, 'thread-b');
    expect(otherThread.get(req.key)).toBe('压缩后的路由提示');
  });

  it('回收冻结快照后新会话读取已落盘压缩结果', () => {
    const description = 'y'.repeat(260);
    const req = buildSkillHintRequest('demo', description)!;
    collectCachedHints(root, [req], noModelResolver, 'thread-a');
    getSkillHintStore(root).putHint(req.key, '落盘压缩结果', 'model-a');
    forgetFrozenSkillHints('thread-a');
    const next = collectCachedHints(root, [req], noModelResolver, 'thread-a');
    expect(next.get(req.key)).toBe('落盘压缩结果');
  });

  it('失败答案按 key+模型记忆（同模型不再重试）', () => {
    const description = 'z'.repeat(260);
    const req = buildSkillHintRequest('demo', description)!;
    const store = getSkillHintStore(root);
    store.putUnusable(req.key, 'model-a');
    expect(store.hasUnusable(req.key, 'model-a')).toBe(true);
    expect(store.hasUnusable(req.key, 'model-b')).toBe(false);
    expect(store.getHint(buildUnusableHintKey(req.key, 'model-a'))).toBe('');
  });
});
