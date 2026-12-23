// info 编辑器级主题弹窗外壳：antd Modal 统一注入 yuna 主题变量（--color-* / --surface-* 别名），亮暗主题自动响应
// info 挂载到窗口根容器 #root（入口 ideEntry 以该节点创建 React 根，恒存在）：
//     既满足「Modal 禁止挂载到页面 body」的规范，又能让遮罩铺满整个窗口。
//     早期版本用 getContainer=false 内联渲染，弹窗落在调用方组件树内；一旦调用方祖先带
//     transform（如 agent 右栏 .ref-right--agent-layout 的开合动画），fixed 定位会被限制在
//     该祖先的包含块内，遮罩只能盖住局部区域。挂到 #root 可彻底规避该问题。
// info 遮罩经 rootClassName 作用域，规则落在 styles/editor-layout.css（.ref-editor-theme-modal-root .ant-modal-mask）
// info antd v6 结构：.ant-modal 自身即外壳，.ant-modal-container 为内容包装层（默认 #1f1f1f 底需置透明）
// info 与设置页编码 CLI 的 ThemeModal 同范式，但保持各弹窗自身尺寸（不做全屏覆盖）
// info 防冻结约束：不得把 border-color 加入 transition（Chromium 主题切换时 var() 会被过渡捕获而滞后）
import { Modal } from 'antd';
import styled from 'styled-components';

/** 窗口根容器 id（与入口 ideEntry 的 React 挂载节点一致） */
const ROOT_CONTAINER_ID = 'root';

/**
 * 解析弹窗挂载容器。
 * 惰性求值：模块加载时 #root 尚未挂载 React 根，由 antd 在首次打开弹窗时调用。
 */
const resolveRootContainer = (): HTMLElement => {
	const root = document.getElementById(ROOT_CONTAINER_ID);
	if (!root) {
		// info 入口保证 #root 先于任何弹窗渲染存在；此处兜底仅为满足类型契约
		throw new Error(`[editor-theme-modal] 缺少窗口根容器 #${ROOT_CONTAINER_ID}`);
	}
	return root;
};

/** 编辑器级主题弹窗外壳（居中弹窗 + 主题变量注入 + 挂载到窗口根容器） */
export const EditorThemeModal = styled(Modal).attrs({
	// info 挂到窗口根容器：遮罩铺满整个窗口，不受调用方祖先 transform 限制
	getContainer: resolveRootContainer,
	// info 关闭即卸载内容，规避 antd Dialog 焦点竞态
	destroyOnHidden: true,
	// info 遮罩作用域类，配合 editor-layout.css 主题化蒙层
	rootClassName: 'ref-editor-theme-modal-root',
})`
  /* info 弹窗外壳（antd v6 .ant-modal 即外壳）：主题表面底 + 主题描边 + 圆角 */
  &.ant-modal {
    background: var(--color-bg-surface);
    border: 1px solid var(--color-border-default);
    border-radius: 12px;
  }

  /* info 内容包装层：接手 antd 默认黑底与 8px 圆角，置透明并继承外层圆角 */
  .ant-modal-container {
    background: transparent;
    border-radius: inherit;
  }

  /* info 头部：与页面同底色，底部分隔线走主题描边 */
  .ant-modal-header {
    background: transparent;
    border-bottom: 1px solid var(--color-border-default);
  }

  /* info 标题文字色跟随主题 */
  .ant-modal-title {
    color: var(--color-text-primary);
  }

  /* info 正文文字色跟随主题（与设置页 ThemeModal 一致取主文字色，避免确认类正文被压暗） */
  .ant-modal-body {
    color: var(--color-text-primary);
  }

  /* info 关闭按钮颜色跟随主题 */
  .ant-modal-close {
    color: var(--color-text-secondary);
  }

  .ant-modal-close:hover {
    background: var(--color-bg-hover);
    color: var(--color-text-primary);
  }

  /* info 次按钮：透明底 + 主题描边 + 主题文字（主按钮由 ConfigProvider colorPrimary 驱动，无需覆写） */
  .ant-modal-footer .ant-btn-default {
    background: transparent;
    border-color: var(--color-border-default);
    color: var(--color-text-primary);
  }

  .ant-modal-footer .ant-btn-default:hover {
    background: var(--color-bg-hover);
    border-color: var(--color-accent);
    color: var(--color-text-primary);
  }

  /* info 危险主按钮（okButtonProps danger）：走主题错误色，替换 antd 默认红（普通主按钮仍由 colorPrimary 驱动） */
  .ant-modal-footer .ant-btn-primary.ant-btn-dangerous {
    background: var(--void-status-error);
    border-color: transparent;
    color: #fff;
  }

  .ant-modal-footer .ant-btn-primary.ant-btn-dangerous:hover {
    background: var(--void-status-error);
    border-color: transparent;
    color: #fff;
    filter: brightness(1.08);
  }

  /* info 输入框/文本域：透明底 + 主题描边 + 主题文字 */
  .ant-input,
  .ant-input-affix-wrapper,
  textarea.ant-input {
    background: transparent;
    border-color: var(--color-border-default);
    color: var(--color-text-primary);
  }

  .ant-input::placeholder,
  textarea.ant-input::placeholder {
    color: var(--color-text-secondary);
  }

  .ant-input:hover,
  .ant-input-affix-wrapper:hover,
  textarea.ant-input:hover {
    border-color: var(--color-accent);
  }

  .ant-input:focus,
  .ant-input-focused,
  .ant-input-affix-wrapper:focus,
  .ant-input-affix-wrapper-focused,
  textarea.ant-input:focus {
    border-color: var(--color-accent);
    box-shadow: none;
  }

  /* info 复选框文字色跟随主题 */
  .ant-checkbox-wrapper {
    color: var(--color-text-primary);
  }
`;
