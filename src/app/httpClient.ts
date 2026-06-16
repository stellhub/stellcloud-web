import type { BackendConfig, HttpMethod } from '../shared/types';

export async function requestBackend(
  backend: BackendConfig,
  method: HttpMethod,
  path: string,
  body?: string,
  appId?: string,
  extraHeaders: Record<string, string> = {},
): Promise<Response> {
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 10_000);
  const headers = new Headers();
  const hasBody = method !== 'GET' && Boolean(body?.trim());

  headers.set('Accept', 'application/json, text/plain, */*');
  headers.set('X-Request-Id', crypto.randomUUID());

  if (appId) {
    headers.set('X-Stell-App-Id', appId);
  }

  Object.entries(extraHeaders).forEach(([name, value]) => {
    if (value.trim()) {
      headers.set(name, value.trim());
    }
  });

  if (hasBody) {
    headers.set('Content-Type', 'application/json');
  }

  if (backend.token.trim()) {
    headers.set('Authorization', `Bearer ${backend.token.trim()}`);
  }

  try {
    return await fetch(resolveRequestUrl(backend, path), {
      method,
      mode: 'cors',
      credentials: backend.credentials,
      headers,
      body: hasBody ? body : undefined,
      signal: controller.signal,
    });
  } finally {
    window.clearTimeout(timeout);
  }
}

export function resolveRequestUrl(backend: BackendConfig, path: string): string {
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;

  if (backend.mode === 'same-origin-proxy') {
    return `${trimTrailingSlash(backend.proxyPath)}${normalizedPath}`;
  }

  return `${trimTrailingSlash(backend.baseUrl)}${normalizedPath}`;
}

export function normalizeError(error: unknown): string {
  if (error instanceof DOMException && error.name === 'AbortError') {
    return 'Request timeout after 10 seconds';
  }

  if (error instanceof Error) {
    return error.message;
  }

  return 'Unknown request error';
}

function trimTrailingSlash(value: string): string {
  return value.replace(/\/+$/, '');
}
