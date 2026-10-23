import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertOctagon, RefreshCw, Home } from 'lucide-react';

interface Props {
  children: ReactNode;
  fallback?: ReactNode;
}

interface State {
  hasError: boolean;
  error: Error | null;
  errorInfo: ErrorInfo | null;
}

/**
 * Global Error Boundary for AMS Frontend (Section L: Error handling and resilience).
 * Catches JavaScript errors anywhere in the child component tree, logs them,
 * and renders a recoverable fallback UI instead of crashing the application.
 */
export class ErrorBoundary extends Component<Props, State> {
  constructor(props: Props) {
    super(props);
    this.state = {
      hasError: false,
      error: null,
      errorInfo: null,
    };
  }

  static getDerivedStateFromError(error: Error): State {
    return {
      hasError: true,
      error,
      errorInfo: null,
    };
  }

  override componentDidCatch(error: Error, errorInfo: ErrorInfo): void {
    this.setState({ errorInfo });
    // Safe error logging: In production, stack traces are kept out of user view
    console.error('[AMS ErrorBoundary] Caught an unexpected rendering error:', error, errorInfo);
  }

  handleReset = (): void => {
    this.setState({
      hasError: false,
      error: null,
      errorInfo: null,
    });
  };

  handleReload = (): void => {
    window.location.reload();
  };

  handleGoHome = (): void => {
    window.location.hash = '#/';
    this.handleReset();
    window.location.reload();
  };

  override render(): ReactNode {
    if (this.state.hasError) {
      if (this.props.fallback) {
        return this.props.fallback;
      }

      const isDev = import.meta.env.DEV;

      return (
        <div className="min-h-screen bg-surface flex items-center justify-center p-4">
          <div className="w-full max-w-lg rounded-2xl border border-line bg-white p-6 shadow-card sm:p-8">
            <div className="flex items-center justify-between pb-4 border-b border-line mb-6">
              <div className="flex items-center gap-2">
                <div className="h-6 w-1 rounded bg-navy-800" />
                <span className="text-xs font-bold uppercase tracking-wider text-navy-800">
                  GCOE Kolhapur · AMS Resiliency
                </span>
              </div>
              <span className="inline-flex items-center px-2 py-0.5 rounded text-2xs font-mono font-medium bg-bad-fill text-bad-text border border-bad-border">
                FAIL-SAFE ACTIVE
              </span>
            </div>

            <div className="flex items-start gap-4">
              <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-bad-fill border border-bad-border text-bad-text">
                <AlertOctagon className="h-6 w-6" />
              </div>
              <div>
                <h1 className="text-xl font-bold tracking-tight text-ink-900">
                  Something went wrong
                </h1>
                <p className="mt-1 text-sm text-ink-500">
                  An unexpected application error occurred during view rendering.
                </p>
              </div>
            </div>

            <div className="mt-5 rounded-lg bg-surface border border-line p-4 text-sm text-ink-700">
              <p>
                The Attendance Management System encountered an unexpected issue while rendering this view.
                Your unsaved offline drafts in local storage remain safely preserved.
              </p>
            </div>

            {isDev && this.state.error && (
              <div className="mt-4 max-h-48 overflow-y-auto rounded-lg bg-slate-900 p-3.5 text-xs font-mono text-rose-300">
                <p className="font-bold">{this.state.error.name}: {this.state.error.message}</p>
                {this.state.errorInfo?.componentStack && (
                  <pre className="mt-2 text-slate-400">{this.state.errorInfo.componentStack}</pre>
                )}
              </div>
            )}

            <div className="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <button
                type="button"
                onClick={this.handleGoHome}
                className="inline-flex items-center justify-center gap-2 rounded-lg border border-line bg-white px-4 py-2.5 text-sm font-semibold text-ink-700 hover:bg-surface focus:outline-none focus:ring-2 focus:ring-accent"
              >
                <Home className="h-4 w-4" /> Go to home
              </button>
              <button
                type="button"
                onClick={this.handleReload}
                className="inline-flex items-center justify-center gap-2 rounded-lg bg-navy-800 px-4 py-2.5 text-sm font-semibold text-white hover:bg-navy-900 focus:outline-none focus:ring-2 focus:ring-accent"
              >
                <RefreshCw className="h-4 w-4" /> Reload view
              </button>
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
