export interface HttpClient {
  getJson<T>(url: string, options?: { accept?: string }): Promise<T>;
}
export { createHttpClient } from "./fetch.ts";
