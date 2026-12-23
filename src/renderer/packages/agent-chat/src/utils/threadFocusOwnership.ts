/**
 * 会话焦点归属裁决（多窗口共享工作区场景）。
 *
 * 服务端返回的 currentId 语义是「该窗口登记的焦点」，本窗口从未登记时为 null；
 * 但在本窗口焦点失效（会话被删/切走工作区）瞬间，服务端会回退「工作区首个会话」。
 * 多窗口共享同一工作区时该列表完全一致，回退值常是另一窗口刚活跃的那一个。
 *
 * 渲染层若无条件采纳，本窗口焦点即被改到别人的会话上；又因点击该会话时
 * alreadyCurrentThread 跳过 threads:select，形成永久闭环 —— 表现为
 * 「在 A 会话输入，消息实际发往 B 会话」。
 */

/**
 * 计算生效焦点：本地焦点仍存在于列表时一律保留本地（窗口自主权），
 * 本地失效时才回落服务端登记值，两者皆失效返回 null（不代选）。
 *
 * @param localId 渲染层当前生效焦点
 * @param serverId 服务端给出的该窗口焦点（未登记时为 null）
 * @param rows 本次线程列表（仅需 id 字段）
 */
export function resolveEffectiveCurrentId(
	localId: string | null,
	serverId: string | null,
	rows: ReadonlyArray<{ id: string }>
): string | null {
	const localAlive = !!localId && rows.some((t) => t.id === localId);
	if (localAlive) {
		return localId;
	}
	const serverAlive = !!serverId && rows.some((t) => t.id === serverId);
	return serverAlive ? serverId : null;
}
