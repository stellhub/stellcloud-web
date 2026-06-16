import { createStandardModulePage } from '../../shared/modulePage';

export default createStandardModulePage({
  title: '上游健康',
  subtitle: '观察上游实例健康、延迟、连接池、摘除和恢复状态。',
  metrics: [
    { label: '上游服务', value: '58', tone: 'blue' },
    { label: '健康实例', value: '611', tone: 'green' },
    { label: '高延迟', value: '12', tone: 'orange' },
    { label: '已摘除', value: '5', tone: 'red' },
  ],
  tableTitle: '上游实例',
  table: {
    columns: ['上游', '实例', 'P95', '连接', '状态'],
    rows: [
      ['order-service', '10.0.3.21:8080', '96ms', '420', 'Healthy'],
      ['payment-service', '10.0.4.17:8080', '680ms', '312', 'Watch'],
      ['stellspec-api', '10.0.7.44:8080', '140ms', '518', 'Healthy'],
      ['stellnula-api', '10.0.8.11:8080', '120ms', '226', 'Healthy'],
    ],
  },
  actions: ['健康探测', '摘除实例', '恢复实例', '查看连接'],
});
