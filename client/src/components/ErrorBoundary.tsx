import { Component, ReactNode } from 'react';

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  error: Error | null;
}

export default class ErrorBoundary extends Component<Props, State> {
  state: State = { hasError: false, error: null };

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, info: { componentStack: string }) {
    console.error('[ErrorBoundary]', error, info.componentStack);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div style={{ padding: '2rem', color: '#f8d56b', fontFamily: 'monospace' }}>
          <h2>Something went wrong</h2>
          <pre style={{ fontSize: '0.8rem', opacity: 0.7 }}>{this.state.error?.message}</pre>
        </div>
      );
    }
    return this.props.children;
  }
}
