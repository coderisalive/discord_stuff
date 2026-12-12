import axios from 'axios';
import { auth } from '../config/firebaseConfig';
import { env } from '../config/env';

export class ApiError extends Error {
  constructor(message, { status = 500, code = 'API_ERROR', details = null } = {}) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export const apiClient = axios.create({
  baseURL: env.apiUrl,
  timeout: 15000,
});

apiClient.interceptors.request.use(async (config) => {
  const currentUser = auth.currentUser;
  if (currentUser && !config.headers.Authorization) {
    const token = await currentUser.getIdToken();
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

export const unwrapResponse = (response) => {
  const payload = response?.data;
  if (payload && typeof payload === 'object' && 'success' in payload) {
    if (!payload.success) {
      throw new ApiError(payload.error?.message || 'Request failed', {
        status: response.status,
        code: payload.error?.code,
        details: payload.error?.details,
      });
    }
    return { data: payload.data, meta: payload.meta };
  }
  return { data: payload, meta: undefined };
};

export const normalizeAxiosError = (error) => {
  if (error instanceof ApiError) return error;
  const status = error?.response?.status || 500;
  const errBody = error?.response?.data?.error;
  const message =
    errBody?.message ||
    error?.response?.data?.message ||
    error?.message ||
    'Network request failed';
  return new ApiError(message, {
    status,
    code: errBody?.code || 'REQUEST_FAILED',
    details: errBody?.details || null,
  });
};
