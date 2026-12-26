import { ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder } from 'discord.js';
import { formatTime, lengthOf, titleOf } from './format.js';

export { titleOf };

const COLOR = 0x5865f2;
const PAGE_SIZE = 10;

export function embed(title, description) {
  const result = new EmbedBuilder().setColor(COLOR).setTitle(title);
  if (description) result.setDescription(description);
  return result;
}

export const errorEmbed = (text) => new EmbedBuilder().setColor(0xed4245).setDescription(text);

export const card = (title, description) => ({ embeds: [embed(title, description)] });

export function addedCard({ track, added, playlist, position, waitMs, undoId }) {
  const what = playlist ? `**${added} tracks** from **${playlist}**` : `**${titleOf(track)}** \`${lengthOf(track)}\``;
  const wait = waitMs == null ? '' : ` · starts in about ${formatTime(waitMs)}`;
  const now = new ButtonBuilder().setCustomId(`playnow:${undoId}`).setLabel('Play now').setStyle(ButtonStyle.Primary);
  const undo = new ButtonBuilder().setCustomId(`undo:${undoId}`).setLabel('Remove').setStyle(ButtonStyle.Secondary);
  return {
    embeds: [embed('Added to queue', what).setFooter({ text: `Position ${position}${wait}` })],
    components: undoId ? [new ActionRowBuilder().addComponents(now, undo)] : [],
  };
}

export function queueView(player, page = 0) {
  const current = player?.queue.current;
  const tracks = player?.queue.tracks ?? [];
  if (!current && !tracks.length) return { ...card('Queue', 'The queue is empty. Add something with `/play`.'), components: [] };

  const pages = Math.max(1, Math.ceil(tracks.length / PAGE_SIZE));
  const index = Math.max(0, Math.min(page, pages - 1));
  const lines = tracks
    .slice(index * PAGE_SIZE, (index + 1) * PAGE_SIZE)
    .map((t, i) => `**${index * PAGE_SIZE + i + 1}.** ${titleOf(t)} \`${lengthOf(t)}\``);
  const total = tracks.reduce((sum, t) => sum + (t.info.isStream ? 0 : t.info.duration ?? 0), 0);

  const result = embed('Queue').setFooter({
    text: `Page ${index + 1}/${pages} · ${tracks.length} waiting · ${formatTime(total)}`,
  });
  if (current) result.addFields({ name: 'Now playing', value: `**${titleOf(current)}** \`${lengthOf(current)}\`` });
  if (lines.length) result.addFields({ name: 'Up next', value: lines.join('\n').slice(0, 1024) });

  const button = (id, label, disabled) =>
    new ButtonBuilder().setCustomId(id).setLabel(label).setStyle(ButtonStyle.Secondary).setDisabled(disabled);
  const row = new ActionRowBuilder().addComponents(
    button(`queue:${index - 1}:prev`, 'Previous page', index === 0),
    button(`queue:${index + 1}:next`, 'Next page', index >= pages - 1)
  );
  return { embeds: [result], components: pages > 1 ? [row] : [] };
}
