import React, { useEffect, useState, useCallback } from 'react';
import { Header } from './components/layout/Header';
import { KidsWelcome } from './features/kids/KidsWelcome';
import { HealthBadge } from './components/ui/HealthBadge';
import { getHealthStatus } from './services/api';
import { HealthResponse, ConnectionStatus } from './types';
import { Layers, ShieldCheck, Palette, FileCode2 } from 'lucide-react';

const modeKey = 'nexora.kidsMode';

export const App: React.FC = () => {
  const [kids, setKids] = useState(() => {
    try {
      return localStorage.getItem(modeKey) === 'true';
    } catch {
      return false;
    }
  });

  function switchMode() {
    setKids(!kids);
    try {
      localStorage.setItem(modeKey, String(!kids));
    } catch {
      // Keep switching available when storage is blocked.
    }
  }

  return kids ? <KidsWelcome onExit={switchMode} /> : <Workspace onEnter={switchMode} />;
};

function Workspace({ onEnter }: { onEnter: () => void }) {
  const [status, setStatus] = useState<ConnectionStatus>('loading');
  const [healthData, setHealthData] = useState<HealthResponse | null>(null);
  const [latencyMs, setLatencyMs] = useState<number | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const checkHealth = useCallback(async () => {
    setStatus('loading');
    setErrorMessage(null);
    try {
      const { data, latencyMs: latency } = await getHealthStatus();
      setHealthData(data);
      setLatencyMs(latency);
      setStatus('connected');
    } catch (err) {
      setHealthData(null);
      setLatencyMs(null);
      setStatus('unavailable');
      setErrorMessage(err instanceof Error ? err.message : 'Unknown network failure');
    }
  }, []);

  useEffect(() => {
    checkHealth();
  }, [checkHealth]);

  return (
    <div className="min-h-screen bg-nexora-bg flex flex-col font-sans text-nexora-text-main">
      <Header onEnter={onEnter} />

      <main className="flex-1 max-w-7xl w-full mx-auto px-6 py-8">
        {/* Welcome & Status Banner */}
        <div className="mb-8">
          <div className="bg-white rounded-2xl border border-nexora-border p-6 shadow-xs">
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-center">
              <div className="lg:col-span-2 space-y-2">
                <div className="inline-flex items-center px-2.5 py-1 rounded-md text-xs font-semibold bg-nexora-surface-highlight text-nexora-primary">
                  Milestone 02 Foundation Active
                </div>
                <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-nexora-text-main">
                  AI-Powered Learning &amp; Knowledge Workspace
                </h1>
                <p className="text-sm text-nexora-text-secondary leading-relaxed">
                  Welcome to Nexora. This is the application foundation shell established in Milestone 02.
                  Educational materials uploaded by students will anchor all downstream AI conversations,
                  study notes, practice questions, and scientific simulations.
                </p>
              </div>

              {/* Real Backend Status Widget */}
              <div>
                <HealthBadge
                  status={status}
                  healthData={healthData}
                  latencyMs={latencyMs}
                  errorMessage={errorMessage}
                  onRefresh={checkHealth}
                />
              </div>
            </div>
          </div>
        </div>

        {/* Foundation Architecture Grid */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6 mb-8">
          {/* Card 1: Decoupled Monorepo */}
          <div className="bg-white rounded-xl border border-nexora-border p-6 shadow-xs hover:border-nexora-primary/40 transition-colors">
            <div className="w-10 h-10 rounded-lg bg-nexora-surface-secondary flex items-center justify-center text-nexora-primary mb-4">
              <Layers className="w-5 h-5" />
            </div>
            <h2 className="text-base font-semibold text-nexora-text-main mb-2">Decoupled Monorepo</h2>
            <p className="text-xs text-nexora-text-secondary leading-relaxed">
              Organized into <code className="bg-nexora-surface-subtle px-1.5 py-0.5 rounded text-[11px]">frontend/</code> (React 18, Vite, TypeScript)
              and <code className="bg-nexora-surface-subtle px-1.5 py-0.5 rounded text-[11px]">backend/</code> (FastAPI, Python 3.12) with unified engineering governance.
            </p>
          </div>

          {/* Card 2: Light-Blue Visual Identity */}
          <div className="bg-white rounded-xl border border-nexora-border p-6 shadow-xs hover:border-nexora-primary/40 transition-colors">
            <div className="w-10 h-10 rounded-lg bg-nexora-surface-secondary flex items-center justify-center text-nexora-primary mb-4">
              <Palette className="w-5 h-5" />
            </div>
            <h2 className="text-base font-semibold text-nexora-text-main mb-2">Light-Blue Design System</h2>
            <p className="text-xs text-nexora-text-secondary leading-relaxed">
              Permanent visual identity with 11 centralized design tokens (<code className="text-[11px]">#F3F8FF</code> baseline) meeting WCAG 2.2 AA accessibility standards.
            </p>
          </div>

          {/* Card 3: Rigorous Validation & Governance */}
          <div className="bg-white rounded-xl border border-nexora-border p-6 shadow-xs hover:border-nexora-primary/40 transition-colors">
            <div className="w-10 h-10 rounded-lg bg-nexora-surface-secondary flex items-center justify-center text-nexora-primary mb-4">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <h2 className="text-base font-semibold text-nexora-text-main mb-2">No Fake Functionality</h2>
            <p className="text-xs text-nexora-text-secondary leading-relaxed">
              Zero fabricated student statistics or dummy dashboards. Every state reflects genuine backend responses, verified database rows, and authenticated contexts.
            </p>
          </div>
        </div>

        {/* Design System Token Showcase */}
        <div className="bg-white rounded-2xl border border-nexora-border p-6 shadow-xs mb-8">
          <div className="flex items-center space-x-2 mb-4">
            <FileCode2 className="w-5 h-5 text-nexora-primary" />
            <h2 className="text-base font-semibold text-nexora-text-main">Permanent Design Tokens Verification</h2>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-6 gap-3">
            <div className="p-3 rounded-lg border border-nexora-border bg-[#F3F8FF]">
              <span className="text-[11px] font-mono text-nexora-text-secondary block">App Background</span>
              <span className="text-xs font-bold text-nexora-text-main">#F3F8FF</span>
            </div>
            <div className="p-3 rounded-lg border border-nexora-border bg-[#FFFFFF]">
              <span className="text-[11px] font-mono text-nexora-text-secondary block">Main Surface</span>
              <span className="text-xs font-bold text-nexora-text-main">#FFFFFF</span>
            </div>
            <div className="p-3 rounded-lg border border-nexora-border bg-[#EAF3FF]">
              <span className="text-[11px] font-mono text-nexora-text-secondary block">Secondary</span>
              <span className="text-xs font-bold text-nexora-text-main">#EAF3FF</span>
            </div>
            <div className="p-3 rounded-lg border border-nexora-border bg-[#DCEBFA]">
              <span className="text-[11px] font-mono text-nexora-text-secondary block">Highlight</span>
              <span className="text-xs font-bold text-nexora-text-main">#DCEBFA</span>
            </div>
            <div className="p-3 rounded-lg border border-nexora-border bg-[#2F6DB5] text-white">
              <span className="text-[11px] font-mono opacity-80 block">Primary Action</span>
              <span className="text-xs font-bold">#2F6DB5</span>
            </div>
            <div className="p-3 rounded-lg border border-nexora-border bg-white">
              <span className="text-[11px] font-mono text-nexora-text-secondary block">Heading Text</span>
              <span className="text-xs font-bold text-[#17324D]">#17324D</span>
            </div>
          </div>
        </div>
      </main>

      {/* Footer */}
      <footer className="bg-nexora-surface-secondary border-t border-nexora-border py-4 px-6 text-center text-xs text-nexora-text-secondary">
        <p>NEXORA Platform &bull; Milestone 02 Technical Foundation &bull; Governed by PROJECT_RULES.md</p>
      </footer>
    </div>
  );
};

export default App;

