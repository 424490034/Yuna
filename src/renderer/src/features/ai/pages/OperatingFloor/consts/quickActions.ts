// info OperatingFloor 空态快捷指令：点击后直接发送对应 prompt
import type { QuickActionGroup } from '../../../components/QuickActions';

// info 默认快捷指令分组
export const OPERATING_FLOOR_QUICK_ACTION_GROUPS: QuickActionGroup[] = [
  {
    key: 'operating-floor-start',
    title: '快速开始',
    items: [
      {
        key: 'operating-floor-summarize',
        label: '总结当前项目',
        prompt: '请总结当前项目的目标、技术栈与主要模块。',
      },
      {
        key: 'operating-floor-plan',
        label: '制定实施计划',
        prompt: '请根据当前项目情况，给出一份可执行的实施计划。',
      },
      {
        key: 'operating-floor-review',
        label: '梳理待办事项',
        prompt: '请梳理当前项目中待处理的事项，并按优先级排序。',
      },
    ],
  },
  {
    key: 'operating-floor-assist',
    title: '协作建议',
    items: [
      {
        key: 'operating-floor-explain',
        label: '解释代码结构',
        prompt: '请解释当前项目核心目录与关键模块的协作方式。',
      },
      {
        key: 'operating-floor-risk',
        label: '识别潜在风险',
        prompt: '请识别当前项目中可能存在的技术风险与改进点。',
      },
    ],
  },
];
