const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { EventEmitter } = require('node:events');
const discord = require('discord.js');
const tick = () => new Promise(resolve => setImmediate(resolve));

function fixture({ getChannel } = {}) {
    let config = { idioma: 'es', activo: true, _setupCompleto: true, canalLogId: 'logs', canalLogMode: 'custom',
        categorias: { musica: true, moderacion: true, general: true, sistema: true, seguridad: true } };
    const sent = [], edits = [];
    const collector = new EventEmitter();
    collector.stop = reason => { collector.ended = true; collector.emit('end', [], reason); };
    const channel = { id: 'logs', name: 'logs', type: discord.ChannelType.GuildText, position: 1,
        permissionsFor: () => ({ has: () => true }) };
    const sandbox = { module: { exports: {} }, console: { log() {}, warn() {} }, require(name) {
        if (name === 'discord.js') return discord;
        if (name === '../utils/guildSetup') return { enviarMensajeBienvenidaLog: async () => {} };
        if (name === '../utils/logger') return {
            obtenerConfigServidor: () => structuredClone(config),
            actualizarConfigServidor: (_, update) => { config = { ...config, ...update }; },
            invalidarPanelSetup: async () => {}, obtenerCanalLog: getChannel || (async () => channel),
        };
        throw Error(name);
    } };
    vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../commands/config.js'), 'utf8'), sandbox);
    const interaction = { memberPermissions: { has: () => true }, guild: { id: 'guild', name: 'Servidor', members: { me: {} },
        channels: { cache: new discord.Collection([['logs', channel]]) } }, user: { id: 'owner' },
        reply: async payload => { sent.push(payload); },
        fetchReply: async () => ({ createMessageComponentCollector: () => collector }),
        editReply: async payload => { edits.push(payload); },
    };
    function item(customId, values) {
        return { customId, values, memberPermissions: interaction.memberPermissions, user: interaction.user, replies: [],
            async deferUpdate() { this.deferred = true; },
            async editReply(payload) { this.replies.push(payload); },
            async reply(payload) { this.replied = true; this.replies.push(payload); },
            async followUp(payload) { this.replies.push(payload); },
        };
    }
    return { command: sandbox.module.exports, interaction, collector, item, sent, edits, get config() { return config; } };
}

test('/config conserva categorías pendientes al cambiar de idioma y no sobrescribe la confirmación al expirar', async () => {
    const f = fixture();
    await f.command.execute(f.interaction);
    const categories = f.item('cfg_categorias', ['musica']);
    f.collector.emit('collect', categories); await tick();
    const language = f.item('cfg_lang_en');
    f.collector.emit('collect', language); await tick();
    const payload = language.replies[0];
    assert.match(payload.embeds[0].toJSON().description, /Bot language/);
    const options = payload.components[0].components[0].toJSON().options;
    assert.equal(options.find(o => o.value === 'moderacion').default, false);
    assert.equal(options.find(o => o.value === 'musica').label, '🎵 Music');
    const save = f.item('cfg_guardar');
    f.collector.emit('collect', save); await tick();
    assert.equal(f.collector.ended, true);
    assert.equal(f.config.categorias.moderacion, false);
    assert.match(save.replies[0].content, /saved/);
    assert.equal(f.edits.length, 0);
});

test('/config reconoce el cambio antes de crear el canal y restaura la selección si no puede acceder', async () => {
    let complete;
    const f = fixture({ getChannel: () => new Promise(resolve => { complete = resolve; }) });
    await f.command.execute(f.interaction);
    const channel = f.item('cfg_canal', ['CREATE_OWN']);
    f.collector.emit('collect', channel); await tick();
    assert.equal(channel.deferred, true);
    complete(null); await tick();
    assert.equal(f.config.canalLogId, 'logs');
    assert.match(channel.replies[0].content, /No pude acceder/);
});

test('/config captura un fallo asíncrono y cierra el panel sin rechazos sin manejar', async () => {
    const f = fixture({ getChannel: async () => { throw Error('fallo de Discord'); } });
    await f.command.execute(f.interaction);
    const channel = f.item('cfg_canal', ['CREATE_OWN']);
    f.collector.emit('collect', channel); await tick();
    assert.equal(f.collector.ended, true);
    assert.match(channel.replies[0].content, /No pude guardar/);
    assert.equal(f.config.canalLogId, 'logs');
});
test('/config permite elegir y quitar el rol DJ y desactivar la recuperación automática', async () => {
    const f = fixture();
    const roleId = '111111111111111111';
    f.interaction.guild.roles = { cache: new discord.Collection([[roleId, { id: roleId }]]) };
    await f.command.execute(f.interaction);
    const choose = f.item('cfg_dj', [roleId]); f.collector.emit('collect', choose); await tick();
    assert.equal(f.config.djRoleId, roleId);
    const recovery = f.item('cfg_recuperacion'); f.collector.emit('collect', recovery); await tick();
    assert.equal(f.config.recuperarCola, false);
    const clear = f.item('cfg_dj', []); f.collector.emit('collect', clear); await tick();
    assert.equal(f.config.djRoleId, null);
});
