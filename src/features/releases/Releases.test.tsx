// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { checkNotice, maxNoticeLength } from "./notice";
import { Releases } from "./Releases";

afterEach(cleanup);

it.each([["1.10.0", "newer"], ["1.9.9", "same"], ["1.9.8", "older"], ["0.99.99", "older"]])(
  "compares stable version %s numerically", (version, expected) => {
    expect(checkNotice(JSON.stringify({ version, notes: "Changes" }), "1.9.9")?.comparison).toBe(expected);
  },
);

it("rejects invalid, ambiguous and oversized notices", () => {
  const valid = { version: "1.2.3", notes: "ok" };
  for (const patch of [{ notes: "" }, { version: "1.2.3-beta" }, { version: "1.02.0" },
    { version: "1.2.3.4" }, { url: "unexpected" }, { notes: "x".repeat(8193) }]) {
    expect(checkNotice(JSON.stringify({ ...valid, ...patch }), "0.1.0")).toBeNull();
  }
  expect(checkNotice(" ".repeat(maxNoticeLength) + JSON.stringify(valid), "0.1.0")).toBeNull();
});

it("renders notices as text, clears stale results and displays parse errors", () => {
  render(<Releases version="0.1.0" />);
  fireEvent.click(screen.getByText(/Luma 0.1.0/));
  const edit = (value: string) => fireEvent.change(screen.getByLabelText("Release notice (JSON)"), { target: { value } });
  const compare = () => fireEvent.click(screen.getByRole("button", { name: "Compare versions" }));
  const notes = "<a href='/'>Install</a>";
  edit(JSON.stringify({ version: "0.2.0", notes }));
  compare();
  expect(screen.getByRole("status").textContent).toContain("newer");
  expect(screen.getByText(notes)).toBeTruthy();
  expect(screen.queryByRole("link")).toBeNull();
  edit("{");
  expect(screen.queryByRole("status")).toBeNull();
  compare();
  expect(screen.getByRole("alert")).toBeTruthy();
});
