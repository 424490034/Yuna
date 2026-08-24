/**
 * 知识库全流程测试
 *
 * group create/list/rename/delete；knowledge create(特殊字符)/list/detail/edit/
 * reindex/progress；item add/list/stats/del；chunk/list；vector-model/list；
 * search 特殊字符查询。
 *
 * 副作用隔离：所有创建数据带 TEST_ 前缀，rootPath 用系统临时目录，afterAll 清理。
 */

import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { resolveServerPort } from './helpers/serverEnv';
import { postApi } from './helpers/http';
import { MERGED_INPUTS } from './helpers/fixtures';

const KB_NAME = `TEST_知识库_@#$+${Date.now()}`;

describe('知识库全流程 /ai/knowledge', () => {
  let port: number | null = null;
  let serviceDown = false;
  let groupId = '';
  let baseId = 0;
  let itemId = '';
  const tmpDir = mkdtempSync(join(tmpdir(), 'TEST_KB_'));
  const cleanupIds: number[] = [];

  beforeAll(async () => {
    port = await resolveServerPort();
    serviceDown = port === null;
    if (serviceDown) {
      console.warn(
        '[06] nodeServer 不可用，知识库测试整组跳过。请启动应用后重试。',
      );
    }
  }, 130_000);

  afterAll(async () => {
    if (serviceDown || port === null) {
      return;
    }
    // 清理知识库（含分组）
    for (const id of cleanupIds) {
      await postApi(port, '/ai/knowledge/del', { id }, 15_000);
    }
    if (groupId) {
      await postApi(port, '/ai/knowledge/group/delete', { id: groupId }, 15_000);
    }
    rmSync(tmpDir, { recursive: true, force: true });
  }, 60_000);

  it('group create/list/rename/delete 全链', async () => {
    if (serviceDown || port === null) {
      return;
    }
    // 创建分组
    const created = await postApi(port, '/ai/knowledge/group/create', {
      name: `TEST_分组_${MERGED_INPUTS[1]}`,
    }, 15_000);
    expect(created.status).toBe(200);
    // 分组 id 为 UUID 字符串，返回在顶层
    const gid = String((created.data as { id?: unknown })?.id ?? '');
    expect(gid.length).toBeGreaterThan(0);
    groupId = gid;

    // 列表包含
    const listed = await postApi(port, '/ai/knowledge/group/list', {}, 15_000);
    expect(listed.status).toBe(200);

    // 重命名（特殊字符）
    const renamed = await postApi(port, '/ai/knowledge/group/rename', {
      id: gid,
      name: 'TEST_分组_重命名@#$+',
    }, 15_000);
    expect(renamed.status).toBe(200);

    // 删除
    const deleted = await postApi(port, '/ai/knowledge/group/delete', {
      id: gid,
    }, 15_000);
    expect(deleted.status).toBe(200);
    groupId = '';
  }, 90_000);

  it('knowledge create/list/detail/edit/reindex/progress 全链', async () => {
    if (serviceDown || port === null) {
      return;
    }
    // 创建知识库（特殊字符名，rootPath 指向临时目录）
    const created = await postApi(port, '/ai/knowledge/create', {
      name: KB_NAME,
      rootPath: tmpDir,
      chunkSize: 200,
      chunkOverlap: 20,
    }, 30_000);
    expect(created.status).toBe(200);
    // 知识库 id 为数字，返回在顶层
    const createdId = Number((created.data as { id?: unknown })?.id);
    expect(Number.isFinite(createdId) && createdId > 0).toBe(true);
    baseId = createdId;
    cleanupIds.push(baseId);

    // 列表包含
    const listed = await postApi(port, '/ai/knowledge/list', {
      page: 1,
      pageSize: 50,
      name: 'TEST_',
    }, 15_000);
    expect(listed.status).toBe(200);

    // 详情
    const detail = await postApi(port, '/ai/knowledge/detail', { id: baseId }, 15_000);
    expect(detail.status).toBe(200);

    // 编辑（特殊字符名）
    const edited = await postApi(port, '/ai/knowledge/edit', {
      id: baseId,
      name: `${KB_NAME}_edited`,
    }, 15_000);
    expect(edited.status).toBe(200);

    // reindex
    const reindexed = await postApi(port, '/ai/knowledge/reindex', {
      baseId,
    }, 30_000);
    expect(reindexed.status).toBe(200);

    // progress
    const progress = await postApi(port, '/ai/knowledge/progress', {
      baseId,
    }, 15_000);
    expect(progress.status).toBe(200);
  }, 120_000);

  it('item add/list/stats/del 全链', async () => {
    if (serviceDown || port === null) {
      return;
    }
    if (baseId <= 0) {
      return; // 前置 create 失败时跳过
    }
    // 添加条目（特殊字符内容，source=note 使用 noteContent）
    const added = await postApi(port, '/ai/knowledge/item/add', {
      baseId,
      name: 'TEST_知识项_@#$+',
      source: 'note',
      noteContent: `TEST_条目内容_@#$+ 特殊字符 ${MERGED_INPUTS[0]}`,
    }, 30_000);
    expect(added.status).toBe(200);
    // 返回结构 { itemId: string, name }
    const newItemId = String(
      (added.data as { itemId?: unknown })?.itemId ?? '',
    );
    expect(newItemId.length).toBeGreaterThan(0);
    itemId = newItemId;

    // 列表
    const listed = await postApi(port, '/ai/knowledge/item/list', {
      baseId,
      page: 1,
      pageSize: 20,
    }, 15_000);
    expect(listed.status).toBe(200);

    // 统计
    const stats = await postApi(port, '/ai/knowledge/item/stats', {
      baseId,
    }, 15_000);
    expect(stats.status).toBe(200);

    // 删除条目
    const deleted = await postApi(port, '/ai/knowledge/item/del', {
      id: itemId,
      baseId,
    }, 15_000);
    expect(deleted.status).toBe(200);
  }, 120_000);

  it('item add 严格 baseId 校验（空串/null/缺失返回 400）', async () => {
    if (serviceDown || port === null) {
      return;
    }
    // 空串 baseId：严格类型校验拦截，不得穿透为 0 进入业务层
    const empty = await postApi(port, '/ai/knowledge/item/add', {
      baseId: '',
      name: 'TEST_非法baseId',
      source: 'note',
      noteContent: 'x',
    }, 15_000);
    expect(empty.status).toBe(400);

    // null baseId
    const nil = await postApi(port, '/ai/knowledge/item/add', {
      baseId: null,
      name: 'TEST_非法baseId',
      source: 'note',
      noteContent: 'x',
    }, 15_000);
    expect(nil.status).toBe(400);

    // 缺失 baseId
    const missing = await postApi(port, '/ai/knowledge/item/add', {
      name: 'TEST_非法baseId',
      source: 'note',
      noteContent: 'x',
    }, 15_000);
    expect(missing.status).toBe(400);

    // 合法数字 baseId（存在时）应正常通过校验
    if (baseId > 0) {
      const ok = await postApi(port, '/ai/knowledge/item/add', {
        baseId,
        name: 'TEST_合法baseId',
        source: 'note',
        noteContent: 'x',
      }, 30_000);
      expect(ok.status).toBe(200);
    }
  }, 60_000);

  it('chunk/list 返回结构', async () => {
    if (serviceDown || port === null) {
      return;
    }
    if (baseId <= 0 || !itemId) {
      return;
    }
    // chunk/list 以 itemId 为必填参数
    const { status, data } = await postApi(port, '/ai/knowledge/chunk/list', {
      itemId: String(itemId),
    }, 15_000);
    expect(status).toBe(200);
    expect(typeof data).toBe('object');
  }, 20_000);

  it('vector-model/list 返回结构', async () => {
    if (serviceDown || port === null) {
      return;
    }
    const { status, data } = await postApi(port, '/ai/knowledge/vector-model/list', {}, 15_000);
    expect(status).toBe(200);
    expect(typeof data).toBe('object');
  }, 20_000);

  it('search 特殊字符查询返回数组结构', async () => {
    if (serviceDown || port === null) {
      return;
    }
    if (baseId <= 0) {
      return;
    }
    const queries = ['+', '@#$', MERGED_INPUTS[0], '你好'];
    for (const query of queries) {
      const { status, data } = await postApi(port, '/ai/knowledge/search', {
        query,
        knowledgeBaseId: baseId,
        topK: 5,
      }, 20_000);
      expect(status).toBeLessThan(500);
      expect(typeof data).toBe('object');
    }
  }, 60_000);
});
