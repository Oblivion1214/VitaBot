const { SlashCommandBuilder, MessageFlags } = require('discord.js');
const { obtenerSesionActiva, responderError } = require('../utils/interfazMusica');
const { saltarOVotar } = require('../utils/controlMusica');
module.exports = {
    data: new SlashCommandBuilder().setName('skip').setDescription('Salta tu pista o vota para omitir la de otro oyente.'),
    async execute(interaction) {
        try {
            const session = obtenerSesionActiva(interaction);
            return await interaction.reply({ content: saltarOVotar(interaction, session), flags: MessageFlags.Ephemeral });
        } catch (error) { return responderError(interaction, error); }
    },
};
