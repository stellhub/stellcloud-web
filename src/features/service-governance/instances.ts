import { createStandardModulePage } from '../../shared/modulePage';

export default createStandardModulePage({
  title: '实例信息',
  subtitle: '展示服务实例、版本、节点、心跳和健康状态，是服务治理的默认工作台。',
  metrics: [
    { label: '注册服务', value: '128', tone: 'blue' },
    { label: '健康实例', value: '1,024', tone: 'green' },
    { label: '观察实例', value: '18', tone: 'orange' },
    { label: '异常实例', value: '3', tone: 'red' },
  ],
  tableTitle: '服务实例列表',
  table: {
    columns: ['服务', '实例地址', '版本', '心跳', '状态'],
    rows: [
      ['order-service', '10.0.3.21:8080', 'v2.4.1', '3s ago', 'Healthy'],
      ['payment-service', '10.0.4.17:8080', 'v1.9.7', '8s ago', 'Watch'],
      ['inventory-service', '10.0.5.44:8080', 'v3.1.0', '2s ago', 'Healthy'],
      ['gateway-adapter', '10.0.6.12:8080', 'v1.2.8', '5s ago', 'Healthy'],
    ],
  },
  actions: ['刷新实例', '下线实例', '查看元数据', '复制地址'],
});
