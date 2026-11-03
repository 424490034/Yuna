// info 渠道日志共享类型（后端 ChannelsLogs 路由返回的日志条目结构）

/** 渠道日志条目（后端 ChannelsLogs 路由返回结构） */
export type BotChannelLogEntry = {
	/** 时间戳（毫秒） */
	timestamp: number;
	/** 日志级别（debug/info/warn/error） */
	level: string;
	/** 日志消息 */
	message: string;
};
