import { requireSameChannel } from '../services/permissions.js';
import { queueView } from '../ui/embeds.js';
import { PRIVATE, replyError } from './reply.js';

const ACTIONS = {
  pause: (players, guildId) => players.togglePause(guildId),
  skip: (players, guildId) => players.skip(guildId),
  previous: (players, guildId) => players.previous(guildId),
  stop: (players, guildId) => players.stop(guildId),
  loop: (players, guildId) => players.cycleLoop(guildId),
  volDown: (players, guildId) => players.changeVolume(guildId, -10),
  volUp: (players, guildId) => players.changeVolume(guildId, 10),
  filterReset: (players, guildId) => players.filter(guildId, 'off'),
  refresh: async () => {},
};

export async function handleButton(app, interaction) {
  const { guildId, member, customId } = interaction;
  const [scope, value] = customId.split(':');
  try {
    if (scope === 'queue') {
      return await interaction.update(queueView(app.players.get(guildId), Number(value)));
    }
    if (scope !== 'music') return;
    if (value === 'queue') {
      return await interaction.reply({ ...queueView(app.players.get(guildId)), flags: PRIVATE });
    }
    const action = ACTIONS[value];
    if (!action) return;
    if (value !== 'refresh') requireSameChannel(member, app.players.get(guildId));
    await interaction.deferUpdate();
    await action(app.players, guildId);
    app.panel.adopt(guildId, interaction.message);
    // Skip and Back redraw when the new track starts; everything else redraws now.
    if (value !== 'skip' && value !== 'previous') await interaction.editReply(app.panel.view(guildId));
    // Stop may have removed the player before this panel was adopted.
    if (value === 'stop') await app.panel.close(guildId);
  } catch (err) {
    await replyError(interaction, err);
  }
}
