import { Suspense, lazy } from "react";
import { Switch, Route, Router as WouterRouter } from "wouter";
import { QueryClient, QueryClientProvider, QueryCache } from "@tanstack/react-query";
import { Toaster } from "sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { ErrorBoundary } from "react-error-boundary";
import { AlertTriangle } from "lucide-react";
import { Button } from "@/components/ui/button";
import Dashboard from "@/pages/dashboard";
import { useRealtimeSync } from "@/hooks/useRealtimeSync";
import { useOfflineQueue } from "@/hooks/useOfflineQueue";
import { saveCachedProduct } from "@/utils/db-cache";

function isProduct(obj: any): boolean {
  return obj && typeof obj === "object" && "barcode" in obj && "name" in obj && "id" in obj;
}

function extractAndCacheProducts(data: any) {
  if (!data) return;
  if (Array.isArray(data)) {
    data.forEach(extractAndCacheProducts);
    return;
  }
  if (typeof data === "object") {
    if (isProduct(data)) {
      saveCachedProduct(data);
    } else if (data.product && isProduct(data.product)) {
      saveCachedProduct(data.product);
    }
    for (const key of Object.keys(data)) {
      const val = data[key];
      if (val && typeof val === "object") {
        extractAndCacheProducts(val);
      }
    }
  }
}

// Route-level code splitting: only the landing page is in the main bundle.
// NewItem pulls in the barcode scanner (@zxing/library), the heaviest dependency.
const NotFound = lazy(() => import("@/pages/not-found"));
const Items = lazy(() => import("@/pages/items"));
const NewItem = lazy(() => import("@/pages/new-item"));
const ItemDetail = lazy(() => import("@/pages/item-detail"));
const Shopping = lazy(() => import("@/pages/shopping"));
const PrivacyPolicy = lazy(() => import("@/pages/privacy"));

function PageLoader() {
  return (
    <div className="flex items-center justify-center min-h-[50vh]" role="status" aria-label="Loading">
      <div className="h-8 w-8 animate-spin rounded-full border-2 border-muted border-t-primary" />
    </div>
  );
}

const queryClient = new QueryClient({
  queryCache: new QueryCache({
    onSuccess: (data) => {
      extractAndCacheProducts(data);
    },
  }),
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      retry: 1,
    },
  },
});

function Router() {
  return (
    <Switch>
      <Route path="/" component={Dashboard} />
      <Route path="/privacy" component={PrivacyPolicy} />
      <Route path="/items/new" component={NewItem} />
      <Route path="/items/:id" component={ItemDetail} />
      <Route path="/items" component={Items} />
      <Route path="/shopping" component={Shopping} />
      <Route component={NotFound} />
    </Switch>
  );
}

function ErrorFallback({ error, resetErrorBoundary }: any) {
  return (
    <div className="flex flex-col items-center justify-center min-h-[50vh] p-6 text-center space-y-4">
      <AlertTriangle className="w-12 h-12 text-destructive" />
      <h2 className="text-xl font-semibold text-foreground">Something went wrong</h2>
      <p className="text-sm text-muted-foreground max-w-md bg-secondary/50 p-3 rounded-lg border border-border/30 overflow-auto break-all">
        {error?.message || "An unexpected error occurred in the application UI."}
      </p>
      <Button onClick={resetErrorBoundary} variant="outline" className="mt-4 rounded-full">
        Return Home
      </Button>
    </div>
  );
}

/** Mounts background sync hooks once, inside the QueryClientProvider. */
function AppServices() {
  useRealtimeSync();
  useOfflineQueue();
  return null;
}

function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <AppServices />
        <WouterRouter base={import.meta.env.BASE_URL.replace(/\/$/, "")}>
          <ErrorBoundary FallbackComponent={ErrorFallback} onReset={() => window.location.href = "/"}>
            <Suspense fallback={<PageLoader />}>
              <Router />
            </Suspense>
          </ErrorBoundary>
        </WouterRouter>
        <Toaster
          position="bottom-center"
          toastOptions={{
            style: {
              background: "hsl(var(--card))",
              color: "hsl(var(--card-foreground))",
              border: "1px solid hsl(var(--card-border))",
              borderRadius: "0.75rem",
            },
          }}
        />
      </TooltipProvider>
    </QueryClientProvider>
  );
}

export default App;
