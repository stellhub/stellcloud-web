import { createStandardModulePage } from '../../shared/modulePage';

export default createStandardModulePage({
  title: 'Topic 管理',
  subtitle: '默认展示 Topic、分区、副本、保留策略和吞吐状态。',
  metrics: [
    { label: 'Topic', value: '76', tone: 'blue' },
    { label: '吞吐', value: '1.8M/min', tone: 'green' },
    { label: '待扩容', value: '5', tone: 'orange' },
    { label: '异常 Topic', value: '1', tone: 'red' },
  ],
  tableTitle: 'Topic 列表',
  table: {
    columns: ['Topic', '分区', '副本', '保留时间', '状态'],
    rows: [
      ['orders.events', '24', '3', '7d', 'Healthy'],
      ['logs.ingress', '48', '3', '14d', 'Watch'],
      ['gateway.audit', '12', '3', '30d', 'Healthy'],
      ['config.change', '6', '3', '7d', 'Healthy'],
    ],
  },
  actions: ['创建 Topic', '调整分区', '修改保留', '查看吞吐'],
});
