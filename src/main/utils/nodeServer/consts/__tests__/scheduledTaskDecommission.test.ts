/**
 * @jest-environment node
 */
// info 定时 Agent 任务下线回归测试
// info 校验路由常量、服务端实现、调度模块与执行入口均已下线，同时确认数据存储层保留

import fs from 'node:fs';
import path from 'node:path';

import { NodeIPCServerUrl } from '../router';

// info 仓库根目录
const REPO_ROOT = process.cwd();

/** 判断仓库内相对路径文件是否存在 */
function exists(relativePath: string): boolean {
  return fs.existsSync(path.join(REPO_ROOT, relativePath));
}

describe('定时 Agent 任务下线', () => {
  // info 路由常量中不得残留 scheduled-task 地址
  it('不应保留 scheduled-task 路由常量', () => {
    const urls = Object.values(NodeIPCServerUrl).filter(
      (value) => typeof value === 'string' && value.includes('/ai/scheduled-task'),
    );

    expect(urls).toEqual([]);
  });

  // info 服务端 handler、路由映射与执行链路文件均已删除
  it('不应保留定时任务执行链路实现', () => {
    const removedFiles = [
      'src/main/utils/nodeServer/server/ai/scheduledTask.ts',
      'src/main/utils/nodeServer/router/ai/scheduledTask.ts',
      'src/main/utils/aiRuntime/agents/AgentJobsService.ts',
      'src/main/utils/aiRuntime/agents/agentTaskJobHandler.ts',
      'src/main/utils/aiRuntime/agents/runAgentTask.ts',
      'src/main/utils/aiRuntime/agentSession/startAgentSessionRun.ts',
    ];

    for (const file of removedFiles) {
      expect(exists(file)).toBe(false);
    }
  });

  // info 任务表存储与既有数据保留，不做迁移
  it('应保留定时任务数据存储', () => {
    expect(exists('src/main/utils/nodeServer/store/ai/scheduledTask.ts')).toBe(true);
  });
});
