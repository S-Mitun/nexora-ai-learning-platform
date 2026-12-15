import { ArrowLeft, Map, Pause, Play, UserPlus, Users } from 'lucide-react';
import { useState } from 'react';
import { Pip } from './Pip';
import { WorldMap } from './WorldMap';
import { Avatar, ProfileGuide } from './ProfileGuide';
import { loadProfiles, selectProfile } from './profiles';
import '@fontsource/fredoka/latin-600.css';
import './kids.css';
import './profiles.css';

export function KidsWelcome({ onExit }: { onExit: () => void }) {
  const [paused, setPaused] = useState(false);
  const [family, setFamily] = useState(loadProfiles);
  const [view, setView] = useState<'welcome' | 'profiles' | 'map' | 'maths'>('welcome');
  const exploring = view === 'map' || view === 'maths';
  const active = family.profiles.find(profile => profile.id === family.activeId);

  function back() {
    if (view === 'maths') setView('map');
    else if (exploring) setView('welcome');
    else onExit();
  }

  return (
    <main className={exploring ? 'reef ocean' : 'reef'} data-paused={paused}>
      <div className="reef-controls">
        <button onClick={back}>
          <ArrowLeft aria-hidden="true" /> {exploring ? 'Back' : 'Back to Nexora'}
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
      {exploring ? (
        <WorldMap profile={active} playing={view === 'maths'} onPlay={() => setView('maths')} onReturn={back} />
      ) : (
        <div className="reef-content">
          {view === 'profiles' ? (
            <ProfileGuide
              profiles={family.profiles}
              activeId={family.activeId}
              onClose={() => setView('welcome')}
              onChoose={profile => {
                setFamily(selectProfile(family, profile));
                setView('welcome');
              }}
            />
          ) : (
            <div className="reef-welcome">
              <h1><small>Welcome to</small> Nexora <strong>Kids</strong></h1>
              <Pip paused={paused} greeting={active ? `Hi, ${active.nickname}! Let’s play!` : 'I’m Pip! Let’s meet!'} />
              <div className="reef-links">
                <button className="reef-action" onClick={() => setView('map')}>
                  <Map size={22} /> Explore map
                </button>
                <button className="reef-action" onClick={() => setView('profiles')}>
                  {active ? <Avatar name={active.avatar} /> : family.profiles.length ? <Users /> : <UserPlus />}
                  {family.profiles.length ? 'Switch profile' : 'Create my profile'}
                </button>
              </div>
            </div>
          )}
          {family.warning && <p role="alert" className="profile-warning">{family.warning}</p>}
        </div>
      )}
    </main>
  );
}
