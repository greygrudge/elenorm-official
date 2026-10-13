// Section-level React error boundary — for widgets that shouldn't take the
// whole route down. Route-level errors are handled by TanStack Router's
// errorComponent.

import { Component, type ErrorInfo, type ReactNode } from "react";
import { reportLovableError } from "@/lib/lovable-error-reporting";
import { toUserMessage } from "@/lib/errors/app-error";

type Props = {
  children: ReactNode;
  /** Fallback UI. Defaults to a compact inline message with retry. */
  fallback?: (args: { error: Error; reset: () => void }) => ReactNode;
  /** Short label included in error reports (e.g. "product_gallery"). */
  boundary?: string;
  /** Notify parent when caught. */
  onError?: (error: Error, info: ErrorInfo) => void;
};

type State = { error: Error | null };

export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    reportLovableError(error, {
      boundary: this.props.boundary ?? "section_error_boundary",
      componentStack: info.componentStack,
    });
    this.props.onError?.(error, info);
  }

  reset = () => this.setState({ error: null });

  render() {
    const { error } = this.state;
    if (!error) return this.props.children;

    if (this.props.fallback) {
      return this.props.fallback({ error, reset: this.reset });
    }

    return (
      <div className="border border-border bg-muted/30 p-4 text-sm">
        <p className="font-medium">Something went wrong</p>
        <p className="mt-1 text-muted-foreground">{toUserMessage(error)}</p>
        <button
          type="button"
          onClick={this.reset}
          className="mt-3 text-xs underline underline-offset-4"
        >
          Try again
        </button>
      </div>
    );
  }
}
