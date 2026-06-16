export type ProductKey = 'stellatlas' | 'stellorbit' | 'stellnula' | 'stellspec' | 'stellflow' | 'stellgate';

export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

export type BackendMode = 'direct-cors' | 'same-origin-proxy';

export type ProductStatus = 'unchecked' | 'online' | 'degraded' | 'offline';

export type MetricTone = 'blue' | 'green' | 'orange' | 'red';

export interface BackendConfig {
  key: ProductKey;
  name: string;
  domain: string;
  owner: string;
  baseUrl: string;
  proxyPath: string;
  healthPath: string;
  mode: BackendMode;
  credentials: RequestCredentials;
  token: string;
  status: ProductStatus;
  latencyMs?: number;
  lastChecked?: string;
  lastError?: string;
}

export interface Metric {
  label: string;
  value: string;
  tone: MetricTone;
}

export interface DataTable {
  columns: string[];
  rows: string[][];
}

export interface ModulePageDefinition {
  title: string;
  subtitle: string;
  metrics: Metric[];
  tableTitle: string;
  table: DataTable;
  actions: string[];
}

export interface ModulePage {
  definition: ModulePageDefinition;
  renderContext?(): string;
  render(): string;
  mount?(container: HTMLElement): void;
}

export interface ModuleRoute {
  id: string;
  tabLabel: string;
  path: string;
  load: () => Promise<{ default: ModulePage }>;
}

export interface PlatformRoute {
  key: ProductKey;
  navLabel: string;
  title: string;
  subtitle: string;
  uri: string;
  backendKey: ProductKey;
  modules: ModuleRoute[];
}

export interface AppRoute {
  kind: 'overview' | 'backends' | 'module';
  platform?: PlatformRoute;
  module?: ModuleRoute;
}
