import { RefreshCw, WifiOff, CloudOff } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useOnlineStatus } from "@/hooks/useOnlineStatus";

function describe(error: unknown, isOnline: boolean) {
  const status = (error as { status?: number } | null)?.status;
  if (!isOnline) {
    return {
      icon: WifiOff,
      title: "You're offline",
      body: "Reconnect and we'll load your pantry again.",
    };
  }
  if (status === 429) {
    return {
      icon: CloudOff,
      title: "Too many requests",
      body: "Give it a minute, then try again. Your items are safe.",
    };
  }
  return {
    icon: CloudOff,
    title: "Couldn't load this",
    body: "Something went wrong on our side. Your items are safe.",
  };
}

/**
 * Shown when a query failed and there is nothing cached to display.
 * Never use EmptyState for this: an error is not an empty pantry.
 */
export function ErrorState({
  error,
  onRetry,
  isRetrying,
}: {
  error?: unknown;
  onRetry: () => void;
  isRetrying?: boolean;
}) {
  const isOnline = useOnlineStatus();
  const { icon: Icon, title, body } = describe(error, isOnline);

  return (
    <div
      role="alert"
      className="flex flex-col items-center justify-center text-center p-8 bg-card/50 rounded-2xl border border-dashed border-border/60"
    >
      <div className="w-16 h-16 rounded-full bg-secondary flex items-center justify-center mb-4 text-muted-foreground">
        <Icon className="w-8 h-8" aria-hidden="true" />
      </div>
      <h3 className="text-lg font-serif font-medium text-foreground mb-2">{title}</h3>
      <p className="text-sm text-muted-foreground max-w-[260px] mb-6">{body}</p>
      <Button onClick={onRetry} disabled={isRetrying} className="rounded-full px-5">
        <RefreshCw className={`w-4 h-4 ${isRetrying ? "animate-spin" : ""}`} aria-hidden="true" />
        {isRetrying ? "Retrying…" : "Try again"}
      </Button>
    </div>
  );
}
