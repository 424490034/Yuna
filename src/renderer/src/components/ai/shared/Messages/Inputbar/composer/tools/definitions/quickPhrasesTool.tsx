// info 快捷短语工具定义
// info 提供快捷短语插入功能，允许用户快速插入预设文本

import { QUICK_PHRASES_TOOLBAR_MANIFEST } from '../../toolRuntime/toolbarManifests';
import { defineTool } from '../../toolRuntime/types';
import { QuickPhrasesToolRuntime } from '../components/QuickPhrasesButton';

// info 快捷短语工具定义
const quickPhrasesTool = defineTool({
  key: 'quick_phrases',
  label: QUICK_PHRASES_TOOLBAR_MANIFEST.label,

  visibleInScopes: QUICK_PHRASES_TOOLBAR_MANIFEST.visibleInScopes,

  dependencies: {
    actions: ['onTextChange'] as const,
  },

  composer: {
    runtime: ({ context }) => {
      return (
        <QuickPhrasesToolRuntime
          launcher={context.launcher}
          setInputValue={context.actions.onTextChange as unknown as React.Dispatch<React.SetStateAction<string>>}
        />
      );
    },
  },
});

export default quickPhrasesTool;