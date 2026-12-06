const { EventEmitter } = require('node:events');
const defaultVoice = require('@discordjs/voice');
const { PermissionFlagsBits: P } = require('discord.js');
const { ClienteAudio } = require('./clienteAudio');
const { ErrorAudio, MAX_DURACION_PISTA, MAX_DURACION_COLA } = require('../audio/protocolo');

class ServicioMusica extends EventEmitter {
    constructor(client, { voice = defaultVoice, worker, storage = null, idleMs = 120_000,
        maxSessions = Math.max(1, Math.min(10, Math.floor(Number(process.env.MUSIC_MAX_SESSIONS) || 3))) } = {}) {
        super();
        this.client = client;
        this.voice = voice;
        this.worker = worker || new ClienteAudio();
        this.sessions = new Map();
        this.idleMs = idleMs;
        this.maxSessions = maxSessions;
        this.storage = storage;
    }
    get(guildId) { return this.sessions.get(guildId); }
    resolve(query) { return this.worker.resolve(query); }
    reserve(channel, textChannel) {
        let session = this.get(channel.guild.id);
        if (session && session.channel.id !== channel.id) throw new ErrorAudio('Ya estoy en otro canal de voz. Únete a ese canal.', 409);
        if (!session) {
            if (this.sessions.size >= this.maxSessions) throw new ErrorAudio('Se alcanzó el límite de sesiones de voz. Intenta más tarde.', 429);
            session = new SesionServidor(this, channel, textChannel);
            this.sessions.set(channel.guild.id, session);
        }
        return session;
    }
    enqueue(channel, textChannel, tracks, requestedBy) {
        if (!Array.isArray(tracks) || !tracks.length || tracks.length > 201) throw new ErrorAudio('La lista no contiene una cola válida.', 400);
        if (tracks.some(track => track.durationSeconds > MAX_DURACION_PISTA)) {
            throw new ErrorAudio('Cada audio o video puede durar hasta 2 horas.', 400);
        }
        const existing = this.get(channel.guild.id);
        const pending = [...(existing?.tracks || []), ...tracks].slice(existing?.current ? 0 : 1);
        if (pending.length > 200) throw new ErrorAudio('La cola admite hasta 200 canciones pendientes.', 400);
        // Una pista sin duración conocida puede ocupar hasta el límite del codificador.
        const pendingSeconds = pending.reduce((total, { durationSeconds }) => total +
            (Number.isFinite(durationSeconds) && durationSeconds > 0 ? durationSeconds : MAX_DURACION_PISTA), 0);
        if (pendingSeconds > MAX_DURACION_COLA) {
            throw new ErrorAudio('La cola admite hasta 6 horas de audio pendiente.', 400);
        }
        const session = this.reserve(channel, textChannel);
        try { session.enqueue(tracks, requestedBy); }
        catch (error) { if (!existing) session.stop({ preserve: true }); throw error; }
        return session;
    }
    async speak(channel, textChannel, text, idioma = 'es') {
        const session = this.reserve(channel, textChannel);
        if (session.current || session.tracks.length) throw new ErrorAudio('Espera a que termine el audio antes de usar /decir.', 409);
        return session.speak(text, idioma);
    }
    handleVoiceState(oldState, newState) {
        const session = this.get(newState.guild.id);
        if (!session) return;
        if (newState.id === this.client.user.id && newState.channelId !== session.channel.id) return session.stop();
        if (oldState.channelId === session.channel.id && !session.channel.members.some(member => !member.user.bot)) return session.stop();
        try { session.revisarVotos(); }
        catch { console.warn('[Música] No se pudo guardar el resultado de la votación.'); }
    }
    async restoreQueues({ permitted = () => true, getConfig = () => ({}) } = {}) {
        if (!this.storage) return;
        const queues = this.storage.listQueues();
        if (!queues.length) return;
        try { if ((await this.worker.health()).status !== 'ok') return; }
        catch { console.warn('[Música] El servicio de audio no permite recuperar las colas ahora.'); return; }
        for (const guildId of queues) {
            if (!permitted(guildId) || this.get(guildId) || getConfig(guildId).recuperarCola === false || this.sessions.size >= this.maxSessions) continue;
            const guild = this.client.guilds.cache.get(guildId);
            if (!guild) continue;
            try {
                const saved = this.storage.getQueue(guildId);
                const [channel, textChannel, me] = await Promise.all([
                    guild.channels.fetch(saved.voiceChannelId), guild.channels.fetch(saved.textChannelId), guild.members.fetchMe(),
                ]);
                if (this.get(guildId) || !channel?.isVoiceBased() || !channel.members.some(member => !member.user.bot) || !textChannel?.isTextBased()) continue;
                if (!channel.permissionsFor(me)?.has([P.ViewChannel, P.Connect, P.Speak]) ||
                    !textChannel.permissionsFor(me)?.has([P.ViewChannel, P.SendMessages, P.EmbedLinks])) continue;
                this.enqueue(channel, textChannel, saved.tracks);
            } catch { console.warn('[Música] Una cola guardada requiere recuperación manual con /listas recuperar.'); }
        }
    }
    close() { for (const session of [...this.sessions.values()]) session.stop({ preserve: true }); }
}

class SesionServidor {
    constructor(service, channel, textChannel) {
        this.service = service;
        this.channel = channel;
        this.textChannel = textChannel;
        this.tracks = [];
        this.current = null;
        this.closed = false;
        this.generation = 0;
        this.bitrate = Math.max(32, Math.min(128, Math.floor((channel.bitrate || 64000) / 1000)));
        const voice = service.voice;
        this.player = voice.createAudioPlayer({ behaviors: { noSubscriber: voice.NoSubscriberBehavior.Pause } });
        this.player.on('stateChange', (oldState, newState) => {
            if (newState.status === voice.AudioPlayerStatus.Idle && oldState.resource) {
                this.finish(oldState.resource.metadata?.owner);
            }
        });
        this.player.on('error', error => {
            const owner = error.resource?.metadata?.owner;
            if (owner && owner === this.current) this.finish(owner, new ErrorAudio('La transmisión de audio se interrumpió.'));
        });
    }
    enqueue(tracks, requestedBy) {
        if (this.closed) throw new ErrorAudio('La sesión ya terminó. Vuelve a usar /play.', 409);
        if (this.current?.kind === 'tts') throw new ErrorAudio('Espera a que termine de hablar.', 409);
        const added = tracks.map(track => ({ ...track, requestedBy: requestedBy ?? track.requestedBy }));
        this.saveQueue([...this.snapshot(), ...added]);
        this.recoverable = false;
        this.tracks.push(...added);
        clearTimeout(this.idleTimer);
        this.next();
    }
    next() {
        if (this.closed || this.current) return;
        const track = this.tracks.shift();
        if (!track) return this.scheduleIdle();
        this.start({ kind: 'music', track });
    }
    speak(text, idioma) {
        clearTimeout(this.idleTimer);
        return new Promise((resolve, reject) => this.start({ kind: 'tts', text, idioma, resolve, reject }));
    }
    start(owner) {
        owner.controller = new AbortController();
        owner.generation = ++this.generation;
        this.current = owner;
        // Every asynchronous result belongs to this owner; skipped work cannot replace a newer resource.
        this.load(owner).catch(error => this.finish(owner, error instanceof ErrorAudio ? error : new ErrorAudio('No pude iniciar el audio.')));
    }
    async connect() {
        if (this.ready) return this.ready;
        const voice = this.service.voice;
        this.connection = voice.joinVoiceChannel({ channelId: this.channel.id, guildId: this.channel.guild.id,
            adapterCreator: this.channel.guild.voiceAdapterCreator, selfDeaf: true });
        this.connection.subscribe(this.player);
        this.connection.on('error', () => this.stop({ preserve: true }));
        this.connection.on('stateChange', (_, state) => {
            if (this.closed) return;
            if (state.status === voice.VoiceConnectionStatus.Destroyed) this.stop({ preserve: true });
            if (state.status === voice.VoiceConnectionStatus.Disconnected) {
                voice.entersState(this.connection, voice.VoiceConnectionStatus.Ready, 5000).catch(() => this.stop({ preserve: true }));
            }
        });
        this.ready = voice.entersState(this.connection, voice.VoiceConnectionStatus.Ready, 15_000);
        return this.ready;
    }
    async load(owner) {
        try { await this.connect(); }
        catch {
            this.finish(owner, new ErrorAudio('No pude conectar al canal de voz. Revisa mis permisos.'));
            this.stop({ preserve: true });
            return;
        }
        if (owner !== this.current || this.closed) return;
        const source = owner.kind === 'tts'
            ? await this.service.worker.speak(owner.text, this.bitrate, owner.controller.signal, owner.idioma)
            : await this.service.worker.open(owner.track, this.bitrate, owner.controller.signal);
        if (owner !== this.current || this.closed) { source.close(); return; }
        owner.source = source;
        const voice = this.service.voice;
        owner.resource = voice.createAudioResource(source.stream, { inputType: voice.StreamType.OggOpus,
            inlineVolume: false, metadata: { owner } });
        this.player.play(owner.resource);
        owner.started = true;
        if (owner.kind === 'music') this.service.emit('trackStart', this, owner);
        else this.service.emit('speechStart', this);
    }
    finish(owner, error) {
        if (!owner || this.current !== owner) return;
        try { if (owner.kind === 'music' && !error) this.saveQueue(this.tracks); }
        catch {
            this.stop({ preserve: true });
            this.service.emit('trackError', this, new ErrorAudio('No pude guardar la cola. Usa /listas recuperar cuando el almacenamiento esté disponible.'));
            return;
        }
        clearTimeout(this.pauseTimer);
        this.current = null;
        owner.controller.abort();
        owner.source?.close();
        if (owner.kind === 'tts') {
            if (error) {
                this.service.emit('speechError', this);
                owner.reject(error);
            } else owner.resolve();
        } else if (error) {
            // A worker outage must not open hundreds of failed streams from an existing playlist.
            this.tracks = [];
            this.recoverable = true;
            this.service.emit('trackError', this, error);
        }
        this.next();
    }
    skip() {
        clearTimeout(this.pauseTimer);
        const owner = this.current;
        if (!owner) throw new ErrorAudio('No hay audio activo.', 409);
        if (owner.kind === 'music') this.saveQueue(this.tracks);
        this.current = null;
        owner.controller.abort(); owner.source?.close();
        this.player.stop(true);
        owner.reject?.(new ErrorAudio('El mensaje de voz fue interrumpido.', 409));
        this.next();
    }
    pause() {
        if (!this.current?.started) throw new ErrorAudio('El audio todavía no está listo.', 409);
        const paused = this.player.state.status === this.service.voice.AudioPlayerStatus.Paused;
        if (!paused && this.player.state.status !== this.service.voice.AudioPlayerStatus.Playing) {
            throw new ErrorAudio('El audio todavía se está preparando. Intenta de nuevo en un momento.', 409);
        }
        if (paused) { this.player.unpause(); clearTimeout(this.pauseTimer); }
        else {
            this.player.pause();
            this.pauseTimer = setTimeout(() => this.stop(), 15 * 60_000);
            this.pauseTimer.unref?.();
        }
        return !paused;
    }
    shuffle() {
        const tracks = [...this.tracks];
        for (let i = tracks.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            [tracks[i], tracks[j]] = [tracks[j], tracks[i]];
        }
        this.saveQueue([...(this.current?.kind === 'music' ? [this.current.track] : []), ...tracks]);
        this.tracks = tracks;
    }
    snapshot() { return [...(this.current?.kind === 'music' ? [this.current.track] : []), ...this.tracks]; }
    saveQueue(tracks) {
        if (!this.service.storage) return;
        try {
            this.service.storage.saveQueue(this.channel.guild.id, { voiceChannelId: this.channel.id,
                textChannelId: this.textChannel.id, tracks });
        } catch { throw new ErrorAudio('No pude guardar la cola. Usa /listas recuperar cuando el almacenamiento esté disponible.'); }
    }
    votarSalto(userId) {
        if (!this.current || this.current.kind !== 'music') throw new ErrorAudio('No hay una canción activa.', 409);
        const listeners = [...this.channel.members.values()].filter(member => !member.user.bot);
        if (!listeners.some(member => member.id === userId || member.user.id === userId)) throw new ErrorAudio('Únete al mismo canal de voz que Vita para controlar el audio.', 403);
        const votes = this.current.skipVotes ||= new Set();
        votes.add(userId);
        return this.revisarVotos();
    }
    revisarVotos() {
        if (!this.current?.skipVotes) return;
        const listeners = new Set([...this.channel.members.values()].filter(member => !member.user.bot).map(member => member.id || member.user.id));
        const votes = this.current.skipVotes;
        for (const id of votes) if (!listeners.has(id)) votes.delete(id);
        const required = Math.floor(listeners.size / 2) + 1;
        const result = { votes: votes.size, required, skipped: votes.size >= required };
        if (result.skipped) this.skip();
        return result;
    }
    scheduleIdle() {
        clearTimeout(this.idleTimer);
        this.idleTimer = setTimeout(() => this.stop({ preserve: this.recoverable === true }), this.service.idleMs);
        this.idleTimer.unref?.();
    }
    stop({ preserve = false } = {}) {
        if (this.closed) return;
        if (!preserve) {
            try { this.saveQueue([]); }
            catch { this.service.emit('trackError', this, new ErrorAudio('No pude guardar la cola. Usa /listas recuperar cuando el almacenamiento esté disponible.')); }
        }
        this.closed = true;
        clearTimeout(this.idleTimer); clearTimeout(this.pauseTimer);
        const owner = this.current;
        this.current = null; this.tracks = [];
        owner?.controller.abort(); owner?.source?.close(); owner?.reject?.(new ErrorAudio('El mensaje de voz fue interrumpido.', 409));
        this.player.stop(true);
        if (this.connection && this.connection.state.status !== this.service.voice.VoiceConnectionStatus.Destroyed) this.connection.destroy();
        this.service.sessions.delete(this.channel.guild.id);
        this.service.emit('sessionStop', this);
    }
}
module.exports = { ServicioMusica };
