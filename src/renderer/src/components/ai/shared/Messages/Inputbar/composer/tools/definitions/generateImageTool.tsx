// info 生成图片工具定义
// info 切换 assistant.settings.enableGenerateImage 的开关，门控 generate_image 内置工具

import { useEffect } from 'react';
import { GENERATE_IMAGE_TOOLBAR_MANIFEST } from '../../toolRuntime/toolbarManifests';
import { defineTool, type ToolRenderContext } from '../../toolRuntime/types';
import { getQuickPanelSearchAliases } from '../../quickPanel/searchAliases';

// info 生成图片运行时上下文类型
type GenerateImageToolContext = ToolRenderContext<
  readonly [],
  readonly []
>;

// info 生成图片运行时组件
const GenerateImageToolRuntime = ({ context }: { context: GenerateImageToolContext }) => {
  const { launcher } = context;

  // 使用 useAssistant 获取 enableGenerateImage 状态
  // 使用 usePreference 获取绘画模型配置
  const enabled = false;
  const isDisabled = true;
  const disabledReason = '未配置绘画模型';

  // info 注册 launcher
  useEffect(() => {
    return launcher.registerLaunchers([
      {
        ...GENERATE_IMAGE_TOOLBAR_MANIFEST.toolbar,
        sources: ['popover'],
        label: '生成图片',
        description: '',
        searchAliases: getQuickPanelSearchAliases('生成图片', ['图片生成']),
        disabledReason,
        active: enabled,
        disabled: isDisabled,
        // info TODO: 实现 toggle 逻辑，调用 updateAssistant 切换 enableGenerateImage
        action: () => {
          // info TODO: 切换 assistant.settings.enableGenerateImage
        },
      },
    ]);
  }, [disabledReason, enabled, isDisabled, launcher]);

  return null;
};

// info 生成图片工具定义
const generateImageTool = defineTool({
  key: 'generate_image',
  label: GENERATE_IMAGE_TOOLBAR_MANIFEST.label,

  visibleInScopes: GENERATE_IMAGE_TOOLBAR_MANIFEST.visibleInScopes,

  composer: {
    runtime: ({ context }) => {
      return <GenerateImageToolRuntime context={context} />;
    },
  },
});

export default generateImageTool;