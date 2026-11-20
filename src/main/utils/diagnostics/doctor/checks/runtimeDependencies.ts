// info 检查：启动链路关键依赖是否可解析（只解析不执行模块，避免加载副作用）

import { createRequire } from 'node:module';
import path from 'node:path';

import { app } from 'electron';

import type { DoctorProbeOutcome } from '../types';
import { evaluateRuntimeDependencies } from './runtimeCore';

type DependenciesOutcome = DoctorProbeOutcome<'runtime-dependencies'>;

/** 构造以应用根为基准的模块解析器 */
function appResolver(): (moduleId: string) => void {
  const requireFromApp = createRequire(path.join(app.getAppPath(), 'package.json'));
  return (moduleId: string) => {
    requireFromApp.resolve(moduleId);
  };
}

export const runtimeDependenciesCheck = {
  id: 'runtime-dependencies' as const,
  run: (): Promise<DependenciesOutcome> => evaluateRuntimeDependencies(appResolver()),
  fixes: {},
};
