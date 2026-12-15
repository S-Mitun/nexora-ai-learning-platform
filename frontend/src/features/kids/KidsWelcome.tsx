import { ArrowLeft, Pause, Play, UserPlus, Users } from 'lucide-react';
import { useState } from 'react';
import { Pip } from './Pip';
import { Avatar, ProfileGuide } from './ProfileGuide';
import { loadProfiles, selectProfile } from './profiles';
import '@fontsource/fredoka/latin-600.css';
import './kids.css';
import './profiles.css';

export function KidsWelcome({ onExit }: { onExit: () => void }) {
  const [paused, setPaused] = useState(false);
  const [family, setFamily] = useState(loadProfiles);
  const [showGuide, setShowGuide] = useState(false);
  const active = family.profiles.find(profile => profile.id === family.activeId);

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
      <div className="reef-content">
        {showGuide ? (
          <ProfileGuide
            profiles={family.profiles}
            activeId={family.activeId}
            onClose={() => setShowGuide(false)}
            onChoose={profile => {
              setFamily(selectProfile(family, profile));
              setShowGuide(false);
            }}
          />
        ) : (
          <div className="reef-welcome">
            <h1><small>Welcome to</small> Nexora <strong>Kids</strong></h1>
            <Pip paused={paused} greeting={active ? `Hi, ${active.nickname}! Let’s play!` : 'I’m Pip! Let’s meet!'} />
            <button className="reef-action" onClick={() => setShowGuide(true)}>
              {active ? <Avatar name={active.avatar} /> : family.profiles.length ? <Users /> : <UserPlus />}
              {family.profiles.length ? 'Switch profile' : 'Create my profile'}
            </button>
          </div>
        )}
        {family.warning && <p role="alert" className="profile-warning">{family.warning}</p>}
      </div>
    </main>
  );
}
