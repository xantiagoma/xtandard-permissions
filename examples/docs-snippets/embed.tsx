// UI "The embed": the admin panel inside your own React app.
import { PermissionsDashboard } from "@xtandard/permissions/react/embed";
import "@xtandard/permissions/react/styles.css";

export const Admin = () => <PermissionsDashboard apiBaseUrl="/permissions" theme="inherit" />;
