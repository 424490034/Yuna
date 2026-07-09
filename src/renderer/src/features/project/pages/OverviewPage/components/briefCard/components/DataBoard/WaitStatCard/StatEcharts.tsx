import React, { useMemo } from 'react';
import { ECharts } from '../../../../../../../../../components/ECharts';
import styled from 'styled-components';
import { ProjectFilterKeys } from '../../../../../../../../../../../main/utils/nodeServer/types';

type StatEchartsProps = {
  timeKey: ProjectFilterKeys;
};

export const StatEcharts = ({ timeKey }: StatEchartsProps) => {
  const echartsTitle = useMemo(() => {
    return {
      [ProjectFilterKeys.All]: [],
      [ProjectFilterKeys.Month]: ['第一周', '第二周', '第三周', '第四周'],
      [ProjectFilterKeys.Week]: [
        '周一',
        '周二',
        '周三',
        '周四',
        '周五',
        '周六',
        '周日',
      ],
    }[timeKey];
  }, [timeKey]);

  const echartsOptions = useMemo(() => {
    return {
      backgroundColor: '#ffffff',
      tooltip: {
        //提示框组件
        trigger: 'axis',
        formatter: '{b}<br />{a0}: {c0}<br />{a1}: {c1}',
        axisPointer: {
          type: 'shadow',
          label: {
            backgroundColor: '#6a7985',
          },
        },
        textStyle: {
          color: '#333',
          fontStyle: 'normal',
          fontFamily: '微软雅黑',
          fontSize: 12,
        },
      },
      grid: {
        left: '1%',
        right: '4%',
        bottom: '6%',
        top: 30,
        padding: '0 0 10 0',
        containLabel: true,
      },
      legend: {
        //图例组件，颜色和名字
        right: 10,
        top: 0,
        itemGap: 16,
        itemWidth: 18,
        itemHeight: 10,
        data: [
          {
            name: '已完成',
          },
          {
            name: '未完成',
          },
        ],
        textStyle: {
          color: '#a8aab0',
          fontStyle: 'normal',
          fontFamily: '微软雅黑',
          fontSize: 12,
        },
      },
      xAxis: [
        {
          type: 'category',
          boundaryGap: true, //坐标轴两边留白
          data: echartsTitle,
          axisLabel: {
            //坐标轴刻度标签的相关设置。
            interval: 0, //设置为 1，表示『隔一个标签显示一个标签』
            margin: 15,
            textStyle: {
              color: '#078ceb',
              fontStyle: 'normal',
              fontFamily: '微软雅黑',
              fontSize: 12,
            },
          },
          axisTick: {
            //坐标轴刻度相关设置。
            show: false,
          },
          axisLine: {
            //坐标轴轴线相关设置
            lineStyle: {
              color: '#fff',
              opacity: 0.2,
            },
          },
          splitLine: {
            //坐标轴在 grid 区域中的分隔线。
            show: false,
          },
        },
      ],
      yAxis: [
        {
          type: 'value',
          splitNumber: 5,
          axisLabel: {
            textStyle: {
              color: '#a8aab0',
              fontStyle: 'normal',
              fontFamily: '微软雅黑',
              fontSize: 12,
            },
          },
          axisLine: {
            show: false,
          },
          axisTick: {
            show: false,
          },
          splitLine: {
            show: true,
            lineStyle: {
              color: ['#333'],
              opacity: 0.06,
            },
          },
        },
      ],
      series: [
        {
          name: '已完成',
          type: 'bar',
          data: [4, 7, 9, 5, 7, 5, 4],
          barWidth: 10,
          barGap: 0, //柱间距离
          label: {
            //图形上的文本标签
            normal: {
              show: true,
              position: 'top',
              textStyle: {
                color: '#a8aab0',
                fontStyle: 'normal',
                fontFamily: '微软雅黑',
                fontSize: 12,
              },
            },
          },
          itemStyle: {
            //图形样式
            normal: {
              barBorderRadius: [5, 5, 0, 0],
              color: '#3a6df7',
            },
          },
        },
        {
          name: '未完成',
          type: 'bar',
          data: [2, 5, 4, 2, 5, 4, 1],
          barWidth: 10,
          barGap: 0.2, //柱间距离
          label: {
            //图形上的文本标签
            normal: {
              show: true,
              position: 'top',
              textStyle: {
                color: '#a8aab0',
                fontStyle: 'normal',
                fontFamily: '微软雅黑',
                fontSize: 12,
              },
            },
          },
          itemStyle: {
            //图形样式
            normal: {
              barBorderRadius: [5, 5, 0, 0],
              color: '#bddffb',
            },
          },
        },
      ],
    };
  }, [echartsTitle]);

  return (
    <Wrapper>
      <ECharts option={echartsOptions} />
    </Wrapper>
  );
};

const Wrapper = styled.div`
  width: 100%;
  height: 200px;
  margin-top: 16px;
`;
