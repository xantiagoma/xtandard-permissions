/**
 * Page 2 (admin.html): the whole admin panel embedded as a React component —
 * `<PermissionsDashboard>` from `@xtandard/permissions/react/embed`, talking to
 * the panel's API at /permissions. Its stylesheet is scoped under
 * `.xtandard-permissions`, so it leaves the host's styles alone. Sign in as
 * Ada (the admin) to grant and revoke; anyone else gets the API's 403.
 */
import React from "react";
import { createRoot } from "react-dom/client";
import { PermissionsDashboard } from "@xtandard/permissions/react/embed";
import "@xtandard/permissions/react/styles.css";
import "./styles.css";
import { HostBar, currentUser } from "./host.tsx";

createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <HostBar user={currentUser()} page="admin" />
    <main className="embed">
      <PermissionsDashboard apiBaseUrl="/permissions" theme="light" />
    </main>
  </React.StrictMode>,
);
