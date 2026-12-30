import { createRoot } from "react-dom/client";
import { App } from "../ui/App";
import { extensionClient, Live } from "../ui/client";
import "../ui/styles.css";
import { withFreshWorker } from "./fresh";

void withFreshWorker(() => createRoot(document.getElementById("root")!).render(<App live={new Live(extensionClient())} />));
