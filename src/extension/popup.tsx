import { createRoot } from "react-dom/client";
import { AskWindow } from "../ui/ask";
import { extensionClient, Live } from "../ui/client";
import { Popup } from "../ui/Popup";
import "../ui/styles.css";
import { withFreshWorker } from "./fresh";

if (location.search.includes("window")) document.body.classList.add("window");
const Screen = location.search.includes("ask") ? AskWindow : Popup;
void withFreshWorker(() => createRoot(document.getElementById("root")!).render(<Screen live={new Live(extensionClient())} />));
