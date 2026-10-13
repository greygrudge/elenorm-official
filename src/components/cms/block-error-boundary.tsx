import { Component, type ErrorInfo, type ReactNode } from "react";

interface Props {
  blockId: string;
  blockKind: string;
  children: ReactNode;
}

interface State {
  hasError: boolean;
  message?: string;
}

/**
 * Per-block error boundary — a broken block never blanks the page.
 * In dev/staff the error is visible; in production the block silently
 * renders nothing (graceful degradation).
 */
export class CmsBlockErrorBoundary extends Component<Props, State> {
  state: State = { hasError: false };

  static getDerivedStateFromError(err: unknown): State {
    return {
      hasError: true,
      message: err instanceof Error ? err.message : String(err),
    };
  }

  componentDidCatch(error: unknown, info: ErrorInfo): void {
    if (typeof window === "undefined") return;
    try {
      // Fire-and-forget beacon; DO NOT block the render.
      navigator.sendBeacon?.(
        "/api/public/cxp-events",
        new Blob(
          [
            JSON.stringify({
              events: [
                {
                  event_type: "block_error",
                  block_id: this.props.blockId,
                  block_kind: this.props.blockKind,
                  meta: {
                    message: error instanceof Error ? error.message : String(error),
                    component_stack: info.componentStack?.slice(0, 500) ?? null,
                  },
                },
              ],
            }),
          ],
          { type: "application/json" },
        ),
      );
    } catch {
      // ignore
    }
  }

  render(): ReactNode {
    if (this.state.hasError) {
      if (import.meta.env.DEV) {
        return (
          <div
            role="alert"
            className="my-4 border border-destructive/40 bg-destructive/5 px-4 py-3 text-sm"
            data-block-error-kind={this.props.blockKind}
          >
            <div className="font-semibold uppercase tracking-[0.2em] text-xs text-destructive">
              Block failed to render
            </div>
            <div className="mt-1 text-muted-foreground">
              {this.props.blockKind} · {this.state.message}
            </div>
          </div>
        );
      }
      return null;
    }
    return this.props.children;
  }
}
