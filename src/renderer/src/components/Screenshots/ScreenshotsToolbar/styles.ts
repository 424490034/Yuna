import styled from 'styled-components'

/** 工具栏按钮尺寸 */
export const TOOLBAR_BUTTON_SIZE = '32px'

/** 工具栏容器 - 深色毛玻璃风格 */
export const ToolbarContainer = styled.div`
  position: absolute;
  left: 0;
  top: 0;
  will-change: transform;
  border-radius: 8px;
  overflow: hidden;
  background: rgba(30, 30, 30, 0.92);
  backdrop-filter: blur(12px);
  border: 1px solid rgba(255, 255, 255, 0.12);
  box-shadow: 0 4px 16px rgba(0, 0, 0, 0.3);
`

/** 工具栏按钮行 */
export const ToolbarButtons = styled.div`
  display: flex;
  align-items: center;
  padding: 4px 6px;
`

/** 工具栏分隔线 */
export const ToolbarDivider = styled.div`
  background: rgba(255, 255, 255, 0.15);
  width: 1px;
  height: 20px;
  margin: 0 4px;
`
