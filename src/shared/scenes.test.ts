import { afterEach, expect, it, vi } from "vitest";
import { connectFromLink } from "./scenes";

const code = "1".repeat(64);
const token = "2".repeat(64);
const local = "http://127.0.0.1:8080/";

function browser(href: string) {
  const replaceState = vi.fn();
  vi.stubGlobal("window", { location: { href }, history: { state: null, replaceState } });
  return replaceState;
}

afterEach(() => vi.unstubAllGlobals());

it("clears the fragment before sending a one-time ticket to the local session endpoint", async () => {
  const clear = browser(local + "#luma-connect=" + code);
  const fetch = vi.fn(async () => {
    expect(clear.mock.calls[0]?.[2]?.href).toBe(local);
    return Response.json({ token });
  });
  vi.stubGlobal("fetch", fetch);

  await expect(connectFromLink()).resolves.toBe(token);
  expect(fetch).toHaveBeenCalledWith("/api/v1/session", expect.objectContaining({
    method: "POST", redirect: "error", cache: "no-store", headers: { Authorization: "Bearer " + code },
  }));
});

it.each(["https://example.com/", local + "#luma-connect=bad"])(
  "does not transmit invalid or non-local link credentials: %s",
  async url => {
    browser(url.includes("#") ? url : url + "#luma-connect=" + code);
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    await expect(connectFromLink()).rejects.toThrow("Use a new sign-in link");
    expect(fetch).not.toHaveBeenCalled();
  },
);

it("leaves manual sign-in untouched when there is no link", async () => {
  const clear = browser(local);
  const fetch = vi.fn();
  vi.stubGlobal("fetch", fetch);
  await expect(connectFromLink()).resolves.toBeUndefined();
  expect(clear).not.toHaveBeenCalled();
  expect(fetch).not.toHaveBeenCalled();
});
