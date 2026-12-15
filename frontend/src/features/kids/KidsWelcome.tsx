import { ArrowLeft, Pause, Play } from 'lucide-react';
import { useState } from 'react';
import { Pip } from './Pip';
import '@fontsource/fredoka/latin-600.css';
import './kids.css';

export function KidsWelcome({ onExit }: { onExit: () => void }) {
  const [paused, setPaused] = useState(false);

  return (
    <main className="reef" data-paused={paused}>
      <div className="reef-controls">
        <button onClick={onExit}>
          <ArrowLeft aria-hidden="true" /> Back to Nexora
        </button>
        <button
          className="motion-toggle"
          aria-label={paused ? 'Play animations' : 'Pause animations'}
          onClick={() => setPaused(!paused)}
        >
          {paused ? <Play /> : <Pause />}
        </button>
      </div>
      <div aria-hidden="true" className="bubbles">
        {[7, 16, 24, 34, 44, 58, 69, 77, 86, 94].map((left, index) => (
          <span key={left} style={{
            left: left + '%',
            width: 14 + (index % 4) * 10,
            animationDelay: -index * 3.7 + 's',
            animationDuration: 10 + (index % 5) + 's',
          }} />
        ))}
      </div>
      <div className="reef-welcome">
        <h1><small>Welcome to</small> Nexora <strong>Kids</strong></h1>
        <Pip paused={paused} />
      </div>
    </main>
  );
}
