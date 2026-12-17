import { createRoot } from "react-dom/client";
import { Browser } from "./app/Browser";
import { App } from "./app/App";
import { loadWorkspace } from "./shared/ipc";

createRoot(document.getElementById("root")!).render("__TAURI_INTERNALS__" in window ? <App load={loadWorkspace} /> : <Browser />);
