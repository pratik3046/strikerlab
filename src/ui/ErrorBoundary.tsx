import { Component, type ErrorInfo, type ReactNode } from 'react';

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

/**
 * Lightweight React error boundary for safe crash recovery during gameplay.
 */
export default class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  public state: ErrorBoundaryState = {
    hasError: false,
    message: '',
  };

  public static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error.message || 'An unexpected rendering error occurred.',
    };
  }

  public componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('[StrikerLab] UI error boundary caught:', error, info.componentStack);
  }

  private handleReload = (): void => {
    window.location.reload();
  };

  public render(): ReactNode {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div className="flex h-dvh w-screen items-center justify-center bg-neutral-950 p-4 text-neutral-100">
        <div className="w-full max-w-sm rounded-2xl border border-rose-400/30 bg-neutral-900/90 p-6 text-center shadow-2xl">
          <div className="mb-1 text-[10px] font-semibold tracking-widest uppercase text-rose-300">
            StrikerLab Recovery
          </div>
          <h1 className="text-lg font-bold text-neutral-50">Something went wrong</h1>
          <p className="mt-2 text-xs text-neutral-400">{this.state.message}</p>
          <button
            type="button"
            onClick={this.handleReload}
            className="mt-5 w-full rounded-xl bg-amber-400 py-2.5 text-sm font-bold text-neutral-950 transition hover:bg-amber-300"
          >
            Reload Game
          </button>
        </div>
      </div>
    );
  }
}
