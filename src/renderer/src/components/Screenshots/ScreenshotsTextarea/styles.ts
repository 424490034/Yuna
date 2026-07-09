import styled from 'styled-components';
import { FontFamily } from '../../../styles/FontFamily';

export const TextareaContainer = styled.textarea`
  box-sizing: border-box;
  position: absolute;
  left: 0;
  top: 0;
  margin: 0;
  padding: 0;
  background-color: transparent;
  border: 2px solid #2c68ff;
  resize: none;
  outline: none;
  white-space: nowrap;
  word-break: break-all;
  overflow: hidden;
  font-family: ${FontFamily.system};
  text-align: left;
  z-index: 9999; /* 确保浮框在所有截图图层之上显示 */
  pointer-events: auto; /* 确保可交互输入 */
`;