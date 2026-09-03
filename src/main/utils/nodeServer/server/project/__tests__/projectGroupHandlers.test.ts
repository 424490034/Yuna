// info 项目集 handler 测试
// info mock store 层，聚焦 handler 编排：入参透传、projectId 存在性校验、返回结构

// info 项目集 store 内存态
const groupStoreData = {
  lastAddReq: null as unknown,
  lastEditReq: null as unknown,
  lastRemoveId: null as number | null,
  addResult: 1 as number,
  detailThrow: false as boolean,
  lastTopReq: null as unknown,
  topThrow: false as boolean,
};

// info 项目主表内存行（projectId 存在性校验）
const projectRows: { id: number }[] = [];

jest.mock('../../../store/project/basicsProjectGroup', () => ({
  BasicsProjectGroup: {
    add: jest.fn(async (req: unknown) => {
      groupStoreData.lastAddReq = req;
      return groupStoreData.addResult;
    }),
    edit: jest.fn(async (req: unknown) => {
      groupStoreData.lastEditReq = req;
      return true;
    }),
    remove: jest.fn(async (id: number) => {
      groupStoreData.lastRemoveId = id;
      return true;
    }),
    query: jest.fn(async () => ({
      list: [
        {
          id: 1,
          name: '组A',
          memberCount: 2,
          typeIcons: ['web'],
        },
      ],
      page: 1,
      pageSize: 20,
      total: 1,
    })),
    detail: jest.fn(async () => {
      if (groupStoreData.detailThrow) {
        throw new Error('项目集不存在: id=999');
      }
      return {
        id: 1,
        name: '组A',
        members: [],
      };
    }),
    setTop: jest.fn(async (id: number, isTop: number) => {
      groupStoreData.lastTopReq = { id, isTop };
      if (groupStoreData.topThrow) {
        throw new Error(`项目集不存在: id=${id}`);
      }
      return true;
    }),
  },
}));

// info mock 项目主表查询（projectId 批量存在性校验）
jest.mock('../../../store/project/basicsProject', () => ({
  BasicsProject: {
    querySql: jest.fn(async (props: { where?: unknown[] }) => {
      const ids =
        Array.isArray(props.where) && props.where[1] === 'IN'
          ? (props.where[2] as number[])
          : [];
      return {
        list: projectRows.filter((p) => ids.includes(p.id)),
        total: 0,
        page: 1,
        pageSize: 1000,
      };
    }),
  },
}));

// info 构造 LogicFuncProps 最小入参（requestBody 为 express Request，测试仅需 body 字段，由调用处断言为目标 handler 参数类型）
import { SourceEnum } from '../../../consts/router';

// info 测试用最小请求形状（仅 handler 实际消费的字段）
type TestRequest<TBody> = {
  source: SourceEnum;
  requestBody: { body: TBody };
  responseBody: Record<string, never>;
};

function makeRequest<TBody>(body: TBody): TestRequest<TBody> {
  return {
    source: SourceEnum.Request,
    requestBody: { body },
    responseBody: {},
  };
}

import createHandler from '../projectGroup/create';
import queryHandler from '../projectGroup/query';
import detailHandler from '../projectGroup/detail';
import editHandler from '../projectGroup/edit';
import delHandler from '../projectGroup/del';
import ProjectGroupTopFunc from '../projectGroup/top';
import type {
  EditProjectGroupRequest,
  QueryProjectGroupRequest,
} from '../../../types/project/groupTypes';

// info 各 handler 的入参类型（从实现反推，避免引入 express Request 完整形状）
type CreateProps = Parameters<typeof createHandler>[0];
type QueryProps = Parameters<typeof queryHandler>[0];
type DetailProps = Parameters<typeof detailHandler>[0];
type EditProps = Parameters<typeof editHandler>[0];
type DelProps = Parameters<typeof delHandler>[0];

describe('projectGroup handlers', () => {
  // info 每个用例前重置内存态
  beforeEach(() => {
    groupStoreData.lastAddReq = null;
    groupStoreData.lastEditReq = null;
    groupStoreData.lastRemoveId = null;
    groupStoreData.addResult = 1;
    groupStoreData.detailThrow = false;
    projectRows.length = 0;
    projectRows.push({ id: 1 }, { id: 2 });
  });

  // info create 正常路径返回组 id
  it('create 返回 { id }', async () => {
    const res = await createHandler(
      makeRequest({
        name: '电商业务',
        members: [{ projectId: 1, remark: '前台', role: 'frontend' }],
      }) as unknown as CreateProps,
    );
    expect(res).toEqual({ id: 1 });
  });

  // info create 传入不存在的 projectId 拒绝
  it('create projectId 不存在抛错', async () => {
    await expect(
      createHandler(
        makeRequest({
          name: '组',
          members: [{ projectId: 999, remark: '幽灵', role: 'other' }],
        }) as unknown as CreateProps,
      ),
    ).rejects.toThrow('项目不存在');
  });

  // info query 透传分页参数
  it('query 返回 list/total 结构', async () => {
    const res = await queryHandler(
      makeRequest({
        page: 1,
        pageSize: 20,
        keyword: '电商',
      } as QueryProjectGroupRequest) as unknown as QueryProps,
    );
    expect(res.list).toHaveLength(1);
    expect(res.total).toBe(1);
  });

  // info detail 正常返回
  it('detail 返回组详情', async () => {
    const res = await detailHandler(
      makeRequest({ id: 1 }) as unknown as DetailProps,
    );
    expect(res.id).toBe(1);
    expect(res.name).toBe('组A');
  });

  // info detail 组不存在抛错
  it('detail 不存在的组抛错', async () => {
    groupStoreData.detailThrow = true;
    await expect(
      detailHandler(makeRequest({ id: 999 }) as unknown as DetailProps),
    ).rejects.toThrow('项目集不存在');
  });

  // info edit 全量覆盖透传
  it('edit 透传全量 members', async () => {
    const res = await editHandler(
      makeRequest({
        id: 1,
        name: '组A',
        members: [{ projectId: 2, remark: '新', role: 'backend' }],
      } as EditProjectGroupRequest) as unknown as EditProps,
    );
    expect(res).toEqual({ ok: true });
    expect(groupStoreData.lastEditReq).toMatchObject({ id: 1 });
  });

  // info del 透传 id
  it('del 透传 id 并返回 ok', async () => {
    const res = await delHandler(
      makeRequest({ id: 1 }) as unknown as DelProps,
    );
    expect(res).toEqual({ ok: true });
    expect(groupStoreData.lastRemoveId).toBe(1);
  });
});

// info top handler：置顶切换编排
describe('top', () => {
  it('正常透传 id 与 isTop', async () => {
    const res = await ProjectGroupTopFunc({
      requestBody: { body: { id: 3, isTop: 1 } },
    } as never);
    expect(res).toEqual({ ok: true });
    expect(groupStoreData.lastTopReq).toEqual({ id: 3, isTop: 1 });
  });

  it('id 缺失抛错', async () => {
    await expect(
      ProjectGroupTopFunc({ requestBody: { body: {} } } as never),
    ).rejects.toThrow('项目集 id 不能为空');
  });

  it('isTop 非 0/1 抛错', async () => {
    await expect(
      ProjectGroupTopFunc({
        requestBody: { body: { id: 3, isTop: 2 } },
      } as never),
    ).rejects.toThrow('isTop 仅允许 0 或 1');
  });

  it('组不存在时透传 store 错误', async () => {
    groupStoreData.topThrow = true;
    await expect(
      ProjectGroupTopFunc({
        requestBody: { body: { id: 9, isTop: 1 } },
      } as never),
    ).rejects.toThrow('项目集不存在: id=9');
    groupStoreData.topThrow = false;
  });
});
