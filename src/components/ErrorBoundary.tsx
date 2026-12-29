import React from 'react';
import { RefreshCw } from 'lucide-react';

interface State {
  hasError: boolean;
}

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  state: State = { hasError: false };

  static getDerivedStateFromError(): State {
    return { hasError: true };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div dir="rtl" className="min-h-screen bg-[#0B0F17] flex items-center justify-center p-6">
          <div className="max-w-md w-full bg-[#111726] border border-white/[0.08] rounded-xl p-8 text-center">
            <h1 className="text-xl font-bold text-white mb-2">حدث تعارض مؤقت أثناء العرض</h1>
            <p className="text-sm text-[#94A3B8] mb-6 leading-relaxed">
              يرجى إعادة تحميل الصفحة للمتابعة من حيث توقفت. جميع بياناتك محفوظة سحابياً بأمان.
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#2DD4BF] hover:bg-[#5EEAD4] text-[#0B0F17] text-sm font-bold rounded-lg transition-colors cursor-pointer"
            >
              <RefreshCw className="w-4 h-4" />
              إعادة تحميل الصفحة
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
