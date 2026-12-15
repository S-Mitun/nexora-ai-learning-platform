export const avatars = ['Turtle', 'Clownfish', 'Octopus', 'Shark', 'Starfish', 'Crab'] as const;
export const ages = Array.from({ length: 11 }, (_, index) => index + 4);
export const nicknameLimit = 16;

export interface Profile {
  id: string;
  nickname: string;
  age: number;
  avatar: typeof avatars[number];
}

export function ageBand(age: number) {
  if (age <= 6) return 'Little Explorers';
  if (age <= 10) return 'Ocean Adventurers';
  return 'Deep Sea Researchers';
}

const key = 'nexora.kids.profiles.v1';

function isProfile(value: Profile) {
  return value && typeof value.id === 'string' && value.id.length > 0 &&
    typeof value.nickname === 'string' && value.nickname.trim().length > 0 &&
    value.nickname.length <= nicknameLimit && ages.includes(value.age) && avatars.includes(value.avatar);
}

interface ProfileState {
  profiles: Profile[];
  activeId?: string;
  warning?: string;
}

export function loadProfiles(): ProfileState {
  try {
    const raw = localStorage.getItem(key);
    if (raw === null) return { profiles: [] };
    const data = JSON.parse(raw);
    if (Array.isArray(data?.profiles)) {
      const profiles: Profile[] = data.profiles.filter(isProfile);
      const activeId = profiles.find(profile => profile.id === data.activeId)?.id;
      return { profiles, activeId };
    }
  } catch {
    // Keep the reef usable when storage is unavailable or unreadable.
  }
  return { profiles: [], warning: 'I couldn’t open your profiles. New ones will only last this visit.' };
}

export function selectProfile(state: ProfileState, profile: Profile): ProfileState {
  const latest = state.warning ? state : loadProfiles();
  const profiles = latest.warning ? state.profiles : latest.profiles;
  const next = {
    profiles: profiles.some(item => item.id === profile.id) ? profiles : [...profiles, profile],
    activeId: profile.id,
  };
  if (latest.warning) return { ...next, warning: latest.warning };
  try {
    localStorage.setItem(key, JSON.stringify(next));
    return next;
  } catch {
    return { ...next, warning: 'I couldn’t save your changes. They’ll only last this visit.' };
  }
}
