import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "@fontsource-variable/geist/wght.css";
import "@fontsource-variable/inter/wght.css";
import "@fontsource/geist-pixel";
import "@fontsource-variable/open-sans/wght.css";
import "@fontsource-variable/jetbrains-mono/wght.css";
import { TooltipProvider } from "./components/ui/tooltip";
import { App } from "./App";
import { AppErrorFallback, ErrorBoundary } from "./ErrorBoundary";
import { installShellErrorLogging } from "./shellErrors";
import "./styles.css";

installShellErrorLogging();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ErrorBoundary source="app" fallback={(error) => <AppErrorFallback error={error} />}>
      <TooltipProvider delayDuration={300}>
        <App />
      </TooltipProvider>
    </ErrorBoundary>
  </StrictMode>,
);
