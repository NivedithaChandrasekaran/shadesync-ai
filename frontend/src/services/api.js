import axios from "axios";
export const connected = !!import.meta.env.VITE_API_BASE;
const client = axios.create({
  baseURL: import.meta.env.VITE_API_BASE,
  timeout: 30000,
  withCredentials: true,
});
let renewing;
export async function api(path, method = "GET", data, retry = true) {
  if (!connected) throw Error("This action requires the ShadeSync service.");
  try {
    const res = await client.request({
      url: path,
      method,
      data,
      responseType:
        path === "/tryon/render" || /^\/tryon\/[a-f0-9]{24}$/.test(path)
          ? "blob"
          : "json",
    });
    if (res.data instanceof Blob && res.data.type.startsWith("image/"))
      return path === "/tryon/render"
        ? { blob: res.data, receipt: res.headers["x-preview-receipt"] }
        : res.data;
    if (res.status === 204) return null;
    if (!res.data || typeof res.data !== "object" || !("data" in res.data))
      throw Error();
    if (res.data.meta?.hasMore && Array.isArray(res.data.data)) {
      const page = new URL(path, location.origin).searchParams.get("page");
      const next = new URL(path, location.origin);
      next.searchParams.set("page", String(Number(page || 1) + 1));
      return res.data.data.concat(await api(next.pathname + next.search));
    }
    return res.data.data;
  } catch (e) {
    if (
      e.response?.status === 401 &&
      retry &&
      (!path.startsWith("/auth/") || path === "/auth/session")
    ) {
      renewing ??= client.post("/auth/refresh").finally(() => {
        renewing = null;
      });
      try {
        await renewing;
      } catch (error) {
        if (path === "/auth/session" && error.response?.status === 401)
          return null;
        throw Error("Please sign in again.");
      }
      return api(path, method, data, false);
    }
    let payload = e.response?.data;
    if (
      payload instanceof Blob &&
      payload.type.startsWith("application/json")
    ) {
      try {
        payload = JSON.parse(await payload.text());
      } catch {
        payload = null;
      }
    }
    throw Error(
      payload?.error?.message || "Could not reach ShadeSync. Please try again.",
    );
  }
}
export const formData = (fields) => {
  const body = new FormData();
  Object.entries(fields).forEach(([key, value]) => body.append(key, value));
  return body;
};
