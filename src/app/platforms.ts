import type { PlatformRoute } from '../shared/types';

export const platforms: PlatformRoute[] = [
  {
    key: 'stellatlas',
    navLabel: 'CMDB',
    title: 'CMDB 应用控制台',
    subtitle: '应用主数据、命名规范、负责人、技术栈、实例规模和生命周期状态的统一管理入口。',
    uri: '/platform/cmdb',
    backendKey: 'stellatlas',
    modules: [
      {
        id: 'applications',
        tabLabel: '应用管理',
        path: '/platform/cmdb/applications',
        load: () => import('../features/cmdb/applications'),
      },
    ],
  },
  {
    key: 'stellorbit',
    navLabel: '服务治理',
    title: '服务治理控制台',
    subtitle: '服务发现、实例空间、路由、熔断、限流和服务间鉴权的统一治理平台。',
    uri: '/platform/service-governance',
    backendKey: 'stellorbit',
    modules: [
      {
        id: 'instances',
        tabLabel: '实例信息',
        path: '/platform/service-governance/instances',
        load: () => import('../features/service-governance/instances'),
      },
      {
        id: 'spaces',
        tabLabel: '实例空间',
        path: '/platform/service-governance/spaces',
        load: () => import('../features/service-governance/spaces'),
      },
      {
        id: 'routes',
        tabLabel: '路由规则',
        path: '/platform/service-governance/routes',
        load: () => import('../features/service-governance/routes'),
      },
      {
        id: 'circuit-breakers',
        tabLabel: '熔断规则',
        path: '/platform/service-governance/circuit-breakers',
        load: () => import('../features/service-governance/circuitBreakers'),
      },
      {
        id: 'rate-limits',
        tabLabel: '限流规则',
        path: '/platform/service-governance/rate-limits',
        load: () => import('../features/service-governance/rateLimits'),
      },
      {
        id: 'auth-rules',
        tabLabel: '鉴权规则',
        path: '/platform/service-governance/auth-rules',
        load: () => import('../features/service-governance/authRules'),
      },
    ],
  },
  {
    key: 'stellnula',
    navLabel: '配置中心',
    title: '配置中心控制台',
    subtitle: '应用配置、通用配置、版本发布、灰度下发和客户端订阅的统一配置平台。',
    uri: '/platform/configuration',
    backendKey: 'stellnula',
    modules: [
      {
        id: 'app-config',
        tabLabel: '应用配置',
        path: '/platform/configuration/app-config',
        load: () => import('../features/configuration/appConfig'),
      },
      {
        id: 'shared-config',
        tabLabel: '通用配置',
        path: '/platform/configuration/shared-config',
        load: () => import('../features/configuration/sharedConfig'),
      },
    ],
  },
  {
    key: 'stellspec',
    navLabel: '日志平台',
    title: '日志平台控制台',
    subtitle: '日志检索、异常聚合、Trace 关联和索引治理的统一可观测入口。',
    uri: '/platform/observability',
    backendKey: 'stellspec',
    modules: [
      {
        id: 'log-search',
        tabLabel: '日志检索',
        path: '/platform/observability/log-search',
        load: () => import('../features/observability/logSearch'),
      },
      {
        id: 'exceptions',
        tabLabel: '异常聚合',
        path: '/platform/observability/exceptions',
        load: () => import('../features/observability/exceptions'),
      },
      {
        id: 'trace-link',
        tabLabel: 'Trace 关联',
        path: '/platform/observability/trace-link',
        load: () => import('../features/observability/traceLink'),
      },
      {
        id: 'indexes',
        tabLabel: '索引治理',
        path: '/platform/observability/indexes',
        load: () => import('../features/observability/indexes'),
      },
    ],
  },
  {
    key: 'stellflow',
    navLabel: '消息队列',
    title: '消息队列控制台',
    subtitle: 'Topic、消费组、消息重放和死信处理的统一消息平台入口。',
    uri: '/platform/messaging',
    backendKey: 'stellflow',
    modules: [
      {
        id: 'topics',
        tabLabel: 'Topic 管理',
        path: '/platform/messaging/topics',
        load: () => import('../features/messaging/topics'),
      },
      {
        id: 'consumer-groups',
        tabLabel: '消费组诊断',
        path: '/platform/messaging/consumer-groups',
        load: () => import('../features/messaging/consumerGroups'),
      },
      {
        id: 'replay',
        tabLabel: '重放消息',
        path: '/platform/messaging/replay',
        load: () => import('../features/messaging/replay'),
      },
      {
        id: 'dead-letter',
        tabLabel: '死信队列',
        path: '/platform/messaging/dead-letter',
        load: () => import('../features/messaging/deadLetter'),
      },
    ],
  },
  {
    key: 'stellgate',
    navLabel: 'API 网关',
    title: 'API 网关控制台',
    subtitle: '网关路由、证书、鉴权、流量策略、上游健康和审计日志的统一入口。',
    uri: '/platform/api-gateway',
    backendKey: 'stellgate',
    modules: [
      {
        id: 'routes',
        tabLabel: '路由管理',
        path: '/platform/api-gateway/routes',
        load: () => import('../features/api-gateway/routes'),
      },
      {
        id: 'certificates',
        tabLabel: '证书管理',
        path: '/platform/api-gateway/certificates',
        load: () => import('../features/api-gateway/certificates'),
      },
      {
        id: 'auth',
        tabLabel: '鉴权规则',
        path: '/platform/api-gateway/auth',
        load: () => import('../features/api-gateway/auth'),
      },
      {
        id: 'traffic',
        tabLabel: '流量策略',
        path: '/platform/api-gateway/traffic',
        load: () => import('../features/api-gateway/traffic'),
      },
      {
        id: 'upstreams',
        tabLabel: '上游健康',
        path: '/platform/api-gateway/upstreams',
        load: () => import('../features/api-gateway/upstreams'),
      },
      {
        id: 'audit',
        tabLabel: '审计日志',
        path: '/platform/api-gateway/audit',
        load: () => import('../features/api-gateway/audit'),
      },
    ],
  },
];

export function findPlatformByPath(pathname: string): PlatformRoute | undefined {
  return platforms.find((platform) => pathname === platform.uri || pathname.startsWith(`${platform.uri}/`));
}
