import { createStandardModulePage } from '../../shared/modulePage';

export default createStandardModulePage({
  title: '路由管理',
  subtitle: '管理路径匹配、上游服务、版本发布、灰度路由和路由优先级。',
  metrics: [
    { label: '活跃路由', value: '214', tone: 'blue' },
    { label: 'SLA', value: '99.98%', tone: 'green' },
    { label: '待发布', value: '12', tone: 'orange' },
    { label: '5xx', value: '19', tone: 'red' },
  ],
  tableTitle: '网关路由',
  table: {
    columns: ['Route', '上游', '版本', '策略', '状态'],
    rows: [
      ['/api/order/**', 'order-service', 'v2', 'Weighted', 'Healthy'],
      ['/api/pay/**', 'payment-service', 'v1', 'Canary', 'Watch'],
      ['/api/logs/**', 'stellspec-api', 'v1', 'Direct', 'Healthy'],
      ['/api/config/**', 'stellnula-api', 'v1', 'Direct', 'Healthy'],
    ],
  },
  actions: ['新建路由', '发布路由', '灰度调整', '回滚版本'],
});
