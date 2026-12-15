import React from 'react';
import { BookOpen, Sparkles } from 'lucide-react';

export const Header: React.FC<{ onEnter: () => void }> = ({ onEnter }) => {
  return (
    <header className="bg-nexora-surface-secondary border-b border-nexora-border px-6 py-4 shadow-sm">
      <div className="max-w-7xl mx-auto flex items-center justify-between gap-2 flex-wrap sm:flex-nowrap">
        <div className="flex items-center space-x-3">
          <div className="w-10 h-10 rounded-xl bg-nexora-primary flex items-center justify-center text-white shadow-sm">
            <BookOpen className="w-5 h-5" />
          </div>
          <div>
            <div className="flex items-center space-x-2">
              <span className="font-bold text-xl tracking-tight text-nexora-text-main">NEXORA</span>
              <span className="hidden md:inline-flex items-center px-2 py-0.5 rounded text-xs font-medium bg-nexora-surface-highlight text-nexora-primary">
                Foundation Shell
              </span>
            </div>
            <p className="hidden sm:block text-xs text-nexora-text-secondary">
              AI-Powered Personalized Learning &amp; Knowledge Workspace
            </p>
          </div>
        </div>

        <button onClick={onEnter} className="inline-flex shrink-0 items-center gap-2 rounded-full bg-blue-700 hover:bg-blue-800 text-white font-bold px-4 py-3 shadow-md">
          <Sparkles size={18} aria-hidden="true" /> Kids Mode
        </button>
      </div>
    </header>
  );
};

