/*
 * API client (Milestone 2)
 * -----------------------------------------------------------------
 * get(endpoint, params) and post(endpoint, body) keep the same shape as
 * the Milestone 1 mock (and the course workshop helpers), so the pages
 * did not change. They now call the Express server with fetch().
 *
 * The session is an httpOnly cookie set by the server, so this file never
 * sees or stores a token: `credentials: "include"` sends the cookie along.
 */

import { API_URL } from "../config.js";

export class ApiError extends Error {
  constructor(status, message, fields = null) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.fields = fields; // field-level errors from validation, if any
  }
}

const OFFLINE_MESSAGE = "The server didn't respond. Check your connection and try again.";

async function request(method, endpoint, payload) {
  let url = `${API_URL}${endpoint}`;
  const options = { method, credentials: "include", headers: { Accept: "application/json" } };

  if (method === "GET" || method === "DELETE") {
    const query = new URLSearchParams();
    for (const [key, value] of Object.entries(payload || {})) {
      if (value !== undefined && value !== null && value !== "") query.set(key, value);
    }
    if ([...query].length) url += `?${query}`;
  } else {
    // JSON bodies only: the server rejects other content types, which also
    // blocks cross-site form posts (CSRF).
    options.headers["Content-Type"] = "application/json";
    options.body = JSON.stringify(payload || {});
  }

  let response;
  try {
    response = await fetch(url, options);
  } catch {
    throw new ApiError(503, OFFLINE_MESSAGE);
  }

  let data = null;
  try {
    data = response.status === 204 ? null : await response.json();
  } catch {
    // Not JSON (for example a proxy error page)
  }

  if (!response.ok) {
    // The session ended, or someone logged in to another account in another tab.
    if ((response.status === 401 || response.status === 403) && endpoint !== "/api/me" && !endpoint.startsWith("/api/auth/")) {
      window.dispatchEvent(new Event("dorak:session"));
    }
    const message = data?.error?.message || (response.status >= 500 ? OFFLINE_MESSAGE : `Request failed (${response.status}).`);
    throw new ApiError(response.status, message, data?.error?.fields || null);
  }
  return data;
}

export const get = (endpoint, params) => request("GET", endpoint, params);
export const post = (endpoint, body) => request("POST", endpoint, body);
export const del = (endpoint, params) => request("DELETE", endpoint, params);
