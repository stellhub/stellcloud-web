import { createStandardModulePage } from '../../shared/modulePage';

export default createStandardModulePage({
  title: '重放消息',
  subtitle: '按 Topic、分区、Offset、时间窗口和过滤条件创建消息重放任务。',
  metrics: [
    { label: '重放任务', value: '12', tone: 'blue' },
    { label: '运行中', value: '3', tone: 'green' },
    { label: '待确认', value: '4', tone: 'orange' },
    { label: '失败任务', value: '1', tone: 'red' },
  ],
  tableTitle: '重放任务',
  table: {
    columns: ['任务', '来源 Topic', '目标', '范围', '状态'],
    rows: [
      ['replay-20260528-01', 'orders.events', 'orders.replay', '10:00-10:15', 'Running'],
      ['replay-20260528-02', 'logs.ingress', 'logs.audit', 'offset 8300-9200', 'Pending'],
      ['replay-20260527-07', 'gateway.audit', 'risk.audit', '11:20-11:30', 'Done'],
      ['replay-20260527-03', 'config.change', 'config.recover', 'offset 430-510', 'Failed'],
    ],
  },
  actions: ['创建重放', '预估影响', '暂停任务', '查看结果'],
});
