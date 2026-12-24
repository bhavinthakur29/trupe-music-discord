import { escapeMarkdown } from 'discord.js';
import { UserError } from '../core/errors.js';

export function formatTime(ms) {
  if (ms == null || ms < 0) return '?';
  const total = Math.floor(ms / 1000);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = String(total % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`;
}

export const lengthOf = (track) => (track.info.isStream ? '🔴 LIVE' : formatTime(track.info.duration));

/** Drops "(Official Video)" noise and long credit lists from video titles. */
function tidy(raw) {
  const parts = raw
    .replace(/\s*[([][^)\]]*\b(official|music video|lyrics?|lyrical|full (video|song)|visuali[sz]er)\b[^)\]]*[)\]]/gi, ' ')
    .split('|')
    .map((part) => part.replace(/\s+/g, ' ').replace(/ :/g, ':').trim())
    .filter(Boolean);
  return parts.slice(0, 2).join(' | ') || raw;
}

export function titleOf(track) {
  const title = tidy(track?.info?.title ?? 'Unknown');
  return escapeMarkdown(title.length > 80 ? `${title.slice(0, 79)}…` : title);
}

/** Accepts seconds ("90"), m:ss or h:mm:ss. */
export function parseTime(input) {
  const match = /^(\d{1,5})(?::([0-5]?\d))?(?::([0-5]?\d))?$/.exec(input.trim());
  if (!match) throw new UserError('Use a time like `90`, `1:30` or `1:02:00`.');
  return match.slice(1).filter((v) => v !== undefined).reduce((sum, part) => sum * 60 + Number(part), 0) * 1000;
}
