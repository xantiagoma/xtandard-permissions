/** Entry of page 1 (index.html): the host bar and the gated workspace. */
import React from "react";
import { createRoot } from "react-dom/client";
import "./styles.css";
import { App } from "./app.tsx";
import { HostBar, currentUser } from "./host.tsx";

createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <HostBar user={currentUser()} page="app" />
    <App />
  </React.StrictMode>,
);
