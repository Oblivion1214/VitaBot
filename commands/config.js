// commands/config.js — Panel Maestro de Configuración v4.0
const {
    SlashCommandBuilder, PermissionFlagsBits, MessageFlags,
    EmbedBuilder, ActionRowBuilder, StringSelectMenuBuilder,
    ButtonBuilder, ButtonStyle, ChannelType, RoleSelectMenuBuilder
} = require('discord.js');
const { obtenerConfigServidor, actualizarConfigServidor, invalidarPanelSetup, obtenerCanalLog } = require('../utils/logger');
const { enviarMensajeBienvenidaLog } = require('../utils/guildSetup');

const i18nConfig = {
    es: {
        title:       '⚙️ Configuración de VitaBot',
        desc:        'Gestiona las categorías de auditoría, su canal y el idioma del bot.',
        save_btn:    '💾 Guardar Cambios',
        lang_btn:    'Switch to English 🇺🇸',
        canal_label: '📋 Canal de auditoría actual',
        canal_btn:   '📋 Cambiar Canal de Logs',
        success:     '✅ Configuración guardada correctamente.',
        footer:      'VitaBot · El panel expira en 2 minutos',
        state: 'Estado', language: 'Idioma del bot', on: '🟢 Activa', off: '🔴 Inactiva',
        own_description: 'Vita usará o creará #vitabot-logs', empty_description: 'Sin descripción', own_suffix: 'canal propio',
        categories: ['🎵 Música', '🛡️ Moderación', '⚙️ General', '🚨 Sistema', '📡 Seguridad de enlaces'],
        expired: '⏰ El panel expiró. Usa `/config` para volver a abrirlo.',
        failed: 'No pude guardar la configuración. Vuelve a intentarlo desde `/config`.',
        busy: 'Espera a que termine el cambio anterior.',
        unavailable: 'No pude acceder al canal de auditoría. Revisa mis permisos y elige otro canal.',
        chan_select:  'Elige el nuevo canal de logs...',
        own_channel: '📁 Usar canal propio (vitabot-logs)',
        chan_saved:  '✅ Canal de logs actualizado.',
        perm_error:  '🔒 **Error de Acceso:** El canal es privado y no tengo permisos. Añade mi rol en Ajustes del Canal > Permisos > Añadir miembros o roles > Rol **Vita-Bot** y Miembro **Vita-Bot** para continuar.'
    },
    en: {
        title:       '⚙️ VitaBot Configuration',
        desc:        'Manage audit categories, their channel and the bot language.',
        save_btn:    '💾 Save Changes',
        lang_btn:    'Cambiar a Español 🇲🇽',
        canal_label: '📋 Current Log Channel',
        canal_btn:   '📋 Change Log Channel',
        success:     '✅ Configuration saved successfully.',
        footer:      'VitaBot · This panel expires in 2 minutes',
        state: 'Status', language: 'Bot language', on: '🟢 Enabled', off: '🔴 Disabled',
        own_description: 'Vita will use or create #vitabot-logs', empty_description: 'No description', own_suffix: 'own channel',
        categories: ['🎵 Music', '🛡️ Moderation', '⚙️ General', '🚨 System', '📡 Link security'],
        expired: '⏰ This panel expired. Use `/config` to open it again.',
        failed: 'I could not save the configuration. Try again with `/config`.',
        busy: 'Wait for the previous change to finish.',
        unavailable: 'I could not access the audit channel. Check my permissions and choose another channel.',
        chan_select:  'Choose the new log channel...',
        own_channel: '📁 Use own channel (vitabot-logs)',
        chan_saved:  '✅ Log channel updated.',
        perm_error: '🔒 **Access error:** I need View Channel, Send Messages and Embed Links in the selected channel. Update my permissions to continue.'
    }
};

module.exports = {
    data: new SlashCommandBuilder()
        .setName('config')
        .setDescription('Panel central de configuración de VitaBot')
        .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild),

    async execute(interaction) {
        if (!interaction.guild) return interaction.reply({ content: 'Este comando solo funciona en servidores.', flags: MessageFlags.Ephemeral });
        if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) return interaction.reply({
            content: 'Necesitas Gestionar servidor para usar este comando.', flags: MessageFlags.Ephemeral,
        });
        let config = obtenerConfigServidor(interaction.guild.id, 'es', interaction.guild.name);
        let lang   = config.idioma === 'en' ? 'en' : 'es';

        // 🚀 EL "KILL SWITCH": Si usan /config, asumimos control activo y desactivamos la bomba.
        if (!config._setupCompleto) {
            actualizarConfigServidor(interaction.guild.id, { _setupCompleto: true }, interaction.guild.name);
            await invalidarPanelSetup(interaction.client, interaction.guild.id).catch(() => null);
            config._setupCompleto = true; // Sincronizamos la variable local
        }

        // ── Construir select de categorías ───────────────────────────────
        const crearMenuCategorias = (conf, l) => new StringSelectMenuBuilder()
            .setCustomId('cfg_categorias')
            .setPlaceholder(l === 'es' ? 'Módulos activos...' : 'Active modules...')
            .setMinValues(0)
            .setMaxValues(5)
            .addOptions(['musica', 'moderacion', 'general', 'sistema', 'seguridad'].map((value, index) => ({
                label: i18nConfig[l].categories[index], value, default: conf.categorias[value] === true,
            })));

        // ── Construir menú de selección de canal ─────────────────────────
        const crearMenuCanal = (l) => {
            const canales = interaction.guild.channels.cache
                .filter(c =>
                    c.type === ChannelType.GuildText &&
                    c.permissionsFor(interaction.guild.members.me)?.has([
                        PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.EmbedLinks,
                    ])
                )
                .sort((a, b) => a.position - b.position)
                .first(24);

            return new StringSelectMenuBuilder()
                .setCustomId('cfg_canal')
                .setPlaceholder(i18nConfig[l].chan_select)
                .addOptions([
                    {
                        label:       i18nConfig[l].own_channel,
                        description: i18nConfig[l].own_description,
                        value:       'CREATE_OWN',
                        emoji:       '📁'
                    },
                    ...canales.map(c => ({
                        label:       `#${c.name}`.substring(0, 100),
                        description: c.topic?.substring(0, 100) || i18nConfig[l].empty_description,
                        value:       c.id,
                        emoji:       '💬'
                    }))
                ]);
        };

        // ── Construir componentes completos del panel ─────────────────────
        const crearMenuDj = (conf, l) => {
            const menu = new RoleSelectMenuBuilder().setCustomId('cfg_dj').setMinValues(0).setMaxValues(1)
                .setPlaceholder(l === 'en' ? 'DJ role · clear to allow shared controls' : 'Rol DJ · vacía para permitir controles compartidos');
            if (conf.djRoleId && interaction.guild.roles?.cache?.has(conf.djRoleId)) menu.setDefaultRoles(conf.djRoleId);
            return menu;
        };
        const crearComponentes = (conf, l) => [
            new ActionRowBuilder().addComponents(crearMenuCategorias(conf, l)),
            new ActionRowBuilder().addComponents(crearMenuCanal(l)),
            new ActionRowBuilder().addComponents(crearMenuDj(conf, l)),
            new ActionRowBuilder().addComponents(
                new ButtonBuilder()
                    .setCustomId(`cfg_lang_${l === 'es' ? 'en' : 'es'}`)
                    .setLabel(i18nConfig[l].lang_btn)
                    .setStyle(ButtonStyle.Secondary),
                new ButtonBuilder()
                    .setCustomId('cfg_guardar')
                    .setLabel(i18nConfig[l].save_btn)
                    .setStyle(ButtonStyle.Primary),
                new ButtonBuilder().setCustomId('cfg_recuperacion').setStyle(ButtonStyle.Secondary)
                    .setLabel(l === 'en' ? `Auto recovery · ${conf.recuperarCola !== false ? 'On' : 'Off'}` : `Recuperación automática · ${conf.recuperarCola !== false ? 'Sí' : 'No'}`)
            )
        ];

        const construirEmbed = (conf, l) => {
            const t      = i18nConfig[l];
            const estado = conf.activo ? t.on : t.off;
            const canalLog = conf.canalLogId
                ? `<#${conf.canalLogId}>`
                : `\`vitabot-logs\` (${t.own_suffix})`;

            return new EmbedBuilder()
                .setTitle(t.title)
                .setDescription(`${t.desc}\n\n**${t.state}:** ${estado}\n**${t.language}:** \`${l.toUpperCase()}\``)
                .addFields({ name: t.canal_label, value: canalLog },
                    { name: l === 'en' ? '🎧 DJ controls' : '🎧 Controles DJ', value: conf.djRoleId ? `<@&${conf.djRoleId}>` :
                        (l === 'en' ? 'Shared controls. Skips use listener voting.' : 'Controles compartidos. Los saltos usan votación de oyentes.') },
                    { name: l === 'en' ? 'Queue recovery' : 'Recuperación de cola', value: conf.recuperarCola !== false
                        ? (l === 'en' ? 'Automatic when listeners are in the original channel.' : 'Automática cuando hay oyentes en el canal original.')
                        : (l === 'en' ? 'Manual with /listas recuperar.' : 'Manual con /listas recuperar.') },
                    ...['musica', 'moderacion', 'general', 'sistema', 'seguridad'].map((key, index) => ({
                        name: t.categories[index], value: conf.categorias[key] ? '✅' : '❌', inline: true,
                    })))
                .setColor('#FF9900')
                .setFooter({ text: t.footer });
        };

        // ── Respuesta inicial ──────────────────────────────────────────────
        await interaction.reply({
            embeds:     [construirEmbed(config, lang)],
            components: crearComponentes(config, lang),
            flags:      MessageFlags.Ephemeral
        });
        const response = await interaction.fetchReply();

        let categoriasTemp = { ...config.categorias };

        const collector = response.createMessageComponentCollector({
            filter: i => i.user.id === interaction.user.id,
            time:   120_000
        });

        let processing = false;
        collector.on('collect', i => {
            manejarCambio(i).catch(async () => {
                const payload = { content: i18nConfig[lang].failed, embeds: [], components: [] };
                if (i.deferred || i.replied) await i.editReply(payload).catch(() => null);
                else await i.reply({ ...payload, flags: MessageFlags.Ephemeral }).catch(() => null);
                collector.stop('error');
            });
        });
        async function manejarCambio(i) {
            if (collector.ended) return;
            if (!i.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) return i.reply({ content: 'Necesitas Gestionar servidor para usar este comando.', flags: MessageFlags.Ephemeral });
            if (processing) return i.reply({ content: i18nConfig[lang].busy, flags: MessageFlags.Ephemeral });
            processing = true;
            try {
                await i.deferUpdate();
                if (i.customId === 'cfg_dj') {
                    const roleId = i.values[0] || null;
                    if (roleId === interaction.guild.id || (roleId && !interaction.guild.roles.cache.has(roleId))) {
                        return i.followUp({ content: lang === 'en' ? 'Choose an existing role other than @everyone.' : 'Elige un rol existente distinto de @everyone.', flags: MessageFlags.Ephemeral });
                    }
                    actualizarConfigServidor(interaction.guild.id, { djRoleId: roleId }, interaction.guild.name);
                    config = obtenerConfigServidor(interaction.guild.id, lang, interaction.guild.name);
                    return await i.editReply({ embeds: [construirEmbed({ ...config, categorias: categoriasTemp }, lang)],
                        components: crearComponentes({ ...config, categorias: categoriasTemp }, lang) });
                }
                if (i.customId === 'cfg_recuperacion') {
                    actualizarConfigServidor(interaction.guild.id, { recuperarCola: config.recuperarCola === false }, interaction.guild.name);
                    config = obtenerConfigServidor(interaction.guild.id, lang, interaction.guild.name);
                    return await i.editReply({ embeds: [construirEmbed({ ...config, categorias: categoriasTemp }, lang)],
                        components: crearComponentes({ ...config, categorias: categoriasTemp }, lang) });
                }
                // Selección de módulos activos
                if (i.customId === 'cfg_categorias') {
                    categoriasTemp = {
                        musica:      i.values.includes('musica'),
                        moderacion:  i.values.includes('moderacion'),
                        general:     i.values.includes('general'),
                        sistema:     i.values.includes('sistema'),
                        seguridad:   i.values.includes('seguridad'),
                    };
                    console.log(`[Config] "${interaction.guild.name}": Categorías seleccionadas: ${i.values.join(', ')}`);
                    await i.editReply({ embeds: [construirEmbed({ ...config, categorias: categoriasTemp }, lang)],
                        components: crearComponentes({ ...config, categorias: categoriasTemp }, lang) });
                    return;
                }

                // Cambio de canal de logs
                if (i.customId === 'cfg_canal') {
                    const valor = i.values[0];
                    if (valor !== 'CREATE_OWN') {
                        const canalObj = interaction.guild.channels.cache.get(valor);
                        const permisos = canalObj?.permissionsFor(interaction.guild.members.me);

                        const tienePermisos = permisos?.has([
                            PermissionFlagsBits.ViewChannel,
                            PermissionFlagsBits.SendMessages,
                            PermissionFlagsBits.EmbedLinks
                        ]);

                        if (!tienePermisos) {
                            console.warn(`[Config] Intento de asignación sin permisos en "${interaction.guild.name}". Bloqueando panel.`);
                            const text = i18nConfig[lang].perm_error || i18nConfig['es'].perm_error;
                            return i.editReply({
                                content: text,
                                embeds: [], components: [],
                                flags: MessageFlags.Ephemeral
                            }).catch(() => null);
                        }
                    }

                    const previous = { canalLogId: config.canalLogId, canalLogMode: config.canalLogMode };
                    const updates = valor === 'CREATE_OWN'
                        ? { canalLogId: null, canalLogMode: 'auto' }
                        : { canalLogId: valor, canalLogMode: 'custom' };

                    actualizarConfigServidor(interaction.guild.id, updates, interaction.guild.name);
                    config = obtenerConfigServidor(interaction.guild.id, lang, interaction.guild.name);

                    // Notificar al nuevo canal de logs que ahora es el destino de auditoría
                    let canalNuevo;
                    try {
                        canalNuevo = valor === 'CREATE_OWN'
                            ? await obtenerCanalLog(interaction.guild)
                            : interaction.guild.channels.cache.get(valor);
                    } catch (error) {
                        actualizarConfigServidor(interaction.guild.id, previous, interaction.guild.name);
                        throw error;
                    }

                    if (!canalNuevo) {
                        actualizarConfigServidor(interaction.guild.id, previous, interaction.guild.name);
                        config = obtenerConfigServidor(interaction.guild.id, lang, interaction.guild.name);
                        return i.followUp({ content: i18nConfig[lang].unavailable, flags: MessageFlags.Ephemeral });
                    }

                    await enviarMensajeBienvenidaLog(canalNuevo, interaction.guild, interaction.user);

                    await i.editReply({ embeds: [construirEmbed({ ...config, categorias: categoriasTemp }, lang)],
                        components: crearComponentes({ ...config, categorias: categoriasTemp }, lang) });
                    await i.followUp({ content: i18nConfig[lang].chan_saved, flags: MessageFlags.Ephemeral });
                    return;
                }

                // Cambio de idioma
                if (i.customId.startsWith('cfg_lang_')) {
                    lang = i.customId.split('_')[2];
                    actualizarConfigServidor(interaction.guild.id, { idioma: lang }, interaction.guild.name);
                    config = obtenerConfigServidor(interaction.guild.id, lang, interaction.guild.name);
                    await i.editReply({ embeds: [construirEmbed({ ...config, categorias: categoriasTemp }, lang)],
                        components: crearComponentes({ ...config, categorias: categoriasTemp }, lang) });
                }

                // Guardar cambios
                if (i.customId === 'cfg_guardar') {
                    actualizarConfigServidor(interaction.guild.id, {
                        categorias: categoriasTemp,
                        _setupCompleto: true
                    }, interaction.guild.name);

                    // Invalidar panel de bienvenida por DM/canal si aún estaba activo.
                    // Pasamos interaction.client AQUÍ (dentro del collect) para asegurar
                    // que el cliente aún está disponible cuando se llama.
                    await invalidarPanelSetup(interaction.client, interaction.guild.id).catch(() => null);

                    // Cerrar el panel efímero completamente: sin embed, sin componentes,
                    // con mensaje de confirmación. Más limpio que dejar el panel ahí sin botones.
                    await i.editReply({
                        content: i18nConfig[lang].success,
                        embeds:  [],
                        components: []
                    });
                    collector.stop('saved');
                    // followUp ya no es necesario porque el update ya muestra el mensaje de éxito
                }
            } finally { processing = false; }
        }

        collector.on('end', (_, reason) => {
            // Si el panel expiró sin guardar (timeout de 2 min), editar con mensaje informativo
            // en lugar de dejarlo con el embed vacío y sin botones.
            if (reason === 'time' && !processing) {
                interaction.editReply({
                    content: i18nConfig[lang].expired,
                    embeds:     [],
                    components: []
                }).catch(() => null);
            }
        });
    },
};
