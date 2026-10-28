// typecheck-changed 核心判定逻辑测试：单元归属与跨单元引用升级
import { classifyFile, decideUnits, type CompileUnit } from '../lib/typecheck-changed-core';

/** 恒无对侧引用的检测桩 */
const noRef = (): boolean => false;

describe('typecheck-changed-core', () => {
  describe('classifyFile 单元归属', () => {
    it('src/main 下的源文件归属 main 单元', () => {
      expect(classifyFile('src/main/utils/task/foo.ts')).toBe('main');
    });

    it('src/renderer 下的源文件归属 renderer 单元', () => {
      expect(classifyFile('src/renderer/src/pages/App.tsx')).toBe('renderer');
    });

    it('shared 目录文件归属双单元', () => {
      expect(classifyFile('shared/types.ts')).toBe('both');
    });

    it('src/types 目录文件归属双单元', () => {
      expect(classifyFile('src/types/global.ts')).toBe('both');
    });

    it('src 下任意 .d.ts 归属双单元', () => {
      expect(classifyFile('src/main/preload.d.ts')).toBe('both');
      expect(classifyFile('src/renderer/preload.d.ts')).toBe('both');
    });

    it('根 typings.d.ts 归属双单元', () => {
      expect(classifyFile('typings.d.ts')).toBe('both');
    });

    it('非 TypeScript 文件判定为无关', () => {
      expect(classifyFile('scripts/build.mjs')).toBe('unrelated');
      expect(classifyFile('docs/readme.md')).toBe('unrelated');
      expect(classifyFile('src/main/style.css')).toBe('unrelated');
    });

    it('两单元 include 之外的源文件判定为无关', () => {
      expect(classifyFile('vite.config.ts')).toBe('unrelated');
      expect(classifyFile('src/standalone.ts')).toBe('unrelated');
    });
  });

  describe('decideUnits 受影响单元推导', () => {
    it('无 TypeScript 变更时返回空单元集', () => {
      const result = decideUnits({ changedFiles: ['docs/a.md', 'scripts/b.mjs'], checkReference: noRef });
      expect(result.units).toEqual([]);
      expect(result.reasons.some((item) => item.includes('无受影响'))).toBe(true);
    });

    it('仅 main 业务文件且无对侧引用时只查 main', () => {
      const result = decideUnits({ changedFiles: ['src/main/utils/task/foo.ts'], checkReference: noRef });
      expect(result.units).toEqual(['main']);
      expect(result.reasons.some((item) => item.includes('仅检查 main'))).toBe(true);
    });

    it('仅 renderer 业务文件且无对侧引用时只查 renderer', () => {
      const result = decideUnits({ changedFiles: ['src/renderer/src/pages/bar.ts'], checkReference: noRef });
      expect(result.units).toEqual(['renderer']);
      expect(result.reasons.some((item) => item.includes('仅检查 renderer'))).toBe(true);
    });

    it('main 文件被 renderer 引用时升级为双单元', () => {
      const calls: string[] = [];
      const result = decideUnits({
        changedFiles: ['src/main/consts/foo.ts'],
        checkReference: (file, unit) => {
          calls.push(`${file}->${unit}`);
          return true;
        },
      });
      expect(result.units).toEqual(['main', 'renderer']);
      expect(calls).toEqual(['src/main/consts/foo.ts->renderer']);
      expect(result.reasons.some((item) => item.includes('升级为双单元'))).toBe(true);
    });

    it('renderer 文件被 main 引用时升级为双单元', () => {
      const result = decideUnits({
        changedFiles: ['src/renderer/src/consts/video.ts'],
        checkReference: (_file, unit) => unit === 'main',
      });
      expect(result.units).toEqual(['main', 'renderer']);
    });

    it('引用检测异常时保守升级为双单元', () => {
      const result = decideUnits({ changedFiles: ['src/main/utils/foo.ts'], checkReference: () => null });
      expect(result.units).toEqual(['main', 'renderer']);
      expect(result.reasons.some((item) => item.includes('保守'))).toBe(true);
    });

    it('共享文件直接判双单元且不触发引用检测', () => {
      const spy = jest.fn();
      const result = decideUnits({ changedFiles: ['shared/x.ts', 'src/main/y.ts'], checkReference: spy });
      expect(result.units).toEqual(['main', 'renderer']);
      expect(spy).not.toHaveBeenCalled();
    });

    it('main 与 renderer 同时变更时直接双单元且不触发引用检测', () => {
      const spy = jest.fn();
      const result = decideUnits({
        changedFiles: ['src/main/a.ts', 'src/renderer/b.ts'],
        checkReference: spy,
      });
      expect(result.units).toEqual(['main', 'renderer']);
      expect(spy).not.toHaveBeenCalled();
    });

    it('非 TypeScript 变更不影响单元判定', () => {
      const result = decideUnits({ changedFiles: ['src/main/README.md'], checkReference: noRef });
      expect(result.units).toEqual([]);
    });

    it('仅 main 文件被引用时补入 renderer 但不重复', () => {
      const result = decideUnits({
        changedFiles: ['src/main/utils/a.ts', 'src/main/utils/b.ts'],
        checkReference: (file) => file.endsWith('a.ts'),
      });
      expect(result.units).toEqual(['main', 'renderer']);
    });
  });

  describe('单元顺序', () => {
    it('返回的单元顺序固定为 main 在前', () => {
      const result = decideUnits({
        changedFiles: ['src/renderer/b.ts'],
        checkReference: () => true,
      });
      expect(result.units).toEqual<CompileUnit[]>(['renderer', 'main'].sort() as CompileUnit[]);
      // 升级双单元后排序应为 main 在前
      expect(result.units[0]).toBe('main');
    });
  });
});
