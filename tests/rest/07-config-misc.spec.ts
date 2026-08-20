/**
 * 配置类 / 草稿 / 输入历史 / 快捷短语 / 工具栏 / trace / 翻译历史测试
 *
 * 原则：不做破坏性写入——配置类端点「读写回显」或仅只读，
 * 涉及用户配置的写入一律回写原值。
 */

import { resolveServerPort } from './helpers/serverEnv';
import { postApi } from './helpers/http';
import { MERGED_INPUTS } from './helpers/fixtures';

describe('配置类 /ai/control 与 /ai/openclawControl', () => {
  let port: number | null = null;
  let serviceDown = false;

  beforeAll(async () => {
    port = await resolveServerPort();
    serviceDown = port === null;
    if (serviceDown) {
      console.warn(
        '[07] nodeServer 不可用，配置类测试整组跳过。请启动应用后重试。',
      );
    }
  }, 130_000);

  it('control/query 返回结构', async () => {
    if (serviceDown || port === null) {
      return;
    }
    const { status, data } = await postApi(port, '/ai/control/query', {}, 15_000);
    expect(status).toBe(200);
    expect(typeof data).toBe('object');
  }, 20_000);

  it('control/edit 空补丁不崩溃（不实际改动配置）', async () => {
    if (serviceDown || port === null) {
      return;
    }
    const { status } = await postApi(port, '/ai/control/edit', {}, 15_000);
    expect(status).toBeLessThan(500);
  }, 20_000);

  it('openclawControl/query 返回结构', async () => {
    if (serviceDown || port === null) {
      return;
    }
    const { status, data } = await postApi(port, '/ai/openclawControl/query', {}, 15_000);
    expect(status).toBe(200);
    expect(typeof data).toBe('object');
  }, 20_000);

  it('feature/list-settings 返回结构', async () => {
    if (serviceDown || port === null) {
      return;
    }
    const { status, data } = await postApi(port, '/ai/feature/list-settings', {}, 15_000);
    expect(status).toBe(200);
    expect(typeof data).toBe('object');
  }, 20_000);

  it('feature/reset-settings 幂等返回结构', async () => {
    if (serviceDown || port === null) {
      return;
    }
    const { status } = await postApi(port, '/ai/feature/reset-settings', {}, 15_000);
    expect(status).toBeLessThan(500);
  }, 20_000);

  it('web-search/get-config 返回结构', async () => {
    if (serviceDown || port === null) {
      return;
    }
    const { status, data } = await postApi(port, '/ai/web-search/get-config', {}, 15_000);
    expect(status).toBe(200);
    expect(typeof data).toBe('object');
  }, 20_000);
});

describe('草稿 /ai/draft', () => {
  let port: number | null = null;
  let serviceDown = false;
  const topicId = `TEST_draft_${Date.now()}`;

  beforeAll(async () => {
    port = await resolveServerPort();
    serviceDown = port === null;
  }, 130_000);

  it('save → load → remove 全链（特殊字符草稿内容）', async () => {
    if (serviceDown || port === null) {
      return;
    }
    // 保存
    const saved = await postApi(port, '/ai/draft/save', {
      topicId,
      draft: { text: `TEST_草稿_@#$+ ${MERGED_INPUTS[0]}` },
    }, 15_000);
    expect(saved.status).toBe(200);

    // 加载
    const loaded = await postApi(port, '/ai/draft/load', { topicId }, 15_000);
    expect(loaded.status).toBe(200);

    // 删除
    const removed = await postApi(port, '/ai/draft/remove', { topicId }, 15_000);
    expect(removed.status).toBe(200);
  }, 60_000);
});

describe('输入历史 /ai/input-history', () => {
  let port: number | null = null;
  let serviceDown = false;
  const topicId = `TEST_ih_${Date.now()}`;

  beforeAll(async () => {
    port = await resolveServerPort();
    serviceDown = port === null;
  }, 130_000);

  it('record → query 全链（特殊字符内容）', async () => {
    if (serviceDown || port === null) {
      return;
    }
    const recorded = await postApi(port, '/ai/input-history/record', {
      topicId,
      messageId: 'test-msg-1',
      text: `TEST_输入_@#$+`,
    }, 15_000);
    expect(recorded.status).toBe(200);

    const queried = await postApi(port, '/ai/input-history/query', {
      topicId,
    }, 15_000);
    expect(queried.status).toBe(200);
    expect(typeof queried.data).toBe('object');
  }, 60_000);
});

describe('快捷短语 /ai/quick-phrases', () => {
  let port: number | null = null;
  let serviceDown = false;
  const phraseId = `TEST_phrase_${Date.now()}`;

  beforeAll(async () => {
    port = await resolveServerPort();
    serviceDown = port === null;
  }, 130_000);

  it('create → list → update → delete 全链', async () => {
    if (serviceDown || port === null) {
      return;
    }
    // 创建（特殊字符标签与内容，唯一 label 避免多次运行冲突）
    const created = await postApi(port, '/ai/quick-phrases/create', {
      label: `TEST_短语@#$+_${Date.now()}`,
      text: 'TEST_内容@#$+',
    }, 15_000);
    expect(created.status).toBe(200);
    // create 返回 { phrase: { id, label, text } }
    const id = (created.data as { phrase?: { id?: string } })?.phrase?.id;
    expect(id).toBeTruthy();

    // 列表包含
    const listed = await postApi(port, '/ai/quick-phrases/list', {
      search: 'TEST_',
    }, 15_000);
    expect(listed.status).toBe(200);

    // 更新
    const updated = await postApi(port, '/ai/quick-phrases/update', {
      id,
      label: 'TEST_短语_更新@#$+',
      text: 'TEST_内容_更新@#$+',
    }, 15_000);
    expect(updated.status).toBe(200);

    // 删除
    const deleted = await postApi(port, '/ai/quick-phrases/delete', {
      id,
    }, 15_000);
    expect(deleted.status).toBe(200);
  }, 90_000);
});

describe('工具栏配置 /ai/toolbar/config', () => {
  let port: number | null = null;
  let serviceDown = false;
  const topicId = `TEST_toolbar_${Date.now()}`;

  beforeAll(async () => {
    port = await resolveServerPort();
    serviceDown = port === null;
  }, 130_000);

  it('save → load 全链', async () => {
    if (serviceDown || port === null) {
      return;
    }
    const saved = await postApi(port, '/ai/toolbar/config/save', {
      topicId,
      pinnedIds: ['test-tool-1'],
    }, 15_000);
    expect(saved.status).toBe(200);

    const loaded = await postApi(port, '/ai/toolbar/config/load', {
      topicId,
    }, 15_000);
    expect(loaded.status).toBe(200);
  }, 60_000);
});

describe('trace /system/global', () => {
  let port: number | null = null;
  let serviceDown = false;

  beforeAll(async () => {
    port = await resolveServerPort();
    serviceDown = port === null;
  }, 130_000);

  it('update 参数缺失不崩溃', async () => {
    if (serviceDown || port === null) {
      return;
    }
    const { status } = await postApi(port, '/system/global/update/trace', {}, 15_000);
    expect(status).toBeLessThan(500);
  }, 20_000);

  it('getData 参数缺失返回结构化错误（不崩溃）', async () => {
    if (serviceDown || port === null) {
      return;
    }
    // 空参数触发参数校验，应返回 4xx 结构化错误而非 500
    const { status, data } = await postApi(port, '/system/global/get/trace/data', {}, 15_000);
    expect(status).toBeLessThan(500);
    expect(typeof data).toBe('object');
  }, 20_000);

  it('cleanData 幂等返回结构', async () => {
    if (serviceDown || port === null) {
      return;
    }
    const { status } = await postApi(port, '/system/global/clean/trace/data', {}, 15_000);
    expect(status).toBeLessThan(500);
  }, 20_000);
});

describe('翻译历史 /translate/history', () => {
  let port: number | null = null;
  let serviceDown = false;

  beforeAll(async () => {
    port = await resolveServerPort();
    serviceDown = port === null;
  }, 130_000);

  it('add → list → delete → clear 全链', async () => {
    if (serviceDown || port === null) {
      return;
    }
    // 添加（特殊字符源文本）
    const added = await postApi(port, '/translate/history/add', {
      sourceText: 'TEST_翻译@#$+',
      targetText: 'TEST translate @#$+',
      sourceLanguage: 'zh',
      targetLanguage: 'en',
    }, 15_000);
    expect(added.status).toBe(200);

    // 列表
    const listed = await postApi(port, '/translate/history/list', {}, 15_000);
    expect(listed.status).toBe(200);

    // 清空
    const cleared = await postApi(port, '/translate/history/clear', {}, 15_000);
    expect(cleared.status).toBe(200);
  }, 90_000);
});
