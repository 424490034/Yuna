import * as z from 'zod';
import dayjs from 'dayjs';
import type { AnyAgentTool } from '../_shared/toolTypes';
import { ProjectEventTrack } from '../../../nodeServer/store/eventTrack/project';
import { BasicsProject } from '../../../nodeServer/store/project/basicsProject';
import { getCommitsByDateRange, getGitConfigUserName } from '../../../git';

/** generateDailyReport 工具参数类型 */
type GenerateDailyReportParams = {
  /** 报告的开始时间 (YYYY-MM-DD HH:mm:ss) */
  startTime: string;
  /** 报告的结束时间 (YYYY-MM-DD HH:mm:ss)。默认为当前时间 */
  endTime?: string;
  /** 用于筛选提交记录的作者姓名。如果未提供，将尝试使用每个项目的 git config user.name */
  author?: string;
};

/** 工具参数定义 */
const parameters = z.object({
  startTime: z.string().describe('报告的开始时间 (YYYY-MM-DD HH:mm:ss)'),
  endTime: z.string().describe('报告的结束时间 (YYYY-MM-DD HH:mm:ss)。默认为当前时间。').optional(),
  author: z.string().describe('用于筛选提交记录的作者姓名。如果未提供，将尝试使用每个项目的 git config user.name。').optional(),
});

/**
 * 生成活跃项目的每日或每周 Git 提交报告工具
 * 根据输入的时间范围计算并生成报告
 */
export const generateDailyReport: AnyAgentTool<GenerateDailyReportParams> = {
  name: 'generateDailyReport',
  description: '生成活跃项目的每日或每周 Git 提交报告。根据输入计算时间范围。',
  parameters,
  execute: async (params) => {
    const { startTime, endTime, author } = params;

    try {
      const startDay = dayjs(startTime);
      const endDay = endTime ? dayjs(endTime) : dayjs();

      if (!startDay.isValid()) {
        return '开始时间格式不正确';
      }
      if (!endDay.isValid()) {
        return '结束时间格式不正确';
      }

      const startTimestamp = startDay.valueOf();
      const endTimestamp = endDay.valueOf();

      // 从事件追踪中获取活跃项目
      const tracks = await ProjectEventTrack.getEventTrackListByTimeRange(
        startTimestamp,
        endTimestamp,
      );

      const activeProjectIds = new Set<number>();

      tracks.forEach((track) => {
        activeProjectIds.add(track.projectId);
      });

      // 如果没有找到活跃项目，尝试扫描所有项目
      if (activeProjectIds.size === 0) {
        const allProjects = await BasicsProject.queryAll();
        allProjects.forEach((p) => activeProjectIds.add(p.id));
      }

      if (activeProjectIds.size === 0) {
        return '未找到项目';
      }

      const report: string[] = [];
      report.push(
        `Report from ${startDay.format('YYYY-MM-DD HH:mm')} to ${endDay.format('YYYY-MM-DD HH:mm')}`,
      );
      report.push('--------------------------------------------------');

      for (const projectId of activeProjectIds) {
        const project = await BasicsProject.get(projectId);
        if (!project) continue;

        let searchAuthor = author;
        if (!searchAuthor) {
          const gitUser = await getGitConfigUserName(project.projectLocalPath);
          if (gitUser) {
            searchAuthor = gitUser;
          }
        }

        const commits = await getCommitsByDateRange({
          projectPath: project.projectLocalPath,
          since: startDay.format('YYYY-MM-DD HH:mm:ss'),
          until: endDay.format('YYYY-MM-DD HH:mm:ss'),
          author: searchAuthor,
        });

        if (commits && commits.length > 0) {
          report.push(`Project: ${project.projectName}`);
          report.push(`Path: ${project.projectLocalPath}`);
          report.push(
            `Commits: ${commits.length}${searchAuthor ? ` (Author: ${searchAuthor})` : ''}`,
          );
          commits.forEach((commit) => {
            report.push(
              `  - [${dayjs(commit.date).format('MM-DD HH:mm')}] ${commit.message} (${commit.author_name})`,
            );
          });
          report.push('');
        }
      }

      if (report.length <= 2) {
        return '指定时间范围内未找到提交记录';
      }

      const finalReport = report.join('\n');
      return finalReport;
    } catch (error) {
      if (error instanceof Error) {
        return `生成报告失败: ${error.message}`;
      }
      return `生成报告失败: ${String(error)}`;
    }
  },
};
