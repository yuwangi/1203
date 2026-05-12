import { Component, type ErrorInfo, type ReactNode } from 'react';
import logger from '../../lib/logger';

interface Props {
  children?: ReactNode;
  fallback?: ReactNode;
}

interface State {
  hasError: boolean;
}

class ErrorBoundary extends Component<Props, State> {
  public state: State = {
    hasError: false
  };

  public static getDerivedStateFromError(): State {
    return { hasError: true };
  }

  public componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    logger.error('Uncaught error:', error, errorInfo);
  }

  public render() {
    if (this.state.hasError) {
      return this.props.fallback || (
        <div className="flex h-screen w-screen flex-col items-center justify-center bg-slate-50 p-6 text-center">
          <h2 className="text-2xl font-bold text-slate-800">Oops, something went wrong.</h2>
          <p className="mt-2 text-slate-600">The application encountered an unexpected error.</p>
          <button
            onClick={() => window.location.reload()}
            className="mt-6 rounded-md bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700 transition-colors"
          >
            Reload Page
          </button>
        </div>
      );
    }

    return this.props.children;
  }
}

export default ErrorBoundary;
