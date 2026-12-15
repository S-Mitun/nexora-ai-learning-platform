import { useEffect, useRef, useState } from 'react';
import { ArrowRight, Check, Lightbulb, Minus, Plus, Shell, Star } from 'lucide-react';
import { PipSprite } from './Pip';
import { ageBand, Profile } from './profiles';
import { Mission, missionsFor, Puzzle } from './maths';
import './number-reef.css';

type Scores = Record<string, number>;

function savedRounds(key?: string): Scores {
  if (!key) return {};
  let scores: unknown;
  try {
    scores = JSON.parse(localStorage.getItem(key) ?? '{}');
  } catch (error) {
    if (error instanceof SyntaxError) return {};
    throw error;
  }
  if (!scores || typeof scores !== 'object' || Array.isArray(scores)) return {};
  const valid: Scores = {};
  for (const [id, value] of Object.entries(scores)) {
    if (typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 5) valid[id] = value;
  }
  return valid;
}

function Pearls({ count, gold = false }: { count: number; gold?: boolean }) {
  return <>{Array.from({ length: count }, (_, i) => (
    <span key={i} className={gold ? 'pearl gold' : 'pearl'} />
  ))}</>;
}

function Round({ puzzle, nickname, onSolved, onNext, last }: {
  puzzle: Puzzle;
  nickname?: string;
  onSolved: () => void;
  onNext: () => void;
  last: boolean;
}) {
  const [amount, setAmount] = useState(0);
  const [collected, setCollected] = useState<number[]>([]);
  const [marked, setMarked] = useState<number[]>([]);
  const [feedback, setFeedback] = useState<'ready' | 'hint' | 'retry' | 'correct'>('ready');
  const { board, answer, blue, gold, rows } = puzzle;
  const counting = board === 'collect';
  const building = board === 'share' || board === 'equation';
  const value = counting ? collected.length : amount;
  const solved = feedback === 'correct';
  const limit = building ? 10 : 99;
  const prompt = useRef<HTMLHeadingElement>(null);
  const guide = useRef<HTMLDivElement>(null);

  useEffect(() => { prompt.current?.focus(); }, []);
  useEffect(() => {
    if (feedback !== 'ready' && guide.current && guide.current.getBoundingClientRect().top < 0) {
      guide.current.scrollIntoView({ block: 'nearest' });
    }
  }, [feedback]);

  function check() {
    if (value === answer) {
      setFeedback('correct');
      onSolved();
    } else {
      setFeedback('retry');
    }
  }

  function toggle(items: number[], index: number) {
    return items.includes(index) ? items.filter(item => item !== index) : [...items, index];
  }

  function updateAmount(next: number) {
    setAmount(next);
    if (feedback === 'retry') setFeedback('ready');
  }

  function advice() {
    if (solved) return `Yes${nickname ? ', ' + nickname : ''}! ${puzzle.explanation}`;
    if (feedback === 'hint' && counting) {
      if (value === answer) return 'You’ve got it! Tap Check.';
      return value > answer ? 'Empty the glowing bubbles.' : puzzle.hint;
    }
    if (feedback === 'hint') return puzzle.hint;
    if (feedback === 'retry') {
      const direction = value < answer ? 'more' : 'fewer';
      if (counting) {
        const difference = Math.abs(value - answer);
        return `${value < answer ? 'Add' : 'Take away'} ${difference} ${difference === 1 ? 'pearl' : 'pearls'}. Let’s try together!`;
      }
      if (building) return `That makes ${rows * value + gold} in all. Try ${direction} in each clam.`;
      return `Try ${direction} blue pearls. ${puzzle.hint}`;
    }
    return puzzle.guide;
  }

  const bubbles = Array.from({ length: 10 }, (_, i) => i);
  const help = counting && feedback === 'hint';
  const highlighted = value > answer
    ? collected.slice(answer)
    : bubbles.filter(i => !collected.includes(i)).slice(0, answer - value);

  return (
    <>
      <div ref={guide} className="math-pip" data-feedback={feedback}>
        <PipSprite pose={solved ? 'jump' : feedback === 'ready' ? 'wave' : 'think'} />
        <p role="status">{advice()}</p>
      </div>
      <h2 tabIndex={-1} ref={prompt}>{puzzle.question}</h2>
      {counting ? (
        <div className="pearl-pool">
          {bubbles.map(i => (
            <button key={i} disabled={solved} aria-label={`Pearl ${i + 1}`} aria-pressed={collected.includes(i)}
              data-highlight={help && highlighted.includes(i)}
              onClick={() => {
                setCollected(toggle(collected, i));
                if (feedback === 'retry') setFeedback('ready');
              }}>
              {collected.includes(i) && (
                <span className={collected.indexOf(i) >= blue ? 'pearl gold' : 'pearl'}>
                  {collected.indexOf(i) + 1}
                </span>
              )}
            </button>
          ))}
        </div>
      ) : (
        <div className="math-model">
          {board === 'equation' && <div className="loose-pearls" role="img" aria-label={`${gold} loose pearls`}><Pearls count={gold} gold /></div>}
          {Array.from({ length: rows }, (_, i) => (
            <button type="button" key={i} disabled={solved} aria-pressed={marked.includes(i)}
              aria-label={`Row ${i + 1}, ${building ? amount : blue} blue${board === 'ratio' ? ', ' + gold + ' gold' : ''}`}
              onClick={() => setMarked(toggle(marked, i))}>
              <span className="math-clam" aria-hidden="true" />
              {board === 'ratio' && <Pearls count={gold} gold />}
              <Pearls count={building ? amount : blue} />
              {building && !amount && <span>?</span>}
              {marked.includes(i) && <Check size={18} />}
            </button>
          ))}
          {!building && <p className="row-count">
            {marked.length ? `${marked.length} × ${blue} = ${marked.length * blue} blue pearls` : 'Tap a row to count its blue pearls.'}
          </p>}
        </div>
      )}
      <div className="math-answer">
        {counting ? <span>Collected · {value}</span> : (
          <>
            <label htmlFor="answer">{building ? 'In each clam' : 'Blue pearls'}</label>
            <button aria-label="Remove one" disabled={solved || !amount} onClick={() => updateAmount(amount - 1)}><Minus /></button>
            <input id="answer" type="number" min="0" max={limit} inputMode="numeric" disabled={solved}
              value={amount || ''} placeholder="0"
              onChange={event => {
                const next = Number(event.target.value);
                if (Number.isInteger(next) && next >= 0 && next <= limit) updateAmount(next);
              }}
              onKeyDown={event => {
                if (event.key === 'Enter' && amount) {
                  event.preventDefault();
                  check();
                }
              }} />
            <button aria-label="Add one" disabled={solved || amount === limit} onClick={() => updateAmount(amount + 1)}><Plus /></button>
          </>
        )}
      </div>
      <div className="math-actions">
        {solved ? (
          <button className="reef-action" onClick={onNext}>{last ? 'Finish' : 'Next puzzle'} <ArrowRight /></button>
        ) : (
          <>
            <button className="math-hint" onClick={() => setFeedback('hint')}><Lightbulb size={19} /> Hint</button>
            <button className="reef-action" disabled={!value} onClick={check}>Check <Check /></button>
          </>
        )}
      </div>
    </>
  );
}

export function NumberReef({ profile, onReturn }: { profile?: Profile; onReturn: () => void }) {
  const [age, setAge] = useState(profile?.age);
  const [mission, setMission] = useState<Mission>();
  const [round, setRound] = useState(0);
  const [warning, setWarning] = useState(false);
  const key = profile && `nexora.kids.maths.v1.${profile.id}`;
  const [scores, setScores] = useState(() => {
    try {
      return savedRounds(key);
    } catch {
      return {};
    }
  });
  const heading = useRef<HTMLHeadingElement>(null);
  const puzzle = mission?.puzzles[round];

  useEffect(() => {
    if (!puzzle) heading.current?.focus();
  }, [age, mission, puzzle]);

  function recordSolved() {
    if (!mission) return;
    const completed = Math.max(scores[mission.id] ?? 0, round + 1);
    const next = { ...scores, [mission.id]: completed };
    setScores(next);
    if (!key) return;
    try {
      const latest = savedRounds(key);
      for (const [id, count] of Object.entries(next)) {
        latest[id] = Math.max(latest[id] ?? 0, count);
      }
      localStorage.setItem(key, JSON.stringify(latest));
      setScores(latest);
      setWarning(false);
    } catch {
      setWarning(true);
    }
  }

  return (
    <section className="number-reef">
      <h1 ref={heading} tabIndex={-1}>Number Reef</h1>
      <div className="math-card">
        {!age ? (
          <>
            <PipSprite pose="wave" />
            <h2>How old are you?</h2>
            {[[4, 6], [7, 10], [11, 14]].map(([start, end]) => (
              <button key={start} className="math-option" onClick={() => setAge(start)}>
                Ages {start}–{end} <ArrowRight />
              </button>
            ))}
          </>
        ) : !mission ? (
          <>
            <PipSprite pose="wink" />
            <h2>Pick a mission{profile && `, ${profile.nickname}`}!</h2>
            <p>{ageBand(age)} · 5 puzzles each</p>
            {missionsFor(age).map(item => {
              const done = scores[item.id] ?? 0;
              const replay = done === item.puzzles.length;
              return (
                <button key={item.id} className="math-option" onClick={() => {
                  setMission(item);
                  setRound(replay ? 0 : done);
                }}>
                  <Shell /> {item.title}
                  <span>{replay ? 'Replay' : done ? `Resume · ${done}/5` : 'Start'}</span>
                </button>
              );
            })}
            {!profile && <button className="math-hint" onClick={() => setAge(undefined)}>Change age group</button>}
          </>
        ) : puzzle ? (
          <>
            <div className="math-progress">
              <button onClick={() => setMission(undefined)}>Missions</button>
              <span>{mission.title} · {round + 1}/5</span>
            </div>
            <Round key={round} puzzle={puzzle} nickname={profile?.nickname} last={round === mission.puzzles.length - 1}
              onSolved={recordSolved} onNext={() => setRound(round + 1)} />
          </>
        ) : (
          <>
            <div className="math-celebration">
              <PipSprite pose="jump" />
              <div aria-hidden="true">
                {mission.puzzles.map((item, i) => (
                  <Star key={item.question} style={{ animationDelay: i * .13 + 's' }} />
                ))}
              </div>
            </div>
            <h2>All five solved!</h2>
            <p>{mission.title} complete. High five{profile && `, ${profile.nickname}`}!</p>
            <button className="reef-action" onClick={() => setMission(undefined)}>More missions</button>
            <button className="math-hint" onClick={onReturn}>Back to map</button>
          </>
        )}
        {warning && <p role="alert">I can only remember these rounds until you leave Number Reef.</p>}
      </div>
    </section>
  );
}
