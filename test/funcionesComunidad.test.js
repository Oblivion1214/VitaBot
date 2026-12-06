const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { EventEmitter } = require('node:events');
const { Collection, GuildScheduledEventStatus } = require('discord.js');
const pollCommand = require('../commands/encuesta');
const eventCommand = require('../commands/evento');
const helpCommand = require('../commands/ayuda');
const diagnosticCommand = require('../commands/diagnostico');

function interaction(values = {}, idioma = 'es') {
    const replies = [], created = [];
    const permissions = { has: () => true };
    const channel = { id: 'voice', isTextBased: () => true, permissionsFor: () => permissions,
        async send(payload) { created.push(payload); return { url: 'https://discord.com/channels/1/2/3' }; } };
    const value = { idioma, replies, created, channel, guildId: 'guild', memberPermissions: permissions,
        member: { voice: { channel } }, user: { id: 'user' }, client: {},
        guild: { id: 'guild', members: { fetchMe: async () => ({ permissions }) }, scheduledEvents: {} },
        options: { getSubcommand: () => values.action || 'crear', getString: name => values[name] ?? null,
            getInteger: name => values[name] ?? null, getBoolean: name => values[name] ?? null, getChannel: () => channel },
        async reply(payload) { this.replied = true; replies.push(payload); },
        async deferReply(payload) { this.deferred = true; replies.push(payload); },
        async editReply(payload) { replies.push(payload); },
    };
    return value;
}

test('la encuesta respeta los límites nativos, rechaza opciones vacías o repetidas y conserva la pregunta', () => {
    for (const answers of ['A', 'A||B', 'A|a', 'A|' + 'b'.repeat(56), Array(11).fill('A').join('|')]) {
        assert.equal(pollCommand.prepararEncuesta('Pregunta', answers), null);
    }
    assert.equal(pollCommand.prepararEncuesta('Pregunta', 'A|B', 769), null);
    const result = pollCommand.prepararEncuesta('¿Sí o no?', 'Sí | No', 768, true);
    assert.equal(result.question.text, '¿Sí o no?');
    assert.equal(result.answers[0].text, 'Sí'); assert.equal(result.duration, 768);
});
test('la encuesta comprueba los permisos y se publica una sola vez', async () => {
    const i = interaction({ pregunta: '¿Qué jugamos?', opciones: 'A | B' }, 'en');
    await pollCommand.execute(i);
    assert.equal(i.created.length, 1); assert.equal(i.created[0].poll.answers.length, 2);
    assert.match(i.replies.at(-1), /Poll created/);
    const denied = interaction({ pregunta: 'Pregunta', opciones: 'A | B' });
    denied.channel.permissionsFor = () => ({ has: () => false });
    await pollCommand.execute(denied); assert.equal(denied.created.length, 0);
    assert.match(denied.replies.at(-1), /necesitan/);
});
test('las fechas requieren una zona explícita y rechazan días inexistentes y offsets inválidos', () => {
    for (const text of ['2027-02-30T20:00-06:00', '2027-13-01T20:00Z', '2027-01-01T24:00Z',
        '2027-01-01T20:00', '2027-01-01T20:00+15:00', 'mañana']) assert.equal(eventCommand.interpretarFecha(text), null, text);
    assert.equal(eventCommand.interpretarFecha('2027-01-01T20:00-06:00').toISOString(), '2027-01-02T02:00:00.000Z');
});
test('crea el evento nativo con su nombre original y rechaza cambios de quien carece de permiso', async () => {
    const i = interaction({ nombre: 'Sí.', inicio: '2099-01-01T20:00-06:00', minutos: 90 }, 'en');
    let created;
    i.guild.scheduledEvents.create = async payload => { created = payload; return { url: 'https://discord.com/events/1/2' }; };
    await eventCommand.execute(i);
    assert.equal(created.name, 'Sí.'); assert.equal(created.scheduledEndTime - created.scheduledStartTime, 90 * 60_000);
    assert.match(i.replies.at(-1), /Event created/);
    const denied = interaction({ inicio: '2099-01-01T20:00-06:00' });
    denied.channel.permissionsFor = () => ({ has: () => false });
    await eventCommand.execute(denied); assert.match(denied.replies.at(-1), /Crear eventos/);
});
test('cancelar usa una consulta actual y solamente cambia eventos que aún no comienzan', async () => {
    const i = interaction({ action: 'cancelar', id: '111111111111111111' });
    i.client.user = { id: 'bot' };
    let status;
    i.guild.scheduledEvents.fetch = async options => {
        assert.equal(options.force, true);
        return { status: GuildScheduledEventStatus.Scheduled, setStatus: async value => { status = value; } };
    };
    await eventCommand.execute(i); assert.equal(status, GuildScheduledEventStatus.Canceled);
});
test('listar eventos oculta canales privados al solicitante y cancelar revalida su acceso', async () => {
    const i = interaction({ action: 'listar' }, 'en');
    const hidden = { permissionsFor: () => ({ has: () => false }) };
    i.guild.channels = { cache: new Collection([['hidden', hidden]]), fetch: async () => hidden };
    i.guild.scheduledEvents.fetch = async () => new Collection([['event', { id: '111111111111111111',
        name: 'Evento privado', channelId: 'hidden', status: GuildScheduledEventStatus.Scheduled, scheduledStartTimestamp: Date.now() + 60_000 }]]);
    await eventCommand.execute(i);
    assert.doesNotMatch(JSON.stringify(i.replies), /Evento privado/);
    const cancel = interaction({ action: 'cancelar', id: '111111111111111111' });
    let changed = false;
    cancel.guild.channels = i.guild.channels;
    cancel.guild.scheduledEvents.fetch = async () => ({ channelId: 'hidden', status: GuildScheduledEventStatus.Scheduled,
        setStatus: async () => { changed = true; } });
    await eventCommand.execute(cancel);
    assert.equal(changed, false);
    assert.match(cancel.replies.at(-1), /acceso al evento/);
});
test('la ayuda filtra por permisos y traduce las descripciones sin modificar los comandos', async () => {
    const i = interaction({ comando: 'config' }, 'en');
    i.client.commands = new Collection([['config', require('../commands/config')], ['ayuda', helpCommand]]);
    const collector = new EventEmitter();
    i.fetchReply = async () => ({ createMessageComponentCollector: () => collector });
    await helpCommand.execute(i);
    assert.equal(i.replies[0].embeds[0].toJSON().fields[0].name, '/config');
    assert.match(i.replies[0].embeds[0].toJSON().fields[0].value, /Manage Server/);
    i.memberPermissions = { has: () => false }; i.options.getFocused = () => 'config';
    let choices; i.respond = async values => { choices = values; };
    await helpCommand.autocomplete(i); assert.deepEqual(choices, []);
});
test('el diagnóstico reconoce primero la interacción y describe fallos sin divulgar errores privados', async () => {
    const i = interaction({}, 'en');
    i.client.music = { worker: { health: async () => { assert.equal(i.deferred, true); throw Error('secret token'); } },
        resolve: async () => { throw Error('private path'); }, storage: { check() { throw Error('secret file'); } } };
    await diagnosticCommand.execute(i);
    const payload = i.replies.at(-1).embeds[0].toJSON();
    assert.match(payload.title, /diagnostics/);
    assert.match(payload.fields.find(field => field.name === 'Audio service').value, /Did not respond/);
    assert.doesNotMatch(JSON.stringify(payload), /secret|private path/);
});
test('el control DJ restringe pausas y convierte el salto de otro oyente en voto', () => {
    const target = path.join(__dirname, '../utils/controlMusica.js');
    const config = { djRoleId: 'dj' };
    const sandbox = { module: { exports: {} }, require(name) {
        return name === './logger' ? { obtenerConfigServidor: () => config } : name === '../audio/protocolo' ? require('../audio/protocolo') : require(name);
    } };
    vm.runInNewContext(fs.readFileSync(target, 'utf8'), sandbox);
    const control = sandbox.module.exports;
    const i = interaction(); i.memberPermissions = { has: () => false }; i.member.roles = { cache: new Map() };
    assert.throws(() => control.verificarControlMusica(i), /rol DJ/);
    let votes = 0, skips = 0;
    const session = { current: { kind: 'music', track: { requestedBy: 'someone-else' } },
        votarSalto: () => { votes++; return { votes: 1, required: 2, skipped: false }; }, skip: () => skips++ };
    assert.match(control.saltarOVotar(i, session), /1\/2/); assert.equal(votes, 1); assert.equal(skips, 0);
    i.member.roles.cache.set('dj', {}); control.verificarControlMusica(i);
    control.saltarOVotar(i, session); assert.equal(skips, 1);
});
