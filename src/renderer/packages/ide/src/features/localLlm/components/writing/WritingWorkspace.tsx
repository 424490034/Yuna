/**
 * Writing 工作区：项目列表与编辑器之间切换。
 */
import type { ReactElement } from 'react';
import { useWritingWorkspace } from '../../hooks/useWritingWorkspace';
import { WritingProjectList } from './WritingProjectList';
import { WritingEditor } from './WritingEditor';

// Writing 工作区
export function WritingWorkspace(): ReactElement {
  const state = useWritingWorkspace();
  return state.state ? <WritingEditor state={state} /> : <WritingProjectList state={state} />;
}
