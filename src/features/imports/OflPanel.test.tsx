// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { Profile } from "../../domain/fixtures";
import { OflPanel } from "./OflPanel";

afterEach(cleanup);

it("adds exactly the selected offline fixture mode", async () => {
  const addProfile = vi.fn<(profile: Profile) => string>(() => "Mode added.");
  render(<OflPanel addProfile={addProfile} />);
  fireEvent.change(await screen.findByLabelText("Search fixtures"), { target: { value: "showtec phantom 3r" } });
  fireEvent.change(screen.getByLabelText("Manufacturer and model"), { target: { value: "showtec/phantom-3r-beam" } });
  const mode = screen.getByLabelText<HTMLSelectElement>("DMX mode");
  const ten = Array.from(mode.options).find(option => option.text.includes("(10 slots)"))!;
  expect(addProfile).not.toHaveBeenCalled();
  fireEvent.change(mode, { target: { value: ten.value } });
  fireEvent.click(screen.getByRole("button", { name: "Add mode to project" }));
  expect(addProfile).toHaveBeenCalledOnce();
  expect(addProfile.mock.calls[0]).toEqual([expect.objectContaining({
    id: "ofl:showtec/phantom-3r-beam", modes: [expect.objectContaining({ footprint: 10 })],
  })]);
  expect(screen.getByRole("status").textContent).toContain("Mode added.");
});
