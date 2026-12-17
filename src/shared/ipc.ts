import { invoke } from "@tauri-apps/api/core";
import { framesSchema, type Input } from "../domain/frames";
import { parseWorkspace, type Workspace } from "../domain/workspace";

// Only enabled in the CI webview build paired with the Rust smoke feature.
if (import.meta.env.VITE_SMOKE === "1") {
  let added = false;
  const observer = new MutationObserver(() => {
    const row = document.querySelector("tbody tr");
    if (!row?.textContent?.includes("Stage left") || row.querySelector("td")?.textContent !== "4") return;
    if (!added) {
      added = true;
      document.querySelector<HTMLButtonElement>(".patch-editor button[type=submit]")?.click();
    } else if (document.querySelector(".plot-marker")?.textContent?.includes("Missing")) {
      observer.disconnect();
      void invoke("smoke_ready");
    }
  });
  observer.observe(document.body, { childList: true, subtree: true });
}

export async function loadWorkspace(): Promise<Workspace> {
  return parseWorkspace(await invoke<unknown>("workspace_v1"));
}

export const input: Input = {
  start: (address, universes) => invoke<void>("start_input_v1", { address, universes }),
  read: async () => framesSchema.parse(await invoke<unknown>("read_input_v1")),
  stop: () => invoke<void>("stop_input_v1"),
};
