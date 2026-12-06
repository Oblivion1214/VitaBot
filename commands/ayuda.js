const { SlashCommandBuilder, EmbedBuilder, ActionRowBuilder, StringSelectMenuBuilder,
    ButtonBuilder, ButtonStyle, MessageFlags, PermissionsBitField } = require('discord.js');
const { traducir } = require('../utils/idiomas');
const { obtenerGuiasAyuda } = require('../utils/guiasAyuda');

const groups = {
    musica: ['play', 'queue', 'skip', 'pause', 'stop', 'disconn', 'letra', 'audiostats', 'decir', 'listas'],
    moderacion: ['clear', 'roles', 'config'], seguridad: ['analizar'],
    juegos: ['bola8', 'gacha', 'ppt', 'tictactoe', 'chatconvita', 'imagine'],
    comunidad: ['encuesta', 'evento'], sistema: ['ayuda', 'ping', 'stats', 'diagnostico'],
};
const labels = { todos: ['Todos', 'All'], musica: ['Música', 'Music'], moderacion: ['Administración', 'Administration'],
    seguridad: ['Seguridad', 'Security'], juegos: ['Juegos y charla', 'Games and chat'], comunidad: ['Comunidad', 'Community'], sistema: ['Sistema', 'System'] };
const examples = { play: '/play cancion: artista o enlace', listas: '/listas guardar nombre: Favoritas',
    encuesta: '/encuesta pregunta: ¿Qué jugamos? opciones: A | B',
    config: '/config', analizar: '/analizar url: https://example.com', diagnostico: '/diagnostico youtube: true' };

function available(interaction) {
    return [...interaction.client.commands.values()].filter(command => {
        const required = command.data.toJSON().default_member_permissions;
        return !required || interaction.memberPermissions?.has(new PermissionsBitField(BigInt(required)));
    });
}

module.exports = {
    data: new SlashCommandBuilder().setName('ayuda').setDescription('Explora los comandos, ejemplos y permisos de VitaBot')
        .addStringOption(option => option.setName('comando').setDescription('Busca por nombre o descripción').setMaxLength(100).setAutocomplete(true)),
    async autocomplete(interaction) {
        const query = interaction.options.getFocused().toLowerCase();
        await interaction.respond(available(interaction).filter(command =>
            (command.data.name + ' ' + traducir(command.data.description, interaction.idioma)).toLowerCase().includes(query)).slice(0, 25)
            .map(command => ({ name: '/' + command.data.name, value: command.data.name })));
    },
    async execute(interaction) {
        let category = 'todos', page = 0;
        const query = (interaction.options.getString('comando') || '').replace(/^\//, '').toLowerCase();
        const guides = obtenerGuiasAyuda(interaction.idioma);
        const allowedGuides = () => available(interaction).filter(command => Object.hasOwn(guides, command.data.name));
        let guide = allowedGuides().some(command => command.data.name === query) ? query : null;
        const build = () => {
            const english = interaction.idioma === 'en';
            if (guide && !allowedGuides().some(command => command.data.name === guide)) guide = null;
            const commands = available(interaction).filter(command => (category === 'todos' || groups[category].includes(command.data.name)) &&
                (command.data.name + ' ' + traducir(command.data.description, interaction.idioma)).toLowerCase().includes(query));
            const pages = Math.max(1, Math.ceil(commands.length / 6));
            page = Math.min(Math.max(page, 0), pages - 1);
            const embed = new EmbedBuilder().setTitle(english ? '📖 VitaBot help' : '📖 Ayuda de VitaBot').setColor('#C62828')
                .setDescription(english ? 'Choose a category or open “Guides and examples” for step-by-step instructions. Only commands available to you are shown.' : 'Elige una categoría o abre «Guías y ejemplos» para ver los pasos. Se muestran los comandos que puedes usar.')
                .setFooter({ text: `${english ? 'Page' : 'Página'} ${page + 1}/${pages}` });
            for (const command of guide ? [] : commands.slice(page * 6, page * 6 + 6)) {
                const data = command.data.toJSON();
                const subcommands = (data.options || []).filter(option => option.type === 1).map(option => '`' + option.name + '`').join(', ');
                const permissionNames = { ManageGuild: ['Gestionar servidor', 'Manage Server'], ManageMessages: ['Gestionar mensajes', 'Manage Messages'],
                    ManageRoles: ['Gestionar roles', 'Manage Roles'], ManageEvents: ['Gestionar eventos', 'Manage Events'] };
                const required = data.default_member_permissions
                    ? new PermissionsBitField(BigInt(data.default_member_permissions)).toArray().map(name => permissionNames[name]?.[english ? 1 : 0] || name).join(', ') : '';
                const permission = required ? (english ? 'Permissions · ' : 'Permisos · ') + required : (english ? 'Available to members.' : 'Disponible para miembros.');
                let value = traducir(data.description, interaction.idioma) + '\n' + permission;
                if (subcommands) value += '\n' + (english ? 'Actions' : 'Acciones') + ' · ' + subcommands;
                if (data.name === 'evento') value += '\n' + (english ? 'Creating requires Create Events. Cancelling requires Manage Events.' : 'Crear requiere Crear eventos. Cancelar requiere Gestionar eventos.');
                if (examples[data.name]) value += '\n`' + traducir(examples[data.name], interaction.idioma) + '`';
                embed.addFields({ name: '/' + data.name, value: value.slice(0, 1024) });
            }
            if (guide) {
                embed.setTitle('📖 /' + guide + ' · ' + guides[guide].label)
                    .setDescription(english ? 'Examples use English option labels. Discord may display different labels based on your app language. Replace sample names, channels and IDs with your own.' : 'Los ejemplos usan etiquetas en español. Discord puede mostrarlas en otro idioma según tu aplicación. Sustituye nombres, canales e IDs por los tuyos.')
                    .setFooter({ text: english ? 'Use the menu for another guide or go back to commands.' : 'Usa el menú para consultar otra guía o vuelve a los comandos.' })
                    .addFields(guides[guide].fields.map(([name, value]) => ({ name, value })));
            }
            else if (!commands.length) embed.addFields({ name: english ? 'No results' : 'Sin resultados', value: english ? 'Try another command name.' : 'Prueba otro nombre de comando.' });
            const menu = new StringSelectMenuBuilder().setCustomId('ayuda_categoria').setPlaceholder(english ? 'Category' : 'Categoría')
                .addOptions(Object.entries(labels).map(([value, names]) => ({ label: names[english ? 1 : 0], value, default: category === value })));
            const components = [new ActionRowBuilder().addComponents(menu)];
            const guideCommands = allowedGuides();
            if (guideCommands.length) components.push(new ActionRowBuilder().addComponents(new StringSelectMenuBuilder()
                .setCustomId('ayuda_guia').setPlaceholder(english ? 'Guides and examples' : 'Guías y ejemplos')
                .addOptions(guideCommands.map(command => ({ label: guides[command.data.name].label, value: command.data.name, default: guide === command.data.name })))));
            components.push(new ActionRowBuilder().addComponents(
                new ButtonBuilder().setCustomId('ayuda_anterior').setLabel(english ? 'Previous' : 'Anterior').setStyle(ButtonStyle.Secondary).setDisabled(!!guide || page === 0),
                new ButtonBuilder().setCustomId('ayuda_siguiente').setLabel(english ? 'Next' : 'Siguiente').setStyle(ButtonStyle.Secondary).setDisabled(!!guide || page === pages - 1),
                new ButtonBuilder().setCustomId('ayuda_volver').setLabel(english ? 'Back to commands' : 'Volver a comandos').setStyle(ButtonStyle.Secondary).setDisabled(!guide)));
            return { embeds: [embed], components, allowedMentions: { parse: [] } };
        };
        await interaction.reply({ ...build(), flags: MessageFlags.Ephemeral });
        const message = await interaction.fetchReply();
        const collector = message.createMessageComponentCollector({ filter: item => item.user.id === interaction.user.id && item.customId.startsWith('ayuda_'), time: 120_000 });
        collector.on('collect', item => {
            if (item.customId === 'ayuda_categoria') {
                if (!Object.hasOwn(labels, item.values[0])) return item.deferUpdate().catch(() => collector.stop('error'));
                category = item.values[0]; page = 0; guide = null;
            }
            else if (item.customId === 'ayuda_guia') {
                if (!allowedGuides().some(command => command.data.name === item.values[0])) return item.deferUpdate().catch(() => collector.stop('error'));
                guide = item.values[0];
            }
            else if (item.customId === 'ayuda_volver') guide = null;
            else if (item.customId === 'ayuda_anterior') page--;
            else if (item.customId === 'ayuda_siguiente') page++;
            else return item.deferUpdate().catch(() => collector.stop('error'));
            item.update(build()).catch(() => collector.stop('error'));
        });
        collector.on('end', () => interaction.editReply({ components: [] }).catch(() => null));
    },
};
