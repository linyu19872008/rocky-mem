import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import "./styles/tokens.css";
import "./components/ui.css";
import "./styles/refresh.css";
import "./styles/observatory.css";
import "./components/dialog/dialog.css";
import "./components/map.css";
import "./components/entry.css";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
