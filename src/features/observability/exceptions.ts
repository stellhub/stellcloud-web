import { createStandardModulePage } from '../../shared/modulePage';

export default createStandardModulePage({
  title: '异常聚合',
  subtitle: '按异常类型、堆栈指纹、服务和版本聚合异常事件。',
  metrics: [
    { label: '异常簇', value: '23', tone: 'orange' },
    { label: '新增簇', value: '4', tone: 'red' },
    { label: '已认领', value: '11', tone: 'green' },
    { label: '影响服务', value: '9', tone: 'blue' },
  ],
  tableTitle: '异常簇',
  table: {
    columns: ['异常类型', '服务', '次数', '首次出现', '状态'],
    rows: [
      ['TimeoutException', 'payment-service', '463', '10:18:21', 'Open'],
      ['LeaderUnavailable', 'stellflow-broker', '128', '09:57:44', 'Assigned'],
      ['AuthDeniedException', 'stellgate-edge', '72', '09:41:05', 'Open'],
      ['ConfigParseException', 'stellnula-api', '16', '08:22:37', 'Resolved'],
    ],
  },
  actions: ['认领异常', '创建告警', '查看堆栈', '标记解决'],
});
