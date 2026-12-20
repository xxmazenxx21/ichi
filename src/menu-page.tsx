import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import "./menu-page.css";
import { Menu } from "@/components/sections/menu";
import { SmoothScroll } from "@/lib/smooth-scroll";

// /menu: its own entry (menu.html), so the intro, the 3D and the other scenes are never in its bundle
createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <SmoothScroll>
      <main>
        <Menu standalone />
      </main>
    </SmoothScroll>
  </StrictMode>,
);
