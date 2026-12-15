import { Hand } from 'lucide-react';
import { useEffect, useState } from 'react';
import './pip.css';

// Frames are numbered left to right in the three-by-three sprite sheet.
const reactions = [
  { pose: 'wave', frame: 0, line: 'Hi! I’m Pip. I live here!' },
  { pose: 'giggle', frame: 1, line: 'Hee hee! That tickles!' },
  { pose: 'bubble', frame: 8, line: 'What’s on my nose?' },
  { pose: 'surprise', frame: 2, line: 'POP! Where did it go?' },
  { pose: 'think', frame: 3, line: 'Do fish ever get thirsty?' },
  { pose: 'wink', frame: 5, line: 'Look! My best fish face!' },
  { pose: 'jump', frame: 4, line: 'I can high-five a starfish!' },
  { pose: 'kiss', frame: 7, line: 'A little love for you!' },
  { pose: 'sleep', frame: 6, line: 'Just resting my gills…' },
] as const;

type Pose = typeof reactions[number]['pose'];

export function PipSprite({ pose }: { pose: Pose }) {
  const { frame } = reactions.find(reaction => reaction.pose === pose)!;
  return (
    <span className="pip-float" aria-hidden="true">
      <span
        key={pose}
        className={`pip-sprite pip-${pose}`}
        style={{ backgroundPosition: `${(frame % 3) * 50}% ${Math.floor(frame / 3) * 50}%` }}
      />
    </span>
  );
}

export function Pip({ paused, greeting }: { paused: boolean; greeting?: string }) {
  const [index, setIndex] = useState(0);
  const { pose, line } = reactions[index];

  useEffect(() => {
    if (paused || pose === 'sleep' || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      return;
    }
    const nap = window.setTimeout(() => setIndex(reactions.length - 1), 20000);
    return () => window.clearTimeout(nap);
  }, [paused, pose]);

  return (
    <button
      className="pip"
      aria-label={pose === 'sleep' ? 'Wake Pip' : 'Tap Pip'}
      onClick={() => setIndex(current => (current + 1) % reactions.length)}
    >
      <PipSprite pose={pose} />
      <span className="pip-speech" aria-live="polite">{pose === 'wave' && greeting ? greeting : line}</span>
      <span className="pip-hint"><Hand size={18} /> {pose === 'sleep' ? 'Wake Pip' : 'Tap Pip'}</span>
    </button>
  );
}
