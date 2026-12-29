export const TAB_TOKEN_STORAGE_KEY = 'isra_erp_tab_token';

async function request<T>(url: string, options?: RequestInit): Promise<T> {
  const tabToken =
    typeof window !== 'undefined' ? window.sessionStorage.getItem(TAB_TOKEN_STORAGE_KEY) : null;

  const res = await fetch(url, {
    ...options,
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      ...(tabToken ? { Authorization: `Bearer ${tabToken}` } : {}),
      ...(options?.headers || {}),
    },
    cache: 'no-store',
  });

  const text = await res.text();
  let data: unknown = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = null;
  }

  if (!res.ok) {
    const errObj = data as { error?: string; details?: string[] } | null;
    const message =
      errObj?.details && errObj.details.length > 0
        ? `${errObj.error || 'Error'}: ${errObj.details.join(', ')}`
        : errObj?.error || `Request failed (${res.status})`;
    throw new Error(message);
  }

  return data as T;
}

export function apiGet<T>(path: string): Promise<T> {
  return request<T>(path, { method: 'GET' });
}

export function apiPost<T>(path: string, body: unknown): Promise<T> {
  return request<T>(path, {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export function apiPut<T>(path: string, body: unknown): Promise<T> {
  return request<T>(path, {
    method: 'PUT',
    body: JSON.stringify(body),
  });
}

export function apiPatch<T>(path: string, body: unknown): Promise<T> {
  return request<T>(path, {
    method: 'PATCH',
    body: JSON.stringify(body),
  });
}

export function apiDelete<T>(path: string): Promise<T> {
  return request<T>(path, {
    method: 'DELETE',
  });
}
