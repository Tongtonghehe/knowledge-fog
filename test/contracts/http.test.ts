import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { describe, it, expect, vi } from "vitest";
import { createHttpClient, type HttpClient } from "../../src/external/index.ts";

const url = "https://example.test/data";
export function httpContract(make: (request: typeof fetch) => HttpClient) {
  describe("HttpClient", () => {
    it("429 后按 Retry-After 重试，JSON 返回值不变，400 不重试", async () => {
      const mock = vi
        .fn<typeof fetch>()
        .mockResolvedValueOnce(new Response("rate limited", { status: 429, headers: { "Retry-After": "0" } }))
        .mockResolvedValueOnce(Response.json({ value: ["a", "b"] }))
        .mockResolvedValueOnce(new Response("bad request", { status: 400 }));
      const client = make(mock);
      expect(await client.getJson(url)).toEqual({ value: ["a", "b"] });
      await expect(client.getJson(url)).rejects.toThrow("400");
      expect(mock).toHaveBeenCalledTimes(3);
      const headers = new Headers(mock.mock.calls[0][1]?.headers);
      expect(headers.get("user-agent")).toContain("test@example.test");
    });
    it("同一域名依次执行，失败后仍会处理等待中的请求", async () => {
      let active = 0,
        peak = 0;
      const client = make(async (input) => {
        peak = Math.max(peak, ++active);
        await new Promise((resolve) => setTimeout(resolve, 10));
        active--;
        return String(input).endsWith("/bad") ? new Response(null, { status: 404 }) : Response.json(input);
      });
      const results = await Promise.allSettled([client.getJson(url + "/bad"), client.getJson(url + "/ok")]);
      expect(results).toMatchObject([{ status: "rejected" }, { value: url + "/ok" }]);
      expect(peak).toBe(1);
    });
  });
}
httpContract((request) => createHttpClient({ contact: "test@example.test", mode: "live", request }));

it("录制后能在离线模式重放，缺少样本时禁止回退到网络", async () => {
  const fixtures = await mkdtemp(join(tmpdir(), "fog-http-"));
  const request = vi.fn<typeof fetch>().mockResolvedValueOnce(Response.json({ n: 1 }));
  try {
    const create = (mode: string) => createHttpClient({ mode, request, fixtures, contact: "" });
    const value = await create("record").getJson(url);
    expect(await create("replay").getJson(url)).toEqual(value);
    await expect(create("replay").getJson(url + "2")).rejects.toThrow("ENOENT");
    expect(request).toHaveBeenCalledOnce();
  } finally {
    await rm(fixtures, { recursive: true, force: true });
  }
});
