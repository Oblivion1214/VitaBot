const { SlashCommandBuilder, PermissionFlagsBits: P, MessageFlags } = require('discord.js');

function prepararEncuesta(question, input, hours = 24, multiselect = false) {
    const answers = input.split('|').map(text => text.trim());
    if (!question.trim() || question.length > 300 || answers.length < 2 || answers.length > 10 ||
        answers.some(text => !text || text.length > 55) || new Set(answers.map(text => text.toLowerCase())).size !== answers.length ||
        !Number.isInteger(hours) || hours < 1 || hours > 768) return null;
    return { question: { text: question }, answers: answers.map(text => ({ text })), duration: hours, allowMultiselect: multiselect };
}
module.exports = {
    cooldown: 30,
    data: new SlashCommandBuilder().setName('encuesta').setDescription('Crea una encuesta nativa de Discord')
        .addStringOption(option => option.setName('pregunta').setDescription('Pregunta de la encuesta').setRequired(true).setMaxLength(300))
        .addStringOption(option => option.setName('opciones').setDescription('De 2 a 10 opciones separadas por |, máximo 55 caracteres por opción').setRequired(true).setMaxLength(559))
        .addIntegerOption(option => option.setName('horas').setDescription('Duración de la encuesta, de 1 a 768 horas').setMinValue(1).setMaxValue(768))
        .addBooleanOption(option => option.setName('multiple').setDescription('Permitir votar varias opciones')),
    async execute(interaction) {
        const english = interaction.idioma === 'en';
        if (!interaction.guild || !interaction.channel?.isTextBased()) return interaction.reply({ content: 'Este comando solo funciona en servidores.', flags: MessageFlags.Ephemeral });
        const poll = prepararEncuesta(interaction.options.getString('pregunta'), interaction.options.getString('opciones'),
            interaction.options.getInteger('horas') || 24, interaction.options.getBoolean('multiple') || false);
        if (!poll) return interaction.reply({ content: english
            ? 'Use 2–10 different answers separated by |, each 1–55 characters long, and a question up to 300 characters.'
            : 'Usa de 2 a 10 opciones distintas separadas por |, de 1 a 55 caracteres cada una, y una pregunta de hasta 300 caracteres.', flags: MessageFlags.Ephemeral });
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        const me = await interaction.guild.members.fetchMe();
        if (!interaction.channel.permissionsFor(interaction.member)?.has([P.ViewChannel, P.SendMessages, P.SendPolls]) ||
            !interaction.channel.permissionsFor(me)?.has([P.ViewChannel, P.SendMessages, P.SendPolls])) {
            return interaction.editReply(english ? 'Both you and Vita need View Channel, Send Messages and Create Polls in this channel.'
                : 'Tú y Vita necesitan Ver canal, Enviar mensajes y Crear encuestas en este canal.');
        }
        try {
            const message = await interaction.channel.send({ poll, allowedMentions: { parse: [] } });
            await interaction.editReply((english ? '✅ Poll created. ' : '✅ Encuesta creada. ') + message.url);
        } catch {
            await interaction.editReply(english ? 'I could not confirm poll creation. Check the channel before trying again.'
                : 'No pude confirmar la creación de la encuesta. Revisa el canal antes de reintentar.');
        }
    },
    prepararEncuesta,
};
