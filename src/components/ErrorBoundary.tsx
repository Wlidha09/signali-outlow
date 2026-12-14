import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

function formatReadableError(raw: string): string {
  try {
    const parsed = JSON.parse(raw) as { error?: string; operationType?: string; path?: string };
    if (parsed && typeof parsed.error === 'string') {
      if (parsed.error.toLowerCase().includes('permission')) {
        return `Accès refusé par les règles de sécurité Firestore (${parsed.operationType ?? 'opération'} sur ${parsed.path ?? 'ressource'}).`;
      }
      return parsed.error;
    }
  } catch {
    // non-JSON error message
  }
  return raw || 'Une erreur inattendue est survenue.';
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = {
    hasError: false,
    message: '',
  };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: formatReadableError(error.message),
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('Signali ErrorBoundary:', error.message, info.componentStack);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#F1F5F9] flex items-center justify-center p-6">
          <div className="max-w-md w-full rounded-3xl bg-white card-elevated p-7 space-y-4 text-center">
            <AlertTriangle size={32} className="mx-auto text-[#DC2626]" aria-hidden="true" />
            <h1 className="text-lg font-extrabold text-[#0F172A]">Interruption Signali</h1>
            <p className="text-sm text-slate-600 leading-relaxed">{this.state.message}</p>
            <button
              type="button"
              onClick={() => this.setState({ hasError: false, message: '' })}
              className="min-h-[46px] px-5 rounded-xl bg-[#059669] hover:bg-[#047857] text-white font-bold text-sm inline-flex items-center gap-2"
            >
              <RotateCcw size={16} aria-hidden="true" />
              <span>Réessayer</span>
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
