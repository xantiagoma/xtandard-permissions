import { bootSpa } from "@xtandard/kit/ui";
import { App } from "./App.tsx";
import { themeStore } from "./theme.ts";
import "./styles.css";

// The standalone SPA: the persisted theme on <html> before first paint and
// browser-history routing under the injected basePath.
bootSpa({ App, configGlobal: "__PERMISSIONS_CONFIG__", themeKey: themeStore });
