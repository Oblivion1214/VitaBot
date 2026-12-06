const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { EmbedBuilder, ButtonBuilder, ButtonStyle, ActionRowBuilder } = require('discord.js');
const { traducir, localizarMensaje, prepararInteraccion, localizarComando } = require('../utils/idiomas');

test('los mensajes y ediciones usan el idioma vigente del servidor', async () => {
    let idioma = 'es';
    const replies = [], edits = [];
    const message = { edit: async payload => edits.push(payload) };
    const interaction = { reply: async payload => replies.push(payload), fetchReply: async () => message };
    prepararInteraccion(interaction, () => idioma);
    await interaction.reply('✅ Canción añadida a la cola.');
    idioma = 'en';
    await interaction.reply('✅ Canción añadida a la cola.');
    const fetched = await interaction.fetchReply();
    await fetched.edit({ content: 'La selección expiró. Usa /play para buscar otra vez.' });
    assert.equal(replies[0], '✅ Canción añadida a la cola.');
    assert.equal(replies[1], '✅ Track added to the queue.');
    assert.equal(edits[0].content, 'The selection expired. Use /play to search again.');
    assert.equal(interaction.idioma, 'en');
});

test('conserva nombres, consultas, títulos y mensajes restaurados que coinciden con textos del bot', () => {
    const embed = new EmbedBuilder().setTitle('💬 Mensaje para Vita').setDescription('Sí.')
        .setAuthor({ name: 'En espera' });
    const result = localizarMensaje({ embeds: [embed], allowedMentions: { parse: [] } }, 'en');
    assert.equal(result.embeds[0].title, '💬 Message for Vita');
    assert.equal(result.embeds[0].description, 'Sí.');
    assert.equal(result.embeds[0].author.name, 'En espera');
    assert.equal(embed.toJSON().title, '💬 Mensaje para Vita');
    const restored = localizarMensaje({ content: '✅ Mensaje restaurado de En espera:\nSí.' }, 'en');
    assert.equal(restored.content, '✅ Restored message from En espera:\nSí.');
    const log = localizarMensaje({ embeds: [new EmbedBuilder().addFields({ name: 'Canción', value: 'En pausa' })] }, 'en');
    assert.equal(log.embeds[0].fields[0].value, 'En pausa');
});

test('traduce botones y errores dinámicos sin cambiar identificadores', () => {
    const result = localizarMensaje({ components: [new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId('musica_lyrics:12').setStyle(ButtonStyle.Secondary).setLabel('Ver letras'))],
        content: '✅ Añadidas 100 canciones a la cola.' }, 'en');
    assert.equal(result.components[0].components[0].label, 'View lyrics');
    assert.equal(result.components[0].components[0].custom_id, 'musica_lyrics:12');
    assert.equal(result.content, '✅ Added 100 tracks to the queue.');
    assert.equal(traducir('El servidor de audio respondió con un error (HTTP 503).', 'en'),
        'The audio server returned an error (HTTP 503).');
});

test('el informe en inglés conserva la cobertura y el texto de IA sin confundir fallos con resultados limpios', () => {
    const embed = new EmbedBuilder().addFields(
        { name: 'Lectura de Vita', value: 'Hay indicadores para revisar, sin confirmación suficiente para cuarentena. Cobertura incompleta: 2/4 proveedores consultados.\n\nAI assessment.' },
        { name: 'IPQS', value: '⚪ Proveedor no configurado' },
        { name: 'Indicadores', value: 'Archivo ejecutable. Riesgo: 10/100' });
    const fields = localizarMensaje({ embeds: [embed] }, 'en').embeds[0].fields;
    assert.match(fields[0].value, /Incomplete coverage: 2\/4 providers consulted/);
    assert.match(fields[0].value, /AI assessment\.$/);
    assert.equal(fields[1].value, '⚪ Provider not configured');
    assert.equal(fields[2].value, 'Executable file. Risk: 10/100');
});

test('todos los comandos y sus opciones tienen descripciones en inglés', () => {
    function verify(command) {
        const localized = localizarComando(command);
        assert.ok(localized.description_localizations['en-US']);
        assert.notEqual(localized.description_localizations['en-US'], command.description, command.name);
        for (const option of command.options || []) verify(option);
    }
    for (const file of fs.readdirSync(path.join(__dirname, '../commands')).filter(file => file.endsWith('.js'))) {
        verify(require('../commands/' + file).data.toJSON());
    }
});
