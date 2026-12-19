import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MotionConfig } from "motion/react";
import "@fontsource-variable/inter/index.css";
import "@fontsource-variable/manrope/index.css";
import "./styles/app.css";
import "./styles/phase2.css";
import "./styles/citizen.css";
import { AppRoutes } from "./routes/AppRoutes";
import "./styles/system.css";
const client = new QueryClient();
createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <MotionConfig reducedMotion="user">
      <QueryClientProvider client={client}>
        <BrowserRouter>
          <AppRoutes />
        </BrowserRouter>
      </QueryClientProvider>
    </MotionConfig>
  </StrictMode>,
);
