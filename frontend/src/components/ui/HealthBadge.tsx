import React from 'react';
import { CheckCircle2, AlertCircle, RefreshCw } from 'lucide-react';
import { HealthResponse, ConnectionStatus } from '../../types';

interface HealthBadgeProps {
  status: ConnectionStatus;
  healthData: HealthResponse | null;
  latencyMs: number | null;
  errorMessage: string | null;
  onRefresh: () => void;
}

export const HealthBadge: React.FC<HealthBadgeProps> = ({
  status,
  healthData,
  latencyMs,
  errorMessage,
  onRefresh,
}) => {
  return (
    <div className="bg-white rounded-xl border border-nexora-border p-5 shadow-xs transition-all">
      <div className="flex items-center justify-between mb-3">
        <h3 className="text-sm font-semibold text-nexora-text-main flex items-center gap-2">
          <span>Backend Connectivity</span>
        </h3>
        <button
          onClick={onRefresh}
          disabled={status === 'loading'}
          aria-label="Refresh API Status"
          className="inline-flex items-center text-xs font-medium text-nexora-primary hover:text-nexora-primary-hover disabled:opacity-50 transition-colors p-1 rounded hover:bg-nexora-surface-highlight focus-visible:outline-nexora-focus"
        >
          <RefreshCw className={`w-3.5 h-3.5 mr-1 ${status === 'loading' ? 'animate-spin' : ''}`} />
          Check Now
        </button>
      </div>

      {status === 'loading' && (
        <div className="flex items-center space-x-3 text-nexora-text-secondary py-2" data-testid="status-loading">
          <div className="w-2.5 h-2.5 rounded-full bg-nexora-primary animate-pulse" />
          <span className="text-xs">Querying /api/v1/health via Vite proxy...</span>
        </div>
      )}

      {status === 'connected' && healthData && (
        <div className="space-y-2" data-testid="status-connected">
          <div className="inline-flex items-center px-2.5 py-1 rounded-md text-xs font-medium bg-emerald-50 text-emerald-700 border border-emerald-200">
            <CheckCircle2 className="w-3.5 h-3.5 mr-1.5 text-emerald-600" />
            Backend Online ({latencyMs}ms)
          </div>

          <div className="grid grid-cols-2 gap-2 text-xs pt-2 border-t border-nexora-border">
            <div>
              <span className="text-nexora-text-secondary block">Service:</span>
              <span className="font-medium text-nexora-text-main">{healthData.service}</span>
            </div>
            <div>
              <span className="text-nexora-text-secondary block">Version:</span>
              <span className="font-medium text-nexora-text-main">v{healthData.version}</span>
            </div>
            <div>
              <span className="text-nexora-text-secondary block">Environment:</span>
              <span className="font-medium text-nexora-text-main capitalize">{healthData.environment}</span>
            </div>
            <div>
              <span className="text-nexora-text-secondary block">Endpoint:</span>
              <span className="font-mono text-[11px] text-nexora-text-main">/api/v1/health</span>
            </div>
          </div>
        </div>
      )}

      {status === 'unavailable' && (
        <div className="space-y-3" data-testid="status-unavailable">
          <div className="inline-flex items-center px-2.5 py-1 rounded-md text-xs font-medium bg-amber-50 text-amber-800 border border-amber-200">
            <AlertCircle className="w-3.5 h-3.5 mr-1.5 text-amber-600" />
            Backend Unavailable
          </div>
          <p className="text-xs text-nexora-text-secondary">
            {errorMessage || 'FastAPI server at http://127.0.0.1:8000 is not reachable.'}
          </p>
          <div className="bg-nexora-surface-subtle p-2.5 rounded-lg border border-nexora-border text-[11px] font-mono text-nexora-text-secondary">
            Start backend: <code>.\scripts\windows\run-backend.ps1</code>
          </div>
        </div>
      )}
    </div>
  );
};

