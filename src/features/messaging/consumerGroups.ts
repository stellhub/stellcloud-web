import { createStandardModulePage } from '../../shared/modulePage';

export default createStandardModulePage({
  title: '消费组诊断',
  subtitle: '查看消费组成员、位点、Lag、重平衡和消费健康状态。',
  metrics: [
    { label: '消费组', value: '118', tone: 'blue' },
    { label: '最大 Lag', value: '24K', tone: 'orange' },
    { label: '正常消费', value: '110', tone: 'green' },
    { label: '暂停消费', value: '3', tone: 'red' },
  ],
  tableTitle: '消费组状态',
  table: {
    columns: ['消费组', 'Topic', '成员', 'Lag', '状态'],
    rows: [
      ['billing-worker', 'orders.events', '8', '120', 'Healthy'],
      ['stellspec-loader', 'logs.ingress', '16', '24K', 'Lagging'],
      ['risk-inspector', 'gateway.audit', '4', '0', 'Healthy'],
      ['client-sync', 'config.change', '3', '36', 'Healthy'],
    ],
  },
  actions: ['查看位点', '重置 Offset', '触发重平衡', '导出诊断'],
});
