const { SlashCommandBuilder, EmbedBuilder, MessageFlags, ChannelType, PermissionFlagsBits: P,
    GuildScheduledEventPrivacyLevel, GuildScheduledEventEntityType, GuildScheduledEventStatus, escapeMarkdown } = require('discord.js');

function interpretarFecha(text) {
    const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?(Z|[+-]\d{2}:\d{2})$/.exec(text || '');
    if (!match) return null;
    const [, year, month, day, hour, minute, second = '0', zone] = match;
    const days = new Date(Date.UTC(Number(year), Number(month), 0)).getUTCDate();
    const offsetHour = zone === 'Z' ? 0 : Number(zone.slice(1, 3));
    const offsetMinute = zone === 'Z' ? 0 : Number(zone.slice(4));
    if (Number(month) < 1 || Number(month) > 12 || Number(day) < 1 || Number(day) > days ||
        Number(hour) > 23 || Number(minute) > 59 || Number(second) > 59 || offsetHour > 14 || offsetMinute > 59 || (offsetHour === 14 && offsetMinute !== 0)) return null;
    const value = new Date(text);
    return Number.isFinite(value.getTime()) ? value : null;
}
module.exports = {
    data: new SlashCommandBuilder().setName('evento').setDescription('Programa, consulta o cancela eventos del servidor')
        .addSubcommand(sub => sub.setName('crear').setDescription('Programa un evento en un canal de voz')
            .addStringOption(option => option.setName('nombre').setDescription('Nombre del evento').setRequired(true).setMinLength(1).setMaxLength(100))
            .addStringOption(option => option.setName('inicio').setDescription('Fecha con zona horaria, por ejemplo 2026-12-06T20:00-06:00').setRequired(true).setMaxLength(35))
            .addChannelOption(option => option.setName('canal').setDescription('Canal de voz del evento').setRequired(true).addChannelTypes(ChannelType.GuildVoice))
            .addIntegerOption(option => option.setName('minutos').setDescription('Duración prevista en minutos').setMinValue(1))
            .addStringOption(option => option.setName('descripcion').setDescription('Descripción del evento').setMinLength(1).setMaxLength(1000)))
        .addSubcommand(sub => sub.setName('listar').setDescription('Muestra los eventos próximos del servidor')
            .addIntegerOption(option => option.setName('pagina').setDescription('Página de resultados').setMinValue(1)))
        .addSubcommand(sub => sub.setName('cancelar').setDescription('Cancela un evento que todavía no comienza')
            .addStringOption(option => option.setName('id').setDescription('ID del evento').setRequired(true).setMaxLength(20))),
    async execute(interaction) {
        const english = interaction.idioma === 'en';
        const t = (es, en) => english ? en : es;
        if (!interaction.guild) return interaction.reply({ content: 'Este comando solo funciona en servidores.', flags: MessageFlags.Ephemeral });
        const action = interaction.options.getSubcommand();
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        try {
            const manager = interaction.guild.scheduledEvents;
            if (action === 'listar') {
                const events = [...(await manager.fetch()).values()].filter(event => event.status === GuildScheduledEventStatus.Scheduled)
                    .filter(event => !event.channelId || interaction.guild.channels.cache.get(event.channelId)?.permissionsFor(interaction.member)?.has(P.ViewChannel))
                    .sort((a, b) => a.scheduledStartTimestamp - b.scheduledStartTimestamp);
                const pages = Math.max(1, Math.ceil(events.length / 10));
                const page = Math.min(pages, interaction.options.getInteger('pagina') || 1);
                const description = events.slice((page - 1) * 10, page * 10).map(event =>
                    `[${escapeMarkdown(event.name, { maskedLink: true })}](${event.url}) · <t:${Math.floor(event.scheduledStartTimestamp / 1000)}:F>\nID · \`${event.id}\``).join('\n\n') || t('No hay eventos programados.', 'There are no scheduled events.');
                return interaction.editReply({ embeds: [new EmbedBuilder().setTitle(t('📅 Próximos eventos', '📅 Upcoming events')).setColor('#C62828')
                    .setDescription(description).setFooter({ text: `${t('Página', 'Page')} ${page}/${pages}` })], allowedMentions: { parse: [] } });
            }
            const me = await interaction.guild.members.fetchMe();
            if (action === 'cancelar') {
                const id = interaction.options.getString('id');
                if (!/^[0-9]{17,20}$/.test(id)) return interaction.editReply(t('El ID del evento no es válido.', 'The event ID is invalid.'));
                const event = await manager.fetch({ guildScheduledEvent: id, force: true });
                const eventChannel = event.channelId ? await interaction.guild.channels.fetch(event.channelId) : null;
                const permissions = eventChannel?.permissionsFor(me) || me.permissions;
                const memberPermissions = eventChannel?.permissionsFor(interaction.member) || interaction.memberPermissions;
                if (!memberPermissions?.has(P.ManageEvents) || (eventChannel && !memberPermissions.has([P.ViewChannel, P.Connect]))) {
                    return interaction.editReply(t('Necesitas acceso al evento y Gestionar eventos para cancelarlo.', 'You need access to the event and Manage Events to cancel it.'));
                }
                const ownEvent = event.creatorId === interaction.client.user?.id;
                if (!(permissions.has(P.ManageEvents) || (ownEvent && permissions.has(P.CreateEvents)))) {
                    return interaction.editReply(t('Vita necesita Gestionar eventos para cancelar eventos ajenos, o Crear eventos para cancelar los suyos.',
                        'Vita needs Manage Events to cancel other creators\' events, or Create Events to cancel its own.'));
                }
                if (event.status !== GuildScheduledEventStatus.Scheduled) return interaction.editReply(t('Solo se pueden cancelar eventos que todavía no comienzan.', 'Only events that have not started can be cancelled.'));
                await event.setStatus(GuildScheduledEventStatus.Canceled);
                return interaction.editReply(t('✅ Evento cancelado.', '✅ Event cancelled.'));
            }
            const start = interpretarFecha(interaction.options.getString('inicio'));
            if (!start || start.getTime() <= Date.now()) return interaction.editReply(t('Usa una fecha futura con zona horaria, por ejemplo 2026-12-06T20:00-06:00.', 'Use a future date with a time zone, for example 2026-12-06T20:00-06:00.'));
            const channel = interaction.options.getChannel('canal');
            if (!channel.permissionsFor(interaction.member)?.has([P.ViewChannel, P.Connect, P.CreateEvents]) ||
                !channel.permissionsFor(me)?.has([P.ViewChannel, P.Connect, P.CreateEvents])) {
                return interaction.editReply(t('Tú y Vita necesitan Ver canal, Conectar y Crear eventos en el canal de voz.',
                    'Both you and Vita need View Channel, Connect and Create Events in the voice channel.'));
            }
            const minutes = interaction.options.getInteger('minutos') || 60;
            const end = new Date(start.getTime() + minutes * 60_000);
            if (!Number.isFinite(end.getTime())) return interaction.editReply(t('La duración del evento no es válida.', 'The event duration is invalid.'));
            const event = await manager.create({ name: interaction.options.getString('nombre'), scheduledStartTime: start,
                scheduledEndTime: end, channel: channel.id, description: interaction.options.getString('descripcion') || undefined,
                privacyLevel: GuildScheduledEventPrivacyLevel.GuildOnly, entityType: GuildScheduledEventEntityType.Voice });
            await interaction.editReply(t('✅ Evento creado. Usa el botón «Me interesa» de Discord para seguirlo. ', '✅ Event created. Use Discord\'s Interested button to follow it. ') + event.url);
        } catch {
            await interaction.editReply(t('No pude confirmar el cambio. Revisa los eventos del servidor y los permisos antes de reintentar.',
                'I could not confirm the change. Check server events and permissions before trying again.'));
        }
    },
    interpretarFecha,
};
