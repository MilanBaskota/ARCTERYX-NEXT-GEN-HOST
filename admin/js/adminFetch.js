export async function adminFetch(url, options = {}, { redirectOn401 = true } = {}) {
  const method = (options.method || "GET").toUpperCase();
  const headers = new Headers(options.headers || {});
  if (options.body !== undefined && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  const res = await fetch(url, {
    ...options,
    method,
    headers,
    credentials: "include",
  });

  const data = await res.json().catch(() => ({}));

  if (res.status === 401 && redirectOn401) {
    window.location.replace("/admin/login.html");
    const err = new Error(data?.error?.message || "Admin authentication required.");
    err.code = data?.error?.code || "UNAUTHORIZED";
    err.status = 401;
    throw err;
  }

  if (!res.ok) {
    const errObj = data && typeof data.error === "object" && data.error !== null ? data.error : null;
    const message = errObj?.message || (typeof data?.error === "string" ? data.error : "") || `Request failed (${res.status})`;
    const err = new Error(message);
    err.code = errObj?.code || "UNKNOWN_ERROR";
    err.status = res.status;
    err.details = errObj || data;
    throw err;
  }

  return data;
}
