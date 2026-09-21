// info basicsProjectGroup 测试
// info better-sqlite3 原生模块按 Electron ABI 编译，系统 Node 下 jest 无法加载（与 binaryChangeBroadcast 测试的隔离策略一致），
// info 以内存实现替换 KnexDatabase：用 Map 模拟两张表，校验 CRUD 编排、全量覆盖、级联解绑、组内去重与入参校验逻辑

// info 内存表结构
type Row = Record<string, unknown>;

// info 内存数据库（模拟 KnexDatabase 消费的最小接口）
const groupTable: Row[] = [];
const memberTable: Row[] = [];
let groupIdSeq = 0;
let memberIdSeq = 0;

// info 重置内存表（每个用例前调用）
function resetTables(): void {
  groupTable.length = 0;
  memberTable.length = 0;
  groupIdSeq = 0;
  memberIdSeq = 0;
}

// info 项目主表内存数据（projectId 存在性校验与 JOIN 摘要用）
const projectTable: Row[] = [];

function resetProjects(): void {
  projectTable.length = 0;
}

jest.mock('../../../../sqlite3/knex', () => ({
  KnexDatabase: {
    // info 建表：内存实现无 schema，直接跳过
    create: jest.fn().mockResolvedValue(undefined),
    register: jest.fn(),
    // info 事务：直接同步执行 handler
    transaction: async (handler: (trx: unknown) => Promise<unknown>) =>
      handler({}),
    // info 插入：按表名路由到内存表，返回自增 id
    insertSql: async ({
      name,
      data,
    }: {
      name: string;
      data: Row | Row[];
    }) => {
      if (name === 'PROJECT_GROUP_STORE') {
        const rows = Array.isArray(data) ? data : [data];
        const ids = rows.map((row) => {
          groupIdSeq += 1;
          groupTable.push({ ...row, id: groupIdSeq });
          return groupIdSeq;
        });
        return Array.isArray(data) ? ids : ids[0];
      }
      const rows = Array.isArray(data) ? data : [data];
      const ids = rows.map((row) => {
        memberIdSeq += 1;
        memberTable.push({ ...row, id: memberIdSeq });
        return memberIdSeq;
      });
      return Array.isArray(data) ? ids : ids[0];
    },
    // info 查询：支持 where 等值/IN/like 与分页（够测试用例使用的子集）
    getSql: async (props: {
      name: string;
      where?: unknown[];
      andWhere?: [string, string, ...unknown[]][];
      page?: number | string;
      pageSize?: number | string;
      select?: string[];
      leftJoin?: [string, string, string][];
      orderBy?: [string, string] | [string, string, string];
    }) => {
      const isGroup = props.name === 'PROJECT_GROUP_STORE';
      const source = isGroup ? groupTable : memberTable;
      let rows = [...source];
      // info where IN 过滤（['groupId','IN',ids] / ['id','IN',ids]）
      if (
        Array.isArray(props.where) &&
        props.where[1] === 'IN' &&
        Array.isArray(props.where[2])
      ) {
        const field = props.where[0] as string;
        const ids = props.where[2] as unknown[];
        rows = rows.filter((row) => ids.includes(row[field]));
      } else if (Array.isArray(props.where) && props.where.length >= 2) {
        const field = props.where[0] as string;
        const value = props.where[1];
        rows = rows.filter((row) => row[field] === value);
      }
      // info andWhere like 过滤（keyword 搜索）
      if (props.andWhere?.length) {
        for (const cond of props.andWhere) {
          const [field, op, value] = cond;
          if (op === 'like') {
            const kw = String(value).replace(/%/g, '').toLowerCase();
            rows = rows.filter((row) =>
              String(row[field] ?? '')
                .toLowerCase()
                .includes(kw),
            );
          }
        }
      }
      // info leftJoin project 主表补充摘要字段（detail 场景）
      if (props.leftJoin?.length && !isGroup) {
        rows = rows.map((row) => {
          const project = projectTable.find((p) => p.id === row.projectId);
          return {
            ...row,
            projectName: project?.projectName ?? null,
            projectType: project?.projectType ?? null,
            projectLocalPath: project?.projectLocalPath ?? null,
          };
        });
      }
      const total = rows.length;
      const page = Number(props.page ?? 1);
      const pageSize = Number(props.pageSize ?? (rows.length || 1));
      const start = (page - 1) * pageSize;
      const list = rows.slice(start, start + pageSize);
      return { list, page, pageSize, total };
    },
    // info 更新：按 id 更新主表行
    updateSql: async ({
      name,
      data,
      id,
    }: {
      name: string;
      data: Row;
      id: number;
    }) => {
      if (name !== 'PROJECT_GROUP_STORE') return true;
      const row = groupTable.find((g) => g.id === id);
      if (row) Object.assign(row, data);
      return true;
    },
    // info 删除：按 where [field, value] 或 id
    deleteSql: async ({
      name,
      where,
      id,
    }: {
      name: string;
      where?: unknown[];
      id?: number;
    }) => {
      const target = name === 'PROJECT_GROUP_STORE' ? groupTable : memberTable;
      if (id !== undefined) {
        const idx = target.findIndex((row) => row.id === id);
        if (idx >= 0) target.splice(idx, 1);
      } else if (Array.isArray(where)) {
        const field = where[0] as string;
        for (let i = target.length - 1; i >= 0; i--) {
          if (target[i][field] === where[1]) target.splice(i, 1);
        }
      }
      return true;
    },
    // info 按 id 查单行
    getById: async ({ name, id }: { name: string; id: number }) => {
      const target = name === 'PROJECT_GROUP_STORE' ? groupTable : memberTable;
      return target.find((row) => row.id === id);
    },
  },
}));

// info 项目主表存在性校验走 querySql，指向 project 表的内存实现
jest.mock('../basicsProject', () => ({
  BasicsProject: {
    querySql: async (props: { where?: unknown[] }) => {
      const ids =
        Array.isArray(props.where) && props.where[1] === 'IN'
          ? (props.where[2] as unknown[])
          : [];
      return {
        list: projectTable.filter((p) => ids.includes(p.id)),
        total: 0,
        page: 1,
        pageSize: 1000,
      };
    },
  },
}));

import {
  BasicsProjectGroup,
  validateGroupInput,
} from '../basicsProjectGroup';
import type {
  CreateProjectGroupRequest,
  EditProjectGroupRequest,
} from '../../../types/project/groupTypes';

// info 造项目数据
function seedProjects(): void {
  projectTable.push(
    { id: 1, projectName: 'web', projectType: 'web', projectLocalPath: 'D:/web' },
    { id: 2, projectName: 'api', projectType: 'java', projectLocalPath: 'D:/api' },
  );
}

describe('validateGroupInput 校验矩阵', () => {
  // info 每个用例前重置内存表
  beforeEach(() => {
    resetTables();
    resetProjects();
    seedProjects();
  });

  // info 名称空拒绝
  it('name 为空抛错', async () => {
    await expect(
      validateGroupInput({ name: '  ', members: [] }),
    ).rejects.toThrow();
  });

  // info 名称超长拒绝
  it('name 超过 50 字抛错', async () => {
    await expect(
      validateGroupInput({ name: 'x'.repeat(51), members: [] }),
    ).rejects.toThrow();
  });

  // info remark 空拒绝
  it('成员 remark 为空抛错', async () => {
    await expect(
      validateGroupInput({
        name: '组',
        members: [{ projectId: 1, remark: '  ', role: 'backend' }],
      }),
    ).rejects.toThrow();
  });

  // info remark 超长拒绝
  it('成员 remark 超过 200 字抛错', async () => {
    await expect(
      validateGroupInput({
        name: '组',
        members: [{ projectId: 1, remark: 'x'.repeat(201), role: 'backend' }],
      }),
    ).rejects.toThrow();
  });

  // info role 空拒绝
  it('成员 role 为空抛错', async () => {
    await expect(
      validateGroupInput({
        name: '组',
        members: [{ projectId: 1, remark: '说明', role: '' }],
      }),
    ).rejects.toThrow();
  });

  // info 组内重复 projectId 拒绝
  it('members 内重复 projectId 抛错', async () => {
    await expect(
      validateGroupInput({
        name: '组',
        members: [
          { projectId: 1, remark: 'a', role: 'frontend' },
          { projectId: 1, remark: 'b', role: 'backend' },
        ],
      }),
    ).rejects.toThrow();
  });

  // info 合法输入通过
  it('合法输入不抛错', async () => {
    await expect(
      validateGroupInput({
        name: '电商业务',
        members: [{ projectId: 1, remark: '前台', role: 'frontend' }],
      }),
    ).resolves.toBeUndefined();
  });
});

describe('BasicsProjectGroup CRUD', () => {
  // info 每个用例前重置内存表
  beforeEach(() => {
    resetTables();
    resetProjects();
    seedProjects();
  });

  // info 创建返回自增 id 且成员落表
  it('add 创建组与成员', async () => {
    const req: CreateProjectGroupRequest = {
      name: '电商业务',
      description: '全链路',
      members: [
        { projectId: 1, remark: '前台', role: 'frontend' },
        { projectId: 2, remark: '订单服务', role: 'backend' },
      ],
    };
    const id = await BasicsProjectGroup.add(req);
    expect(id).toBe(1);
    expect(groupTable).toHaveLength(1);
    expect(memberTable).toHaveLength(2);
  });

  // info 分页聚合 memberCount 与 typeIcons 去重
  it('query 聚合 memberCount/typeIcons', async () => {
    projectTable.push({
      id: 3,
      projectName: 'h5',
      projectType: 'web',
      projectLocalPath: 'D:/h5',
    });
    await BasicsProjectGroup.add({
      name: '组A',
      members: [
        { projectId: 1, remark: 'a', role: 'frontend' },
        { projectId: 3, remark: 'b', role: 'frontend' },
      ],
    });
    const res = await BasicsProjectGroup.query({ page: 1, pageSize: 20 });
    expect(res.total).toBe(1);
    expect(res.list[0].memberCount).toBe(2);
    expect(res.list[0].typeIcons).toEqual(['web']);
  });

  // info keyword 模糊搜索
  it('query keyword 过滤 name', async () => {
    await BasicsProjectGroup.add({ name: '电商业务' });
    await BasicsProjectGroup.add({ name: '中台服务' });
    const hit = await BasicsProjectGroup.query({
      page: 1,
      pageSize: 20,
      keyword: '电商',
    });
    expect(hit.total).toBe(1);
    expect(hit.list[0].name).toBe('电商业务');
  });

  // info 详情返回项目摘要
  it('detail 返回成员项目摘要', async () => {
    const id = await BasicsProjectGroup.add({
      name: '组',
      members: [{ projectId: 2, remark: '后端', role: 'backend' }],
    });
    const detail = await BasicsProjectGroup.detail(id);
    expect(detail.members).toHaveLength(1);
    expect(detail.members[0].projectName).toBe('api');
  });

  // info 编辑全量覆盖：旧成员删除新成员生效
  it('edit 全量覆盖成员', async () => {
    const id = await BasicsProjectGroup.add({
      name: '组',
      members: [{ projectId: 1, remark: '旧', role: 'frontend' }],
    });
    const req: EditProjectGroupRequest = {
      id,
      name: '组',
      members: [{ projectId: 2, remark: '新', role: 'backend' }],
    };
    await BasicsProjectGroup.edit(req);
    const detail = await BasicsProjectGroup.detail(id);
    expect(detail.members).toHaveLength(1);
    expect(detail.members[0].projectId).toBe(2);
    expect(detail.members[0].remark).toBe('新');
  });

  // info 删除组级联清空成员
  it('remove 级联删除成员', async () => {
    const id = await BasicsProjectGroup.add({
      name: '组',
      members: [{ projectId: 1, remark: 'a', role: 'frontend' }],
    });
    await BasicsProjectGroup.remove(id);
    expect(groupTable).toHaveLength(0);
    expect(memberTable).toHaveLength(0);
  });

  // info 编辑不存在的组抛错
  it('edit 不存在的组抛错', async () => {
    await expect(
      BasicsProjectGroup.edit({
        id: 999,
        name: '幽灵',
        members: [],
      }),
    ).rejects.toThrow();
  });

  // info 预留反查：按项目查所在组
  it('queryGroupsByProject 返回所在组', async () => {
    await BasicsProjectGroup.add({
      name: '组A',
      members: [{ projectId: 1, remark: 'a', role: 'frontend' }],
    });
    await BasicsProjectGroup.add({
      name: '组B',
      members: [{ projectId: 2, remark: 'b', role: 'backend' }],
    });
    const groups = await BasicsProjectGroup.queryGroupsByProject(1);
    expect(groups).toHaveLength(1);
    expect(groups[0].name).toBe('组A');
  });
});

// info setTop：置顶/取消置顶编排
describe('setTop', () => {
  beforeEach(() => {
    resetTables();
    resetProjects();
  });

  it('组不存在抛错', async () => {
    await expect(BasicsProjectGroup.setTop(999, 1)).rejects.toThrow(
      '项目集不存在: id=999',
    );
  });

  it('置顶成功并更新 isTop 与 updateTime，可取消', async () => {
    // info 建组（零成员）
    const id = (await BasicsProjectGroup.add({
      name: '置顶组',
      members: [],
    })) as number;
    // info 置顶
    await BasicsProjectGroup.setTop(id, 1);
    const topped = groupTable.find((g) => g.id === id);
    expect(topped?.isTop).toBe(1);
    expect(topped?.updateTime).toBeTruthy();
    // info 取消置顶
    await BasicsProjectGroup.setTop(id, 0);
    expect(groupTable.find((g) => g.id === id)?.isTop).toBe(0);
  });
});
