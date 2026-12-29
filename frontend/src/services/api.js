import axios from "axios";
export const connected = !!import.meta.env.VITE_API_BASE;
const client = axios.create({
  baseURL: import.meta.env.VITE_API_BASE,
  timeout: 30000,
  withCredentials: true,
});
export async function api(path, method = "GET", data) {
  if (!connected) throw Error("This action requires the ShadeSync service.");
  try {
    const res = await client.request({
      url: path,
      method,
      data,
      responseType: path === "/tryon/render" ? "blob" : "json",
    });
    if (res.data instanceof Blob && res.data.type.startsWith("image/"))
      return res.data;
    if (res.status === 204) return null;
    if (!res.data || typeof res.data !== "object" || !("data" in res.data))
      throw Error();
    return res.data.data;
  } catch (e) {
    throw Error(
      e.response?.data?.error?.message ||
        "Could not reach ShadeSync. Please try again.",
    );
  }
}
export const formData = (fields) => {
  const body = new FormData();
  Object.entries(fields).forEach(([key, value]) => body.append(key, value));
  return body;
};
