import type {
  AnatomyContent, AssessmentInput, HealthResponse, ModelInfo,
  PredictionResponse, ValidateResponse,
} from './types';

export class ApiError extends Error {
  constructor(public kind: 'unavailable' | 'http' | 'parse' | 'invalid', message: string, public status?: number) {
    super(message);
  }
}

const TIMEOUT_MS = 20000;

async function request<T>(path: string, init?: RequestInit & { timeoutMs?: number }): Promise<T> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), init?.timeoutMs ?? TIMEOUT_MS);
  let res: Response;
  try {
    res = await fetch(path, {
      ...init,
      signal: init?.signal ?? ctrl.signal,
      headers: { 'Content-Type': 'application/json', Accept: 'application/json', ...(init?.headers ?? {}) },
    });
  } catch {
    throw new ApiError('unavailable', 'The analysis service could not be reached.');
  } finally {
    clearTimeout(timer);
  }
  // Vite's proxy answers 502/503/504 when the backend process is not running.
  if (res.status === 502 || res.status === 503 || res.status === 504) {
    throw new ApiError('unavailable', 'The analysis service is not running right now.', res.status);
  }
  const text = await res.text();
  let body: unknown = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    throw new ApiError(res.ok ? 'parse' : 'unavailable', 'The analysis service returned an unexpected response.', res.status);
  }
  // A proxy in front of a stopped backend answers 5xx with an empty body.
  if (res.status >= 500 && body == null) throw new ApiError('unavailable', 'The analysis service is not running right now.', res.status);
  if (res.status === 422 && Array.isArray((body as { errors?: unknown })?.errors)) {
    const errs = (body as { errors: Array<{ message: string }> }).errors;
    throw new ApiError('invalid', errs.map((e) => e.message).join(' ') || 'Some answers need another look.', 422);
  }
  if (!res.ok) {
    const detail = (body as { detail?: unknown })?.detail;
    const msg = typeof detail === 'string' ? detail : `Request failed (${res.status}).`;
    throw new ApiError('http', msg, res.status);
  }
  return body as T;
}

export const api = {
  health: () => request<HealthResponse>('/api/health', { timeoutMs: 4000 }),
  modelsInfo: () => request<{ models: ModelInfo[] }>('/api/models/info'),
  anatomy: () => request<AnatomyContent>('/api/anatomy/structures'),
  validate: (input: AssessmentInput) =>
    request<ValidateResponse>('/api/assessment/validate', { method: 'POST', body: JSON.stringify(input) }),
  predict: (input: AssessmentInput) =>
    request<PredictionResponse>('/api/risk/predict', { method: 'POST', body: JSON.stringify(input), timeoutMs: 45000 }),
};
