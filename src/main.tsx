import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import "./index.css";
// registers GSAP plugins before any component runs
import "@/lib/gsap";
import { registerBootTasks } from "@/lib/boot-tasks";
import App from "./App.tsx";

// what the first frame needs, tracked for the intro's real loading progress
registerBootTasks();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
