/**
 * protocolHelpers — 作用域稳定文本。
 */

import type { UnitScope } from './unitTypes';

/** 计算作用域稳定文本 */
export function scopeKey(scope: UnitScope): string {
	if (scope.kind === 'global') return 'global';
	return scope.kind === 'project' ? `project:${scope.dir}` : `session:${scope.id}`;
}
