import { createRoot } from "react-dom/client";
import { App } from "./app/App";
import { loadWorkspace } from "./shared/ipc";

createRoot(document.getElementById("root")!).render(<App load={loadWorkspace} />);
