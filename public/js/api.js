/**
 * ARCTERYX | NEXT-GEN HOST — API Client
 * Centralized fetch wrapper with auth, error handling, and TypeScript-like JSDoc
 */

/**
 * @typedef {Object} ApiResponse
 * @property {boolean} ok
 * @property {number} status
 * @property {any} data
 * @property {string} [error]
 */

/**
 * @template T
 * @param {string} path
 * @param {RequestInit} [options]
 * @returns {Promise<ApiResponse & { data: T }>}
 */
async function request(path, options = {}) {
  const defaultOptions = {
    headers: {
      "Content-Type": "application/json",
    },
    credentials: "include",
  };

  const mergedOptions = {
    ...defaultOptions,
    ...options,
    headers: {
      ...defaultOptions.headers,
      ...(options.headers || {}),
    },
  };

  if (mergedOptions.body && typeof mergedOptions.body === "object") {
    mergedOptions.body = JSON.stringify(mergedOptions.body);
  }

  try {
    const res = await fetch(path, mergedOptions);
    const contentType = res.headers.get("content-type") || "";
    let data = null;

    if (contentType.includes("application/json")) {
      data = await res.json();
    } else {
      data = await res.text();
    }

    return {
      ok: res.ok,
      status: res.status,
      data,
      error: res.ok ? null : (data?.error || data?.message || `HTTP ${res.status}`),
    };
  } catch (err) {
    return {
      ok: false,
      status: 0,
      data: null,
      error: err.message || "Network error",
    };
  }
}

/** @type {import('./api.js').ApiClient} */
export const api = {
  /** @template T @param {string} path @returns {Promise<ApiResponse & { data: T }>} */
  get: (path) => request(path, { method: "GET" }),

  /** @template T @param {string} path @param {any} body @returns {Promise<ApiResponse & { data: T }>} */
  post: (path, body) => request(path, { method: "POST", body }),

  /** @template T @param {string} path @param {any} body @returns {Promise<ApiResponse & { data: T }>} */
  put: (path, body) => request(path, { method: "PUT", body }),

  /** @template T @param {string} path @param {any} body @returns {Promise<ApiResponse & { data: T }>} */
  patch: (path, body) => request(path, { method: "PATCH", body }),

  /** @template T @param {string} path @returns {Promise<ApiResponse & { data: T }>} */
  delete: (path) => request(path, { method: "DELETE" }),

  /**
   * Upload files with multipart/form-data
   * @param {string} path
   * @param {FormData} formData
   * @returns {Promise<ApiResponse>}
   */
  upload: (path, formData) => request(path, {
    method: "POST",
    body: formData,
    headers: {}, // Let browser set Content-Type with boundary
  }),
};

/**
 * Helper to throw on error responses
 * @template T
 * @param {Promise<ApiResponse & { data: T }>} promise
 * @returns {Promise<T>}
 */
export async function expectOk(promise) {
  const res = await promise;
  if (!res.ok) {
    const err = new Error(res.error || `Request failed with status ${res.status}`);
    err.status = res.status;
    err.data = res.data;
    throw err;
  }
  return res.data;
}

/**
 * Create a query string from an object
 * @param {Record<string, any>} params
 * @returns {string}
 */
export function queryString(params) {
  const searchParams = new URLSearchParams();
  Object.entries(params).forEach(([key, value]) => {
    if (value !== undefined && value !== null && value !== "") {
      if (Array.isArray(value)) {
        value.forEach(v => searchParams.append(key, v));
      } else {
        searchParams.set(key, value);
      }
    }
  });
  const str = searchParams.toString();
  return str ? `?${str}` : "";
}