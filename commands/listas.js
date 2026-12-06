const { SlashCommandBuilder, EmbedBuilder, MessageFlags, escapeMarkdown } = require('discord.js');
const { obtenerCanalVoz, obtenerSesionActiva, responderError } = require('../utils/interfazMusica');
const { verificarControlMusica } = require('../utils/controlMusica');
const { ErrorAudio } = require('../audio/protocolo');

module.exports = {
    data: new SlashCommandBuilder().setName('listas').setDescription('Guarda tus listas favoritas y recupera una cola tras reiniciar')
        .addSubcommand(sub => sub.setName('guardar').setDescription('Guarda la pista actual y la cola en una lista personal')
            .addStringOption(option => option.setName('nombre').setDescription('Nombre de tu lista').setRequired(true).setMaxLength(60)))
        .addSubcommand(sub => sub.setName('ver').setDescription('Muestra tus listas guardadas en este servidor')
            .addIntegerOption(option => option.setName('pagina').setDescription('Página de resultados').setMinValue(1)))
        .addSubcommand(sub => sub.setName('cargar').setDescription('Añade una lista personal a la cola')
            .addStringOption(option => option.setName('nombre').setDescription('Nombre de tu lista').setRequired(true).setMaxLength(60).setAutocomplete(true)))
        .addSubcommand(sub => sub.setName('borrar').setDescription('Elimina una de tus listas personales')
            .addStringOption(option => option.setName('nombre').setDescription('Nombre de tu lista').setRequired(true).setMaxLength(60).setAutocomplete(true)))
        .addSubcommand(sub => sub.setName('recuperar').setDescription('Recupera la cola guardada en su canal de voz original')),
    async autocomplete(interaction) {
        const query = interaction.options.getFocused().toLowerCase();
        const lists = interaction.client.music.storage.listFavorites(interaction.guildId, interaction.user.id);
        await interaction.respond(lists.filter(list => list.name.toLowerCase().includes(query)).slice(0, 25)
            .map(list => ({ name: list.name, value: list.name })));
    },
    async execute(interaction) {
        if (!interaction.guildId) return interaction.reply({ content: 'Este comando solo funciona en servidores.', flags: MessageFlags.Ephemeral });
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        try {
            const service = interaction.client.music, storage = service.storage;
            const action = interaction.options.getSubcommand();
            const name = interaction.options.getString('nombre');
            const english = interaction.idioma === 'en';
            if (action === 'ver') {
                const lists = storage.listFavorites(interaction.guildId, interaction.user.id);
                const pages = Math.max(1, Math.ceil(lists.length / 10));
                const page = Math.min(pages, interaction.options.getInteger('pagina') || 1);
                const description = lists.slice((page - 1) * 10, page * 10).map(list =>
                    `**${escapeMarkdown(list.name, { maskedLink: true })}** · ${list.count} ${english ? 'tracks' : 'pistas'}`).join('\n') ||
                    (english ? 'You have no saved lists. Use `/listas guardar` while music is playing.' : 'No tienes listas guardadas. Usa `/listas guardar` mientras suena música.');
                return interaction.editReply({ embeds: [new EmbedBuilder().setTitle(english ? '⭐ Your saved lists' : '⭐ Tus listas guardadas')
                    .setDescription(description).setColor('#C62828').setFooter({ text: `${english ? 'Page' : 'Página'} ${page}/${pages}` })] });
            }
            if (action === 'borrar') {
                storage.deleteList(interaction.guildId, interaction.user.id, name);
                return interaction.editReply('✅ Lista eliminada.');
            }
            if (action === 'guardar') {
                const session = obtenerSesionActiva(interaction);
                const tracks = session.snapshot();
                if (!tracks.length) throw new ErrorAudio('No hay canciones para guardar.', 409);
                storage.saveList(interaction.guildId, interaction.user.id, name, tracks);
                return interaction.editReply('⭐ Lista guardada. Puedes cargarla con /listas cargar.');
            }
            const channel = obtenerCanalVoz(interaction);
            if (action === 'cargar') {
                const list = storage.getList(interaction.guildId, interaction.user.id, name);
                service.enqueue(channel, interaction.channel, list.tracks, interaction.user.id);
                return interaction.editReply('✅ Lista añadida a la cola.');
            }
            verificarControlMusica(interaction);
            if (service.get(interaction.guildId)?.snapshot().length) throw new ErrorAudio('Ya hay una cola activa. Detén la reproducción antes de recuperar otra.', 409);
            const saved = storage.getQueue(interaction.guildId);
            if (!saved) throw new ErrorAudio('No hay una cola guardada para recuperar.', 404);
            if (saved.voiceChannelId !== channel.id) throw new ErrorAudio('Únete al canal de voz original para recuperar esta cola.', 409);
            service.enqueue(channel, interaction.channel, saved.tracks);
            return interaction.editReply('✅ Cola recuperada. La pista interrumpida comienza desde el principio.');
        } catch (error) {
            return responderError(interaction, error instanceof ErrorAudio ? error : new ErrorAudio('No pude acceder a las listas guardadas. Revisa el almacenamiento e intenta de nuevo.'));
        }
    },
};
