const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { PassThrough } = require('node:stream');
const { ServicioMusica } = require('../utils/servicioMusica');
const { obtenerCanalVoz, crearMensajeCola } = require('../utils/interfazMusica');
const play = require('../commands/play');
const { ErrorAudio } = require('../audio/protocolo');
const { Collection } = require('discord.js');
const tick = () => new Promise(resolve => setImmediate(resolve));
const track = name => ({ title: name, url: 'https://www.youtube.com/watch?v=jNQXAC9IVRw', author: 'YouTube', durationSeconds: 19 });
function fixture(options = {}) {
    const opened = [], sources = [], connections = [];
    const source = () => {
        const value = { stream: new PassThrough(), closed: false, close() { this.closed = true; this.stream.destroy(); } };
        sources.push(value); return value;
    };
    const worker = { open: async (...args) => { opened.push(args); return source(); }, speak: async (...args) => { opened.push(args); return source(); }, ...options.worker };
    const voice = {
        AudioPlayerStatus: { Idle: 'idle', Playing: 'playing', Paused: 'paused' },
        VoiceConnectionStatus: { Ready: 'ready', Disconnected: 'disconnected', Destroyed: 'destroyed' },
        StreamType: { OggOpus: 'ogg/opus' }, NoSubscriberBehavior: { Pause: 'pause' },
        createAudioPlayer() {
            const player = new EventEmitter();
            player.state = { status: 'idle' };
            player.change = state => { const old = player.state; player.state = state; player.emit('stateChange', old, state); };
            player.play = resource => player.change({ status: 'playing', resource });
            player.stop = () => player.change({ status: 'idle' });
            player.pause = () => player.change({ ...player.state, status: 'paused' });
            player.unpause = () => player.change({ ...player.state, status: 'playing' });
            return player;
        },
        joinVoiceChannel() {
            const connection = new EventEmitter(); connection.state = { status: 'ready' };
            connection.subscribe = () => {};
            connection.destroy = () => { connection.state.status = 'destroyed'; connection.emit('stateChange', {}, connection.state); };
            connections.push(connection); return connection;
        },
        entersState: async connection => connection,
        createAudioResource(stream, settings) { assert.equal(settings.inputType, 'ogg/opus'); assert.equal(settings.inlineVolume, false); return { ...settings, stream, playbackDuration: 0 }; },
        ...options.voice,
    };
    const service = new ServicioMusica({ user: { id: 'vita' } }, { idleMs: 25, ...options, worker, voice });
    const channel = (guildId = 'guild', id = 'voice') => ({ id, guild: { id: guildId, voiceAdapterCreator: {} }, bitrate: 64000, members: new Map([['user', { user: { bot: false } }]]) });
    return { service, channel, sources, opened, connections, source };
}
test('respeta el límite de sesiones configurado para un servidor de pocos recursos', t => {
    const anterior = process.env.MUSIC_MAX_SESSIONS;
    process.env.MUSIC_MAX_SESSIONS = '1';
    t.after(() => {
        if (anterior === undefined) delete process.env.MUSIC_MAX_SESSIONS;
        else process.env.MUSIC_MAX_SESSIONS = anterior;
    });
    const f = fixture(); t.after(() => f.service.close());
    f.service.reserve(f.channel('primero'), {});
    assert.throws(() => f.service.reserve(f.channel('segundo'), {}), /límite de sesiones/);
    assert.equal(f.service.sessions.size, 1);
});

test('colas independientes por servidor y avance al terminar Opus', async t => {
    const f = fixture(); t.after(() => f.service.close());
    const a = f.service.enqueue(f.channel(), {}, [track('a'), track('b')], 'user');
    const b = f.service.enqueue(f.channel('other'), {}, [track('c')], 'user');
    await tick(); assert.equal(a.current.track.title, 'a'); assert.equal(b.current.track.title, 'c');
    a.player.stop(); await tick(); assert.equal(a.current.track.title, 'b'); assert.equal(b.current.track.title, 'c');
    assert.equal(f.sources[0].closed, true); assert.equal(a.bitrate, 64);
});
test('permite 2 horas por pista y 6 horas pendientes y conserva la cola ante un exceso', async t => {
    const f = fixture(); t.after(() => f.service.close());
    const twoHours = { ...track('dos horas'), durationSeconds: 7200 };
    assert.throws(() => f.service.enqueue(f.channel(), {}, [{ ...twoHours, durationSeconds: 7201 }], 'u'), /hasta 2 horas/);
    assert.throws(() => f.service.enqueue(f.channel(), {}, Array(5).fill(twoHours), 'u'), /hasta 6 horas/);
    assert.equal(f.service.get('guild'), undefined);
    const session = f.service.enqueue(f.channel(), {}, Array(4).fill(twoHours), 'u');
    assert.equal(session.current.track.durationSeconds, 7200);
    assert.throws(() => f.service.enqueue(f.channel(), {}, [track('extra')], 'u'), /hasta 6 horas/);
    assert.equal(session.tracks.length, 3);
    await tick();
    session.skip();
    f.service.enqueue(f.channel(), {}, [{ ...track('sin duración'), durationSeconds: 0 }], 'u');
    assert.throws(() => f.service.enqueue(f.channel(), {}, [track('extra')], 'u'), /hasta 6 horas/);
    assert.equal(session.tracks.length, 3);
});
test('/play muestra la consulta original junto al error del servicio', async () => {
    const query = 'https://youtu.be/IT8PYdoZMvE?si=oziJFc13uwFR84qJ';
    const responses = [];
    const f = fixture({ worker: { resolve: async received => {
        assert.equal(received, query);
        throw new ErrorAudio('La búsqueda tardó demasiado.', 504);
    } } });
    const interaction = {
        member: { voice: { channel: f.channel() } }, guildId: 'guild', client: { music: f.service },
        user: { displayName: 'Saul', displayAvatarURL: () => 'https://cdn.discordapp.com/embed/avatars/0.png' },
        options: { getString: () => query },
        async deferReply() { this.deferred = true; },
        async editReply(payload) { responses.push(payload); },
    };
    await play.execute(interaction);
    const [response] = responses;
    assert.equal(response.content, 'La búsqueda tardó demasiado.');
    assert.equal(response.embeds[0].toJSON().description, query);
    assert.equal(response.embeds[0].toJSON().author.name, 'Saul');
    assert.deepEqual(response.allowedMentions.parse, []);
});
test('saltar durante la carga descarta el stream tardío y su evento Idle', async t => {
    let complete;
    const f = fixture(); f.service.worker.open = () => new Promise(resolve => { complete = resolve; });
    t.after(() => f.service.close());
    const session = f.service.enqueue(f.channel(), {}, [track('a'), track('b')], 'u');
    await tick(); const first = session.current; const firstComplete = complete;
    session.skip(); await tick(); const second = session.current;
    const late = f.source(); firstComplete(late); await tick();
    assert.equal(late.closed, true); assert.equal(first.controller.signal.aborted, true);
    session.player.emit('stateChange', { resource: { metadata: { owner: first } } }, { status: 'idle' });
    assert.equal(session.current, second); complete(f.source()); await tick(); assert.equal(session.current.started, true);
});
test('detener durante la conexión impide abrir el extractor y destruye la conexión', async () => {
    let ready;
    const f = fixture({ voice: { entersState: () => new Promise(resolve => { ready = resolve; }) } });
    const session = f.service.enqueue(f.channel(), {}, [track('a')], 'u');
    session.stop(); ready(); await tick();
    assert.equal(f.opened.length, 0); assert.equal(f.connections[0].state.status, 'destroyed'); assert.equal(f.service.sessions.size, 0);
});
test('errores de red vacían la lista y no disparan una cascada de descargas', async t => {
    const f = fixture({ worker: { open: async () => { throw Error('offline'); } } }); t.after(() => f.service.close());
    let errors = 0; f.service.on('trackError', () => errors++);
    const session = f.service.enqueue(f.channel(), {}, [track('a'), track('b')], 'u');
    await tick(); assert.equal(errors, 1); assert.equal(session.current, null); assert.equal(session.tracks.length, 0);
});
test('error e Idle del mismo recurso solo avanzan una vez', async t => {
    const f = fixture(); t.after(() => f.service.close());
    const session = f.service.enqueue(f.channel(), {}, [track('a'), track('b')], 'u'); await tick();
    const resource = session.current.resource;
    session.player.emit('error', { resource });
    session.player.emit('stateChange', { resource }, { status: 'idle' }); await tick();
    assert.equal(session.current, null); assert.equal(session.tracks.length, 0); assert.equal(f.opened.length, 1);
});
test('TTS reserva la conexión antes de esperar e impide música o segundo TTS', async t => {
    const f = fixture(); t.after(() => f.service.close());
    const inicios = [];
    f.service.on('speechStart', (...datos) => inicios.push(datos));
    const speaking = f.service.speak(f.channel(), {}, 'Hola');
    assert.throws(() => f.service.enqueue(f.channel(), {}, [track('a')], 'u'), /hablar/);
    await assert.rejects(f.service.speak(f.channel(), {}, 'Dos'), /termine/);
    await tick(); const session = f.service.get('guild'); session.player.stop(); await speaking;
    assert.equal(inicios.length, 1);
    assert.equal(inicios[0].length, 1); // El evento no transporta el texto de /decir.
    assert.equal(inicios[0][0], session);
    f.service.enqueue(f.channel(), {}, [track('a')], 'u'); await tick(); assert.equal(session.current.kind, 'music');
});
test('TTS fallido libera el bloqueo para música', async t => {
    const f = fixture({ worker: { speak: async () => { throw Error('offline'); } } }); t.after(() => f.service.close());
    let errores = 0, inicios = 0;
    f.service.on('speechStart', () => inicios++);
    f.service.on('speechError', (...datos) => { errores++; assert.equal(datos.length, 1); });
    await assert.rejects(f.service.speak(f.channel(), {}, 'Hola'), /iniciar/);
    assert.equal(errores, 1);
    assert.equal(inicios, 0);
    f.service.enqueue(f.channel(), {}, [track('a')], 'u'); await tick(); assert.equal(f.service.get('guild').current.kind, 'music');
});
test('conflictos de canal y límite de sesiones no reemplazan la cola existente', t => {
    const f = fixture({ maxSessions: 1 }); t.after(() => f.service.close());
    f.service.enqueue(f.channel(), {}, [track('a')], 'u');
    assert.throws(() => f.service.enqueue(f.channel('guild', 'other'), {}, [track('b')], 'u'), /otro canal/);
    assert.throws(() => f.service.enqueue(f.channel('other'), {}, [track('c')], 'u'), /límite/);
    assert.equal(f.service.get('guild').current.track.title, 'a');
});
test('pausa y reanudación conservan stream y canciones pendientes', async t => {
    const f = fixture(); t.after(() => f.service.close());
    const session = f.service.enqueue(f.channel(), {}, [track('a'), track('b')], 'u'); await tick();
    assert.equal(session.pause(), true); assert.equal(session.pause(), false);
    assert.equal(f.opened.length, 1); assert.equal(session.tracks.length, 1); assert.equal(f.sources[0].closed, false);
});
test('pausar durante buffering no anuncia una pausa que el reproductor no puede aplicar', async t => {
    const f = fixture(); t.after(() => f.service.close());
    const session = f.service.enqueue(f.channel(), {}, [track('a')], 'u'); await tick();
    session.player.state.status = 'buffering';
    assert.throws(() => session.pause(), /preparando/);
    assert.equal(session.pauseTimer, undefined);
});
test('salir del canal como bot elimina únicamente esa sesión', async () => {
    const f = fixture(); const channel = f.channel();
    f.service.enqueue(channel, {}, [track('a')], 'u');
    f.service.handleVoiceState({ channelId: channel.id }, { id: 'vita', guild: channel.guild, channelId: null });
    assert.equal(f.service.get('guild'), undefined); await tick();
});
test('cola vacía desconecta tras el plazo de inactividad', async () => {
    const f = fixture(); const session = f.service.enqueue(f.channel(), {}, [track('a')], 'u'); await tick();
    session.player.stop(); await new Promise(resolve => setTimeout(resolve, 50));
    assert.equal(f.service.sessions.size, 0); assert.equal(f.connections[0].state.status, 'destroyed');
});
test('controles rechazan miembros de otro canal y colas grandes caben en Discord', async t => {
    const f = fixture(); t.after(() => f.service.close());
    const session = f.service.enqueue(f.channel(), {}, Array.from({ length: 100 }, () => track('['.repeat(200))), 'u');
    const interaction = { member: { voice: { channel: f.channel('guild', 'other') } }, client: { music: f.service }, guildId: 'guild' };
    assert.throws(() => obtenerCanalVoz(interaction), /mismo canal/);
    const payload = crearMensajeCola(session, 1); const embed = payload.embeds[0].toJSON();
    assert.ok(embed.description.length <= 4096); await tick();
});
test('guarda al añadir y saltar, conserva al cerrar y borra al detener explícitamente', async t => {
    let saved;
    const storage = { saveQueue: (_, queue) => { saved = structuredClone(queue); } };
    const f = fixture({ storage }); t.after(() => f.service.close());
    const session = f.service.enqueue(f.channel(), { id: 'text' }, [track('a'), track('b')], 'user');
    await tick(); assert.deepEqual(saved.tracks.map(t => t.title), ['a', 'b']);
    session.skip(); await tick(); assert.deepEqual(saved.tracks.map(t => t.title), ['b']);
    f.service.close(); assert.deepEqual(saved.tracks.map(t => t.title), ['b']);
    const second = f.service.enqueue(f.channel(), { id: 'text' }, saved.tracks);
    await tick(); assert.equal(second.current.track.requestedBy, 'user');
    second.stop(); assert.equal(saved.tracks.length, 0);
});
test('un fallo al persistir no consume una sesión ni altera la pista al saltar', async t => {
    let fail = true;
    const f = fixture({ storage: { saveQueue() { if (fail) throw Error('disk'); } } }); t.after(() => f.service.close());
    assert.throws(() => f.service.enqueue(f.channel(), { id: 'text' }, [track('a')], 'u'), /guardar/);
    assert.equal(f.service.sessions.size, 0);
    fail = false;
    const session = f.service.enqueue(f.channel(), { id: 'text' }, [track('a'), track('b')], 'u'); await tick();
    fail = true; assert.throws(() => session.skip(), /guardar/);
    assert.equal(session.current.track.title, 'a'); assert.equal(f.sources[0].closed, false);
});
test('un fallo de audio conserva la cola durable después de desconectarse por inactividad', async () => {
    let saved;
    const f = fixture({ storage: { saveQueue: (_, value) => { saved = structuredClone(value); } },
        worker: { open: async () => { throw Error('offline'); } } });
    f.service.enqueue(f.channel(), { id: 'text' }, [track('a'), track('b')], 'u');
    await new Promise(resolve => setTimeout(resolve, 60));
    assert.equal(f.service.sessions.size, 0);
    assert.deepEqual(saved.tracks.map(t => t.title), ['a', 'b']);
});
test('un error de conexión conserva la cola durable para recuperarla después', async () => {
    let saved;
    const f = fixture({ storage: { saveQueue: (_, value) => { saved = structuredClone(value); } } });
    f.service.enqueue(f.channel(), { id: 'text' }, [track('a'), track('b')], 'u');
    await tick();
    f.connections[0].emit('error', Error('voice disconnected'));
    assert.equal(f.service.sessions.size, 0);
    assert.deepEqual(saved.tracks.map(t => t.title), ['a', 'b']);
    assert.equal(f.sources[0].closed, true);
});
test('la votación cuenta una vez a cada oyente y se reinicia para la siguiente pista', async t => {
    const f = fixture(); t.after(() => f.service.close());
    const channel = f.channel();
    channel.members = new Map(['a', 'b', 'c', 'd'].map(id => [id, { id, user: { id, bot: false } }]));
    const session = f.service.enqueue(channel, {}, [track('a'), track('b')], 'a'); await tick();
    assert.equal(session.votarSalto('a').votes, 1);
    assert.equal(session.votarSalto('a').votes, 1);
    assert.throws(() => session.votarSalto('outsider'), /mismo canal/);
    assert.equal(session.votarSalto('b').required, 3);
    assert.equal(session.votarSalto('c').skipped, true);
    assert.equal(session.current.track.title, 'b');
    assert.equal(session.votarSalto('a').votes, 1);
});
test('recupera únicamente las colas autorizadas con oyentes y respeta el modo manual', async t => {
    const saved = { voiceChannelId: 'voice', textChannelId: 'text', tracks: [track('guardada')] };
    const storage = { listQueues: () => ['guild'], getQueue: () => saved, saveQueue() {} };
    const f = fixture({ storage, worker: { health: async () => ({ status: 'ok' }) } }); t.after(() => f.service.close());
    const channel = f.channel(); channel.isVoiceBased = () => true; channel.permissionsFor = () => ({ has: () => true });
    channel.members = new Collection(channel.members);
    const text = { id: 'text', isTextBased: () => true, permissionsFor: () => ({ has: () => true }) };
    f.service.client.guilds = { cache: new Map([['guild', { channels: { fetch: async id => id === 'voice' ? channel : text }, members: { fetchMe: async () => ({}) } }]]) };
    await f.service.restoreQueues({ permitted: () => false }); assert.equal(f.service.sessions.size, 0);
    await f.service.restoreQueues({ getConfig: () => ({ recuperarCola: false }) }); assert.equal(f.service.sessions.size, 0);
    channel.members.clear(); await f.service.restoreQueues(); assert.equal(f.service.sessions.size, 0);
    channel.members.set('u', { user: { bot: false } }); await f.service.restoreQueues(); await tick();
    assert.equal(f.service.get('guild').current.track.title, 'guardada');
});
