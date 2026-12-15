import { createRoot } from "react-dom/client";
import { App } from "./App";
import { startVisit } from "./analytics/capture";

startVisit();

createRoot(document.getElementById("root")!).render(<App />);
