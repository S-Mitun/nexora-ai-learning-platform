import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, Check, Dice5, Plus } from 'lucide-react';
import { PipSprite } from './Pip';
import { ageBand, ages, avatars, nicknameLimit, Profile } from './profiles';

export function Avatar({ name }: { name: Profile['avatar'] }) {
  const index = avatars.indexOf(name);
  return (
    <span
      className="reef-avatar"
      aria-hidden="true"
      style={{ backgroundPosition: `${index % 3 * 50}% ${Math.floor(index / 3) * 100}%` }}
    />
  );
}

const suggestions = ['Sunny', 'Bubbles', 'Pebble', 'Splash', 'Coral', 'Skipper'];
const poses = ['wave', 'think', 'wink', 'jump'] as const;

interface GuideProps {
  profiles: Profile[];
  activeId?: string;
  onChoose: (profile: Profile) => void;
  onClose: () => void;
}

export function ProfileGuide({ profiles, activeId, onChoose, onClose }: GuideProps) {
  const [step, setStep] = useState(profiles.length ? -1 : 0);
  const [name, setName] = useState('');
  const [age, setAge] = useState<number>();
  const [avatar, setAvatar] = useState<Profile['avatar']>();
  const heading = useRef<HTMLHeadingElement>(null);
  const nickname = name.trim();
  const questions = [
    'What should I call you?',
    `How old are you, ${nickname}?`,
    'Pick your ocean buddy!',
    'Does this look right?',
  ];
  const picking = step === -1;
  const ready = [Boolean(nickname), Boolean(age), Boolean(avatar), true][step];

  useEffect(() => {
    heading.current?.focus();
  }, [step]);

  function goBack() {
    if (picking || (step === 0 && !profiles.length)) onClose();
    else setStep(step - 1);
  }

  function suggestName() {
    const choices = suggestions.filter(item => item !== nickname);
    setName(choices[Math.floor(Math.random() * choices.length)]);
  }

  return (
    <section className="profile-guide">
      <PipSprite pose={picking ? 'wave' : poses[step]} />
      <div className="profile-panel">
        <div className="guide-toolbar">
          <button type="button" onClick={goBack}><ArrowLeft size={18} /> Back</button>
          {!picking && <span>Step {step + 1} of {questions.length}</span>}
        </div>
        <h2 ref={heading} tabIndex={-1}>{picking ? 'Who’s here to play?' : questions[step]}</h2>
        {picking ? (
          <>
            <div className="profile-list">
              {profiles.map(profile => (
                <button key={profile.id} onClick={() => onChoose(profile)} aria-pressed={profile.id === activeId}>
                  <Avatar name={profile.avatar} />
                  <span>{profile.nickname} · Age {profile.age}</span>
                  {profile.id === activeId && <Check size={20} />}
                </button>
              ))}
            </div>
            <button className="reef-action" onClick={() => setStep(0)}><Plus /> Add a profile</button>
          </>
        ) : (
          <form onSubmit={event => {
            event.preventDefault();
            if (!ready) return;
            if (step < questions.length - 1) setStep(step + 1);
            else if (age && avatar) onChoose({ id: crypto.randomUUID(), nickname, age, avatar });
          }}>
            {step === 0 && (
              <>
                <input
                  aria-label="Nickname" placeholder="Your nickname" autoComplete="off"
                  maxLength={nicknameLimit} value={name} onChange={event => setName(event.target.value)}
                />
                <button className="suggest-name" type="button" onClick={suggestName}>
                  <Dice5 size={21} /> Pick a name for me
                </button>
              </>
            )}
            {step === 1 && (
              <div className="age-grid">
                {ages.map(year => (
                  <button key={year} type="button" aria-pressed={age === year} onClick={() => setAge(year)}>
                    {year}
                  </button>
                ))}
              </div>
            )}
            {step === 2 && (
              <div className="avatar-grid">
                {avatars.map(friend => (
                  <button key={friend} type="button" aria-label={friend} aria-pressed={avatar === friend}
                    onClick={() => setAvatar(friend)}>
                    <Avatar name={friend} />
                  </button>
                ))}
              </div>
            )}
            {step === 3 && age && avatar && (
              <div className="profile-preview">
                <Avatar name={avatar} />
                <p>{nickname} · Age {age}</p>
                <p>{ageBand(age)}</p>
                <p>This profile stays in this browser.</p>
              </div>
            )}
            <button className="reef-action" type="submit" disabled={!ready}>
              {step === 3 ? 'Save my profile' : 'Next'} <ArrowRight size={21} />
            </button>
          </form>
        )}
      </div>
    </section>
  );
}
