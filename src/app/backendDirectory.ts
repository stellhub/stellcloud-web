import type { BackendConfig, ProductKey } from '../shared/types';

const storageKey = 'stellcloud.backend-directory.v1';

export const defaultBackends: BackendConfig[] = [
  {
    key: 'stellatlas',
    name: 'StellAtlas',
    domain: 'CMDB',
    owner: 'Application Master Data',
    baseUrl: 'http://localhost:18080',
    proxyPath: '/api/stellcloud/control-plane/v1/atlas',
    healthPath: '/apps?limit=1&offset=0',
    mode: 'same-origin-proxy',
    credentials: 'omit',
    token: '',
    status: 'unchecked',
  },
  {
    key: 'stellorbit',
    name: 'Stellorbit',
    domain: '服务治理',
    owner: 'Traffic Control Plane',
    baseUrl: 'http://localhost:18080',
    proxyPath: '/api/stellcloud/control-plane/v1/orbit',
    healthPath: '/rules/routes',
    mode: 'same-origin-proxy',
    credentials: 'omit',
    token: '',
    status: 'unchecked',
  },
  {
    key: 'stellnula',
    name: 'Stellnula',
    domain: '配置中心',
    owner: 'Configuration Backend',
    baseUrl: 'http://localhost:18080',
    proxyPath: '/api/stellcloud/control-plane/v1/nula',
    healthPath: '/health',
    mode: 'same-origin-proxy',
    credentials: 'omit',
    token: '',
    status: 'unchecked',
  },
  {
    key: 'stellspec',
    name: 'Stellspec',
    domain: '日志平台',
    owner: 'Observability Backend',
    baseUrl: 'http://localhost:18280',
    proxyPath: '/api/stellspec',
    healthPath: '/actuator/health',
    mode: 'direct-cors',
    credentials: 'omit',
    token: '',
    status: 'unchecked',
  },
  {
    key: 'stellflow',
    name: 'Stellflow',
    domain: '消息队列',
    owner: 'Messaging Backend',
    baseUrl: 'http://localhost:18380',
    proxyPath: '/api/stellflow',
    healthPath: '/actuator/health',
    mode: 'direct-cors',
    credentials: 'omit',
    token: '',
    status: 'unchecked',
  },
  {
    key: 'stellgate',
    name: 'StellGate',
    domain: 'API 网关',
    owner: 'Gateway Backend',
    baseUrl: 'http://localhost:18480',
    proxyPath: '/api/stellgate',
    healthPath: '/actuator/health',
    mode: 'direct-cors',
    credentials: 'omit',
    token: '',
    status: 'unchecked',
  },
];

let backends = loadBackends();

export function getBackends(): BackendConfig[] {
  return backends;
}

export function findBackend(key: ProductKey): BackendConfig {
  const backend = backends.find((item) => item.key === key);

  if (!backend) {
    throw new Error(`Backend ${key} was not found.`);
  }

  return backend;
}

export function setBackendResult(
  key: ProductKey,
  status: BackendConfig['status'],
  options: { latencyMs?: number; lastError?: string },
): void {
  const backend = findBackend(key);
  backend.status = status;
  backend.latencyMs = options.latencyMs;
  backend.lastError = options.lastError;
  backend.lastChecked = new Date().toLocaleString();
  saveBackends();
}

function loadBackends(): BackendConfig[] {
  const stored = localStorage.getItem(storageKey);

  if (!stored) {
    return defaultBackends.map((backend) => ({ ...backend }));
  }

  try {
    const parsed = JSON.parse(stored) as Partial<BackendConfig>[];

    return defaultBackends.map((backend) => mergeStoredBackend(backend, parsed.find((item) => item.key === backend.key)));
  } catch {
    return defaultBackends.map((backend) => ({ ...backend }));
  }
}

function mergeStoredBackend(backend: BackendConfig, stored?: Partial<BackendConfig>): BackendConfig {
  if (!stored) {
    return { ...backend };
  }

  if (backend.mode === 'same-origin-proxy') {
    return {
      ...backend,
      credentials: stored.credentials ?? backend.credentials,
      token: stored.token ?? backend.token,
      status: stored.status ?? backend.status,
      latencyMs: stored.latencyMs,
      lastChecked: stored.lastChecked,
      lastError: stored.lastError,
    };
  }

  return {
    ...backend,
    ...stored,
  };
}

function saveBackends(): void {
  localStorage.setItem(storageKey, JSON.stringify(backends));
}
