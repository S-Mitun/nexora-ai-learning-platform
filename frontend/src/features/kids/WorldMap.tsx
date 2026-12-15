import { useEffect, useRef, useState } from 'react';
import { ArrowRight, Check, Compass, Heart, RotateCcw, Star } from 'lucide-react';
import { PipSprite } from './Pip';
import { NumberReef } from './NumberReef';
import type { Profile } from './profiles';
import './world-map.css';

const islands = [
  {
    name: 'Number Reef', id: 'numbers', pose: 'giggle',
    clue: 'Find the rainbow beads!',
    riddle: 'I have rows of beads that slide to help you count. Find me!',
    discovery: 'That’s an abacus! I count with beads when I run out of toes.',
  },
  {
    name: 'Story Lagoon', id: 'stories', pose: 'wink',
    clue: 'Find the open book with stars!',
    riddle: 'I have a spine but no bones. My pages hold a thousand worlds.',
    discovery: 'A book of sea tales! My favourite is about a shark who lost a tooth.',
  },
  {
    name: 'Discovery Depths', id: 'science', pose: 'surprise',
    clue: 'Find the blue dome with a telescope!',
    riddle: 'My lens makes faraway things look close. Where am I?',
    discovery: 'An observatory! I can see a school of fish. Who’s their teacher?',
  },
  {
    name: 'Memory Cove', id: 'memory', pose: 'bubble',
    clue: 'Find the shiny pearl in the pink shell!',
    riddle: 'I grow in a shell, layer by layer. I shine but I’m no star.',
    discovery: 'A pearl! I keep my favourite memories here. Like meeting you!',
  },
  {
    name: 'Pip’s Home', id: 'home', pose: 'kiss',
    clue: 'Find my house with a little green door!',
    riddle: 'My shell has a chimney and a front door. Where do I sleep?',
    discovery: 'My little shell house! I sleep upstairs, curled up in my tail.',
  },
] as const;

interface MapProps {
  profile?: Profile;
  playing?: boolean;
  onPlay?: () => void;
  onReturn?: () => void;
}

export function WorldMap({ profile, playing, onPlay, onReturn }: MapProps) {
  const [visited, setVisited] = useState<number[]>([]);
  const [guess, setGuess] = useState<{ index: number; missed: boolean }>();
  const [hunting, setHunting] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const found = visited.length;
  const complete = found === islands.length;
  const island = guess && islands[guess.index];
  const missed = guess?.missed;
  const target = islands[found];
  const name = profile ? `, ${profile.nickname}` : '';

  useEffect(() => { heading.current?.focus(); }, [playing]);

  if (playing && onReturn) return <NumberReef profile={profile} onReturn={onReturn} />;

  function visit(index: number) {
    const wrong = hunting && !complete && index !== found;
    setGuess({ index, missed: wrong });
    if (!wrong && !visited.includes(index)) {
      setVisited([...visited, index]);
    }
  }

  function reset(guided: boolean) {
    setHunting(guided);
    setGuess(undefined);
    setVisited([]);
  }

  function message() {
    if (missed) return `That’s ${island?.name}. ${target.clue}`;
    if (island) return island.discovery;
    if (hunting) return (profile?.age ?? 6) >= 7 ? target.riddle : target.clue;
    return `Hi${name}! Tap an island or follow my clues to find all five.`;
  }

  return (
    <section className="world-map" aria-label="Underwater world map">
      <h1 tabIndex={-1} ref={heading}>Pip’s Reef</h1>
      <div className="island-field">
        <svg className="reef-trail" aria-hidden="true" viewBox="0 0 100 100" preserveAspectRatio="none">
          <path d="M17 32 C30 52 32 12 50 23 S68 50 83 32 Q97 63 68 74 C57 61 46 91 32 74" />
          <path d="M23 17 Q50 3 77 17 C98 40 69 32 50 50 S72 58 77 82 Q50 99 23 82" />
        </svg>
        <span aria-hidden="true" className="reef-school" />
        {islands.map(({ name, id }, index) => (
          <button
            key={id}
            className={`island island-${id}`}
            data-selected={!missed && guess?.index === index}
            data-hint={missed && index === found}
            aria-label={name}
            aria-pressed={visited.includes(index)}
            onClick={() => visit(index)}
          >
            <span className="landmark">
              <span className="island-art" aria-hidden="true">
                {id === 'stories' && <Star />}
                {id === 'home' && <Heart />}
              </span>
              {visited.includes(index) && <span className="island-check"><Check /></span>}
            </span>
            <span className="island-label">{name}</span>
          </button>
        ))}
        {complete && <div className="reef-stars" aria-hidden="true">
          {Array.from({ length: 12 }, (_, i) => <Star key={i} style={{
            left: (i + .5) * 100 / 12 + '%', animationDelay: i % 4 * .12 + 's',
          }} />)}
        </div>}
      </div>
      <div className="map-guide">
        <PipSprite pose={complete ? 'jump' : missed ? 'think' : island?.pose ?? 'wave'} />
        <div className="map-speech" role="status" aria-atomic="true">
          <p>{complete ? 'High five! Reef explored!' : hunting ? 'Pip’s treasure hunt' : 'Explore with Pip'} · {found} / {islands.length}</p>
          {message()}
        </div>
        {island?.id === 'numbers' && !missed && onPlay && (
          <button className="play-maths" onClick={onPlay}>Play maths</button>
        )}
        {complete ? (
          <button onClick={() => reset(hunting)}><RotateCcw /> Play again</button>
        ) : hunting && island && !missed ? (
          <button onClick={() => setGuess(undefined)}>Next clue <ArrowRight /></button>
        ) : (
          <button onClick={() => reset(!hunting)}><Compass /> {hunting ? 'Free swim' : 'Follow Pip'}</button>
        )}
      </div>
    </section>
  );
}
