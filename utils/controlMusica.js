const { PermissionFlagsBits: P } = require('discord.js');
const { obtenerConfigServidor } = require('./logger');
const { ErrorAudio } = require('../audio/protocolo');

function esDj(interaction, config = obtenerConfigServidor(interaction.guildId)) {
    const permissions = interaction.memberPermissions || interaction.member?.permissions;
    return permissions?.has(P.ManageGuild) === true || (config.djRoleId && interaction.member?.roles?.cache?.has(config.djRoleId)) === true;
}
function verificarControlMusica(interaction) {
    const config = obtenerConfigServidor(interaction.guildId);
    if (config.djRoleId && !esDj(interaction, config)) throw new ErrorAudio('Necesitas el rol DJ o Gestionar servidor para usar este control.', 403);
}
function saltarOVotar(interaction, session) {
    const config = obtenerConfigServidor(interaction.guildId);
    if (esDj(interaction, config) || session.current?.track?.requestedBy === interaction.user.id ||
        (!config.djRoleId && session.current?.kind === 'tts')) {
        session.skip();
        return '⏭️ Pista omitida.';
    }
    const result = session.votarSalto(interaction.user.id);
    return result.skipped ? '⏭️ Pista omitida por votación.' : `🗳️ Voto registrado: ${result.votes}/${result.required}. Se necesita mayoría de los oyentes.`;
}
module.exports = { esDj, verificarControlMusica, saltarOVotar };
