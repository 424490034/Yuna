/**
 * speculativeReadToolBinding 单元测试：资格评估防线、认领包装（命中复用/未命中回退/无 id 直通）、
 * 推测读作用域跳过 seen 登记、提交回调。
 */
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { hasSeenCurrentVersion, readFileTextWithFingerprintCache } from '../ideReadFileCache';
import { runInSpeculativeReadScope } from '../speculativeReadScope';
import {
  assessSpeculativeReadArgs,
  createSpeculativeReadToolBinding,
  pathKeyForSpeculativeReadTool,
  type SpeculativeReadToolBinding,
} from '../speculativeReadToolBinding';
import { SpeculativeOperationCoordinator } from '../speculativeExecutionCore';

describe('speculativeReadToolBinding', () => {
  const workspaceRoot = path.join(os.tmpdir(), 'spec-read-binding-ws');

  describe('assessSpeculativeReadArgs / pathKeyForSpeculativeReadTool', () => {
    it('路径字段映射：read_file→relPath、read→path、其他 undefined', () => {
      expect(pathKeyForSpeculativeReadTool('read_file')).toBe('relPath');
      expect(pathKeyForSpeculativeReadTool('read')).toBe('path');
      expect(pathKeyForSpeculativeReadTool('write_file')).toBeUndefined();
    });

    it('仅单路径字段适格；复杂参数/URL/根外/二进制扩展拒绝', () => {
      const eligible = assessSpeculativeReadArgs({
        name: 'read_file',
        args: { relPath: 'src/a.ts' },
        workspaceRoot,
      });
      expect(eligible.eligible).toBe(true);
      if (eligible.eligible && eligible.effect.kind === 'local_read') {
        expect(eligible.effect.resources[0]?.path).toBe(path.resolve(workspaceRoot, 'src/a.ts'));
      }
      expect(
        assessSpeculativeReadArgs({
          name: 'read_file',
          args: { relPath: 'src/a.ts', offset: 2 },
          workspaceRoot,
        }),
      ).toEqual({ eligible: false, reason: 'non_trivial_args' });
      expect(
        assessSpeculativeReadArgs({
          name: 'read_file',
          args: { relPath: 'https://x/a.ts' },
          workspaceRoot,
        }).eligible,
      ).toBe(false);
      expect(
        assessSpeculativeReadArgs({
          name: 'read_file',
          args: { relPath: '../outside.ts' },
          workspaceRoot,
        }),
      ).toEqual({ eligible: false, reason: 'outside_workspace' });
      expect(
        assessSpeculativeReadArgs({
          name: 'read_file',
          args: { relPath: 'assets/pic.png' },
          workspaceRoot,
        }),
      ).toEqual({ eligible: false, reason: 'binary_extension' });
      expect(
        assessSpeculativeReadArgs({
          name: 'read_file',
          args: { relPath: '' },
          workspaceRoot,
        }),
      ).toEqual({ eligible: false, reason: 'invalid_path' });
      expect(
        assessSpeculativeReadArgs({ name: 'glob', args: {}, workspaceRoot }),
      ).toEqual({ eligible: false, reason: 'unsupported_tool' });
    });
  });

  describe('认领包装', () => {
    let executeCalls: Array<Record<string, unknown>> = [];
    let committed: Array<{ args: Record<string, unknown>; result: unknown }> = [];
    let lookup: () => SpeculativeOperationCoordinator | undefined = () => undefined;
    let binding: SpeculativeReadToolBinding;

    beforeEach(() => {
      executeCalls = [];
      committed = [];
      lookup = () => undefined;
      const created = createSpeculativeReadToolBinding({
        name: 'read_file',
        tool: {
          description: 'kept-description',
          execute: async (input: Record<string, unknown>) => {
            executeCalls.push(input);
            return `content:${String(input.relPath)}`;
          },
        },
        workspaceRoot,
        lookupCoordinator: () => lookup(),
        onCommitted: (args, result) => committed.push({ args, result }),
      });
      if (!created) {
        throw new Error('绑定创建失败');
      }
      binding = created;
    });

    it('保留原工具其余字段；非 read 类/无执行器/无工作区返回 undefined', () => {
      const tool = binding.claimingTool as { description?: string };
      expect(tool.description).toBe('kept-description');
      expect(
        createSpeculativeReadToolBinding({
          name: 'write_file',
          tool: {},
          workspaceRoot,
        }),
      ).toBeUndefined();
      expect(
        createSpeculativeReadToolBinding({
          name: 'read_file',
          tool: {},
          workspaceRoot,
        }),
      ).toBeUndefined();
      expect(
        createSpeculativeReadToolBinding({
          name: 'read_file',
          tool: { execute: async () => 'x' },
        }),
      ).toBeUndefined();
    });

    it('无协调器/无 toolCallId 直通原执行', async () => {
      const claiming = binding.claimingTool as {
        execute: (input: unknown, options?: { toolCallId?: string }) => Promise<unknown>;
      };
      expect(await claiming.execute({ relPath: 'src/a.ts' })).toBe('content:src/a.ts');
      expect(await claiming.execute({ relPath: 'src/b.ts' }, {})).toBe('content:src/b.ts');
      expect(executeCalls).toEqual([{ relPath: 'src/a.ts' }, { relPath: 'src/b.ts' }]);
      expect(committed).toEqual([]);
    });

    it('认领命中复用暂存结果（不重复执行）并触发提交回调', async () => {
      const coordinator = new SpeculativeOperationCoordinator({ host: { authorize: () => true } });
      lookup = () => coordinator;
      const args = { relPath: 'src/a.ts' };
      await coordinator.admit({
        candidateId: 'c1',
        toolName: 'read_file',
        args,
        assessment: binding.policy.assess(args),
        policy: binding.policy,
      });
      const claiming = binding.claimingTool as {
        execute: (input: unknown, options?: { toolCallId?: string }) => Promise<unknown>;
      };
      const result = await claiming.execute(args, { toolCallId: 'c1' });
      expect(result).toBe('content:src/a.ts');
      // info 暂存执行一次；认领未再执行
      expect(executeCalls).toEqual([{ relPath: 'src/a.ts' }]);
      expect(committed).toEqual([{ args, result: 'content:src/a.ts' }]);
    });

    it('指纹漂移回退原执行且不触发提交回调', async () => {
      const coordinator = new SpeculativeOperationCoordinator({ host: { authorize: () => true } });
      lookup = () => coordinator;
      const admittedArgs = { relPath: 'src/a.ts' };
      await coordinator.admit({
        candidateId: 'c2',
        toolName: 'read_file',
        args: admittedArgs,
        assessment: binding.policy.assess(admittedArgs),
        policy: binding.policy,
      });
      const claiming = binding.claimingTool as {
        execute: (input: unknown, options?: { toolCallId?: string }) => Promise<unknown>;
      };
      const result = await claiming.execute({ relPath: 'src/other.ts' }, { toolCallId: 'c2' });
      expect(result).toBe('content:src/other.ts');
      // info 暂存一次 + 回退真实执行一次
      expect(executeCalls).toEqual([{ relPath: 'src/a.ts' }, { relPath: 'src/other.ts' }]);
      expect(committed).toEqual([]);
    });
  });

  describe('推测读作用域与 seen 登记', () => {
    let root = '';

    beforeEach(async () => {
      root = await fs.mkdtemp(path.join(os.tmpdir(), 'spec-read-scope-'));
    });

    afterEach(async () => {
      await fs.rm(root, { recursive: true, force: true });
    });

    it('作用域内读跳过 seen 登记，作用域外正常登记', async () => {
      const inScope = path.join(root, 'in-scope.txt');
      await fs.writeFile(inScope, 'scope-content');
      const inScopeStat = await fs.stat(inScope);
      await runInSpeculativeReadScope(() =>
        readFileTextWithFingerprintCache(inScope, inScopeStat),
      );
      expect(hasSeenCurrentVersion(inScope, inScopeStat)).toBe(false);

      const outScope = path.join(root, 'out-scope.txt');
      await fs.writeFile(outScope, 'normal-content');
      const outScopeStat = await fs.stat(outScope);
      await readFileTextWithFingerprintCache(outScope, outScopeStat);
      expect(hasSeenCurrentVersion(outScope, outScopeStat)).toBe(true);
    });
  });
});
