const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { EventEmitter } = require('node:events');
const discord = require('discord.js');
const tick = () => new Promise(resolve => setImmediate(resolve));

function loadCommand(file, dependencies = {}) {
    const target = path.join(__dirname, '../commands', file);
    const sandbox = { module: { exports: {} }, process, console, require(name) {
        return Object.hasOwn(dependencies, name) ? dependencies[name] : require(name);
    } };
    vm.runInNewContext(fs.readFileSync(target, 'utf8'), sandbox, { filename: target });
    return sandbox.module.exports;
}

function interaction(userId = 'player', opponent) {
    const collector = new EventEmitter();
    collector.stop = reason => { collector.ended = true; collector.emit('end', [], reason); };
    const replies = [];
    const value = { user: { id: userId, username: userId }, client: { user: { id: 'vita', bot: true } },
        options: { getUser: () => opponent }, collector, replies,
        async reply(payload) { this.replied = true; replies.push(payload); },
        async fetchReply() { return { createMessageComponentCollector: () => collector }; },
        async editReply(payload) { replies.push(payload); },
    };
    return value;
}

test('/stats espera la medición de CPU y entrega la versión real de Discord.js', async () => {
    let measure;
    const command = loadCommand('stats.js', { 'os-utils': { cpuUsage(callback) { measure = callback; } } });
    let deferred = false, response, finished = false;
    const pending = command.execute({
        client: { user: { displayAvatarURL: () => 'https://cdn.discordapp.com/embed/avatars/0.png' }, ws: { ping: 20 } },
        user: { tag: 'player' },
        deferReply: async () => { deferred = true; }, editReply: async payload => { response = payload; },
    }).then(() => { finished = true; });
    await tick();
    assert.equal(deferred, true);
    assert.equal(finished, false);
    measure(0.25); await pending;
    const embed = response.embeds[0].toJSON();
    assert.match(embed.fields.find(f => f.name === '📦 Versiones').value, new RegExp(discord.version.replaceAll('.', '\\.')));
    assert.match(embed.fields.find(f => f.name === '⚙️ CPU').value, /25.00/);
});

test('el gato libera la reserva si falla la respuesta y usa el mensaje obtenido con fetchReply', async () => {
    const command = loadCommand('tictactoe.js');
    const failed = interaction(); failed.reply = async () => { throw Error('Discord no disponible'); };
    await assert.rejects(command.execute(failed));
    const retry = interaction(); await command.execute(retry);
    assert.ok(retry.replies[0].components);
    retry.collector.stop('time');
});

test('el gato reserva a ambos jugadores y rechaza un segundo clic sobre una casilla ocupada', async () => {
    const command = loadCommand('tictactoe.js');
    const game = interaction('player', { id: 'opponent', username: 'opponent' });
    await command.execute(game);
    const concurrent = interaction('opponent'); await command.execute(concurrent);
    assert.match(concurrent.replies[0].content, /Ya estás en un duelo/);
    const first = { customId: 'ttt_0', user: game.user, async deferUpdate() {}, async editReply() {} };
    game.collector.emit('collect', first); await tick();
    let rejected;
    game.collector.emit('collect', { ...first, user: { id: 'opponent' }, reply: async payload => { rejected = payload; } });
    await tick();
    assert.match(rejected.content, /ocupada/);
    game.collector.stop('time');
});

test('PPT reconoce la jugada y cierra el resultado antes de esperar una auditoría lenta', async () => {
    let finishAudit, resolveUpdate;
    const command = loadCommand('ppt.js', { '../utils/logger': { log: () => new Promise(resolve => { finishAudit = resolve; }) } });
    const game = interaction(); await command.execute(game);
    const item = { customId: 'piedra', user: game.user, async deferUpdate() { this.deferred = true; },
        editReply: () => new Promise(resolve => { resolveUpdate = resolve; }) };
    game.collector.emit('collect', item); await tick();
    assert.equal(item.deferred, true);
    let second;
    game.collector.emit('collect', { ...item, customId: 'papel', reply: async payload => { second = payload; } });
    await tick(); assert.match(second.content, /ya terminó/);
    resolveUpdate(); await tick();
    assert.equal(game.collector.ended, true);
    assert.ok(finishAudit);
    finishAudit(); await tick();
});
