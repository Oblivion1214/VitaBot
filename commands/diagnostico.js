const { SlashCommandBuilder, EmbedBuilder, MessageFlags, PermissionFlagsBits: P, ChannelType } = require('discord.js');
const { gemini } = require('../utils/servicioGemini');

module.exports = {
    cooldown: 30,
    data: new SlashCommandBuilder().setName('diagnostico').setDescription('Comprueba permisos, almacenamiento y servicios de VitaBot')
        .setDefaultMemberPermissions(P.ManageGuild)
        .addChannelOption(option => option.setName('canal').setDescription('Canal de voz que quieres comprobar').addChannelTypes(ChannelType.GuildVoice))
        .addBooleanOption(option => option.setName('youtube').setDescription('Comprobar también una búsqueda real en YouTube')),
    async execute(interaction) {
        const english = interaction.idioma === 'en';
        const t = (es, en) => english ? en : es;
        if (!interaction.guild || !interaction.memberPermissions?.has(P.ManageGuild)) {
            return interaction.reply({ content: t('Necesitas Gestionar servidor para usar este comando.', 'You need Manage Server to use this command.'), flags: MessageFlags.Ephemeral });
        }
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        const service = interaction.client.music;
        const embed = new EmbedBuilder().setTitle(t('🧰 Diagnóstico de VitaBot', '🧰 VitaBot diagnostics')).setColor('#C62828');
        const me = await interaction.guild.members.fetchMe();
        const check = (name, permissions, required) => embed.addFields({ name,
            value: permissions?.has(required) ? t('✅ Permisos disponibles', '✅ Permissions available') : t('⚠️ Faltan permisos', '⚠️ Permissions missing'), inline: true });
        check(t('Canal de texto', 'Text channel'), interaction.channel?.permissionsFor(me), [P.ViewChannel, P.SendMessages, P.EmbedLinks]);
        check(t('Encuestas', 'Polls'), interaction.channel?.permissionsFor(me), [P.SendPolls]);
        const voice = interaction.options.getChannel('canal') || interaction.member?.voice?.channel;
        if (voice) {
            check(t('Canal de voz', 'Voice channel'), voice.permissionsFor(me), [P.ViewChannel, P.Connect, P.Speak]);
            check(t('Crear eventos', 'Create events'), voice.permissionsFor(me), [P.ViewChannel, P.Connect, P.CreateEvents]);
        }
        else embed.addFields({ name: t('Canal de voz', 'Voice channel'), value: t('Elige un canal o únete a voz para comprobarlo.', 'Select a voice channel or join one to check it.') });
        const checkYoutube = interaction.options.getBoolean('youtube') !== false;
        const checks = await Promise.allSettled([service.worker.health(),
            checkYoutube ? service.resolve('https://www.youtube.com/watch?v=jNQXAC9IVRw') : Promise.resolve(null)]);
        const health = checks[0];
        embed.addFields({ name: t('Servicio de audio', 'Audio service'), value: health.status === 'fulfilled' && health.value.status === 'ok'
            ? t(`✅ Disponible · ${health.value.activeStreams} transmisiones · ${health.value.resolving} búsquedas`, `✅ Available · ${health.value.activeStreams} streams · ${health.value.resolving} searches`)
            : t('❌ No respondió correctamente', '❌ Did not respond successfully') });
        if (checkYoutube) embed.addFields({ name: 'YouTube', value: checks[1].status === 'fulfilled' && checks[1].value.tracks.length
            ? t('✅ Búsqueda comprobada', '✅ Search verified') : t('⚠️ Búsqueda fallida o servicio ocupado', '⚠️ Search failed or service busy') });
        let readable = false;
        try { readable = service.storage.check(); } catch { /* El informe no publica rutas ni errores del disco. */ }
        embed.addFields({ name: t('Listas y recuperación', 'Lists and recovery'), value: readable ? t('✅ Estado disponible', '✅ State available') : t('❌ No pude leer el estado', '❌ State could not be read') },
            { name: 'Gemini', value: gemini.configured() ? t('✅ Configurado · cuota sin comprobar', '✅ Configured · quota not checked') : t('⚪ Sin configurar', '⚪ Not configured'), inline: true },
            { name: t('Imágenes', 'Images'), value: process.env.HF_TOKEN ? t('✅ Clave configurada · proveedor sin comprobar', '✅ Key configured · provider not checked') : t('⚪ Sin configurar', '⚪ Not configured'), inline: true });
        const providers = ['GOOGLE_SAFE_BROWSING_KEY', 'VIRUSTOTAL_KEY', 'URLHAUS_KEY', 'IPQS_KEY'].filter(key => process.env[key]).length;
        embed.addFields({ name: t('Reputación de enlaces', 'Link reputation'), value: t(`${providers}/4 proveedores configurados. Usa /analizar para consultar resultados.`, `${providers}/4 providers configured. Use /analizar to query results.`) });
        await interaction.editReply({ embeds: [embed], allowedMentions: { parse: [] } });
    },
};
