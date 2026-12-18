import {
  MutationCache,
  QueryClient,
  QueryClientProvider,
} from "@tanstack/react-query";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { showFailureNotice } from "./failure-notice";
import "./theme.css";
import "./platform.css";

// Shared query client with conservative defaults: a short stale window,
// no refetch-on-focus storms, and mutation behaviour that mirrors the
// app's original shell — mutations without their own success handler
// refresh everything; ones with handlers only mark queries stale, and a
// failed save with no error handler surfaces as a bottom notice instead
// of failing silently.
const queryClient = new QueryClient({
  mutationCache: new MutationCache({
    onSuccess: (_data, _variables, _context, mutation) => {
      if (
        mutation.options.onSuccess === undefined &&
        mutation.options.onSettled === undefined
      ) {
        void queryClient.invalidateQueries();
      } else {
        void queryClient.invalidateQueries({ refetchType: "none" });
      }
    },
    onError: (error, _variables, _context, mutation) => {
      if (
        mutation.options.onError === undefined &&
        mutation.options.onSettled === undefined
      ) {
        showFailureNotice(error);
      }
    },
  }),
  defaultOptions: {
    queries: {
      retry: 1,
      staleTime: 30_000,
      refetchOnWindowFocus: false,
    },
  },
});

const rootEl = document.getElementById("root");
if (!rootEl) {
  throw new Error("missing root element");
}

createRoot(rootEl).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <div className="app-root" data-app-root>
        <App />
      </div>
    </QueryClientProvider>
  </StrictMode>,
);
