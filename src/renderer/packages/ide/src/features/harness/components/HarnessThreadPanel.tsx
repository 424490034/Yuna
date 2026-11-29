/**
 * 首页对话区：Main Session 的对话流与输入区
 * 只渲染结构，输入暂不提交（对话通道接入后启用）
 */
import React from 'react';

/** 对话区 */
export const HarnessThreadPanel: React.FC = () => (
	<div className="harness-thread">
		<div className="harness-thread-head">
			<div className="who">
				<span className="avatar" aria-hidden="true">Y</span>
				<span>Super-agent</span>
			</div>
			<span className="status">主会话只路由，不替执行器做技术决定</span>
			<div className="spacer" />
		</div>
		<div className="harness-thread-body">
			<div className="harness-placeholder">
				<span className="tag">对话流</span>
				<span>工单、触发与评估数据已接入，可在概览与执行页查看实时状态。</span>
				<span>对话流接入后这里展示：质检结论、提问转发、注记投递三类消息。</span>
			</div>
		</div>
		<div className="harness-composer">
			<div className="harness-composer-box">
				<textarea
					rows={1}
					disabled
					placeholder="对整体说一句：「给这几张工单发个注记」「停止 T-1041」…"
					aria-label="对主会话发言（阶段 3 接通触发通道后启用）"
				/>
				<button type="button" className="harness-send" disabled>发送</button>
			</div>
		</div>
	</div>
);

