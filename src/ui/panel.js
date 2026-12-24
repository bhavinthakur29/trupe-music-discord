import { ActionRowBuilder, ButtonBuilder, ButtonStyle } from 'discord.js';
import { embed } from './embeds.js';
import { formatTime, lengthOf, titleOf } from './format.js';

const BAR = 14;

function panelEmbed(player) {
  const track = player?.queue.current;
  if (!track) return embed('MUSIC PANEL', player ? 'Nothing is playing. Use `/play` to add a track.' : 'Stopped. Use `/play` to start again.');

  const { info } = track;
  const result = embed('MUSIC PANEL', `**${titleOf(track)}**${info.author ? `\n${info.author.slice(0, 100)}` : ''}`);
  if (/^https?:\/\//.test(info.uri ?? '')) result.setURL(info.uri);
  result.addFields(
    { name: 'Requested by', value: track.requester?.id ? `<@${track.requester.id}>` : 'Unknown', inline: true },
    { name: 'Up next', value: player.queue.tracks[0] ? titleOf(player.queue.tracks[0]) : 'Nothing', inline: true }
  );
  if (info.isStream) {
    result.addFields({ name: 'Progress', value: lengthOf(track) });
  } else {
    const position = Math.max(0, Math.min(player.position, info.duration));
    const filled = Math.round(BAR * (info.duration ? position / info.duration : 0));
    result.addFields({
      name: 'Progress',
      value: `${'▬'.repeat(filled)}🔘${'▬'.repeat(BAR - filled)}\n\`${formatTime(position)} / ${formatTime(info.duration)}\``,
    });
  }
  return result.setFooter({ text: [player.paused && '⏸ Paused', `🔊 ${player.volume}%`, `🔁 ${player.repeatMode}`].filter(Boolean).join(' · ') });
}

export function panelView(player) {
  const playing = Boolean(player?.queue.current);
  const loopMode = player?.repeatMode ?? 'off';
  // Icons only: labelled buttons wrap unevenly on narrow screens.
  const button = (action, emoji, disabled, style = ButtonStyle.Secondary) =>
    new ButtonBuilder().setCustomId(`music:${action}`).setEmoji(emoji).setStyle(style).setDisabled(disabled);

  const rows = [
    new ActionRowBuilder().addComponents(
      button('volDown', '🔉', !player || player.volume <= 0),
      button('previous', '⏮️', !player?.queue.previous.length),
      button('pause', player?.paused ? '▶️' : '⏸️', !playing, ButtonStyle.Primary),
      button('skip', '⏭️', !playing),
      button('volUp', '🔊', !player || player.volume >= 100)
    ),
    new ActionRowBuilder().addComponents(
      button('loop', loopMode === 'track' ? '🔂' : '🔁', !player, loopMode === 'off' ? ButtonStyle.Secondary : ButtonStyle.Success),
      button('stop', '⏹️', !player, ButtonStyle.Danger),
      button('queue', '📋', !player),
      button('filterReset', '🎚️', !player),
      button('refresh', '🔄', !player)
    ),
  ];
  return { embeds: [panelEmbed(player)], components: rows };
}
