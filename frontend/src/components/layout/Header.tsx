import React from 'react';
import { BookOpen, Sparkles } from 'lucide-react';

export const Header: React.FC = () => {
  return (
    <header className="bg-nexora-surface-secondary border-b border-nexora-border px-6 py-4 shadow-sm">
      <div className="max-w-7xl mx-auto flex items-center justify-between">
        <div className="flex items-center space-x-3">
          <div className="w-10 h-10 rounded-xl bg-nexora-primary flex items-center justify-center text-white shadow-sm">
            <BookOpen className="w-5 h-5" />
          </div>
          <div>
            <div className="flex items-center space-x-2">
              <span className="font-bold text-xl tracking-tight text-nexora-text-main">NEXORA</span>
              <span className="inline-flex items-center px-2 py-0.5 rounded text-xs font-medium bg-nexora-surface-highlight text-nexora-primary">
                Foundation Shell
              </span>
            </div>
            <p className="text-xs text-nexora-text-secondary">
              AI-Powered Personalized Learning &amp; Knowledge Workspace
            </p>
          </div>
        </div>

        <div className="flex items-center space-x-3">
          <span className="hidden sm:inline-flex items-center text-xs text-nexora-text-secondary bg-white px-3 py-1.5 rounded-lg border border-nexora-border shadow-xs">
            <Sparkles className="w-3.5 h-3.5 text-nexora-primary mr-1.5" />
            Milestone 02 Active
          </span>
        </div>
      </div>
    </header>
  );
};

