/**
 * 命令通道 URL 文件系统类型契约。
 *
 * yuna 的 run_command 把命令文本交给真实 shell 进程执行，没有内嵌文件系统
 * 挂载点；本模块族以「执行前改写 + 执行后投递」的形态让 scheme:// 路径在
 * 命令中可用：改写阶段把 URL 操作数解析为真实文件系统路径或物化临时文件，
 * 投递阶段把 out:// 回复槽内容交回回复通道并清理临时目录。
 */
import type { IdeUrlRouter } from '../ideUrlRouterCore';
import type { ResolveContext, UrlToolTier } from '../ideUrlRouterTypes';

/** URL 文件系统失败：携带 errno 风格错误码，命令通道按 errno 语义报告 */
export class UrlFsError extends Error {
	/** 错误名固定（instanceof 判定 + 日志识别） */
	override name = 'UrlFsError';

	/**
	 * @param code errno 风格错误码（ENOENT/EACCES/EROFS/EFBIG/EISDIR/ENOTDIR/EINVAL/ENOTSUP/ELOOP/EIO/ECANCELED）
	 * @param message 面向调用方的错误信息
	 */
	constructor(
		readonly code: string,
		message: string,
	) {
		super(message);
	}
}

/** stat 类操作上报的条目元数据 */
export interface UrlShellFileStat {
	/** 条目类型 */
	type: 'directory' | 'file' | 'other';
	/** 文件字节数；目录为 0 */
	size: number;
	/** 修改时间（毫秒）；渲染资源为 0（无宿主时间） */
	mtimeMs: number;
}

/** shell 字符串族（改写路径的引号策略） */
export type UrlShellFamily = 'posix' | 'cmd';

/** 写审批请求载荷（档位 + 拒绝原因） */
export interface UrlShellApprovalRequest {
	/** 请求的审批档位 */
	tier: UrlToolTier;
	/** 写决策给出的拒绝/提示原因（可缺省） */
	reason?: string;
}

/**
 * 审批注入缝：接线方把会话审批链回调传入，超档写在改写期现场请求批准。
 * 未注入时超档写一律拒绝（fail-closed），与只读拒绝同为 EACCES/EROFS。
 */
export type UrlShellApprovalFn = (
	decision: UrlShellApprovalRequest,
	policyKey: string,
	url: string,
) => Promise<boolean>;

/** prepare 期登记的 out:// 回复槽：改写期建文件，finalize 期读取投递 */
export interface PreparedReplySink {
	/** 回复目标 URL */
	url: string;
	/** 交给真实 shell 写入的临时文件路径 */
	tempPath: string;
	/** scheme 声明的写上限（UTF-8 字节）；缺省不限制 */
	maxBytes: number;
}

/** 命令改写产物（交回接线方执行，执行完成后 finalize 消费） */
export interface PreparedUrlShellCommand {
	/** 原始命令文本 */
	original: string;
	/** 改写后的命令文本（无 URL 操作数时与原文一致） */
	command: string;
	/** 是否发生改写 */
	rewritten: boolean;
	/** 本次改写的临时物化根目录（无物化/无回复槽时 null；finalize 清理） */
	tempDir: string | null;
	/** out:// 回复槽清单（finalize 按序投递） */
	replySinks: PreparedReplySink[];
}

/** finalize 结果（已投递回复 + 面向模型的提示行） */
export interface UrlShellFinalizeResult {
	/** 成功投递给用户回复通道的文本（按写入顺序） */
	replies: string[];
	/** 面向模型的提示（如 EFBIG 超限丢弃说明） */
	notices: string[];
}

/** 会话选项（每轮命令运行构造一个实例） */
export interface UrlShellFsSessionOptions {
	/** 调用会话的解析上下文（local:// 根映射、会话绑定等） */
	context: ResolveContext;
	/** 本次命令获批的档位；scheme 读写档位超过它即拒绝 */
	tier: UrlToolTier;
	/** 路由器注入（缺省进程级单例；测试可注入独立实例） */
	router?: IdeUrlRouter;
	/** 改写路径的引号策略（缺省 posix） */
	shellFamily?: UrlShellFamily;
	/** out:// 回复投递回调；缺省时 out:// 写拒绝（EROFS） */
	onReply?: (text: string) => void;
	/** 审批注入缝（超档写请求会话审批链；缺省 fail-closed） */
	requestApproval?: UrlShellApprovalFn;
	/** 临时物化根目录（缺省系统临时目录；测试可注入受控目录隔离清理断言） */
	tempRootDir?: string;
}
