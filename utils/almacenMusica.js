const fs = require('node:fs');
const path = require('node:path');
const { crearAlmacenConfiguracionJson } = require('./almacenConfiguracionJson');
const { normalizarCancion, ErrorAudio, MAX_DURACION_PISTA, MAX_DURACION_COLA } = require('../audio/protocolo');

function limpiarPistas(tracks) {
    if (!Array.isArray(tracks) || !tracks.length || tracks.length > 201) throw new ErrorAudio('La lista no contiene una cola válida.', 400);
    const result = tracks.map(track => {
        const normalized = normalizarCancion(track);
        if (!Number.isFinite(normalized.durationSeconds) || normalized.durationSeconds > MAX_DURACION_PISTA) {
            throw new ErrorAudio('Cada audio o video puede durar hasta 2 horas.', 400);
        }
        return { ...normalized, ...(track.requestedBy ? { requestedBy: String(track.requestedBy).slice(0, 30) } : {}) };
    });
    const pendingSeconds = result.slice(1).reduce((total, track) => total + (track.durationSeconds || MAX_DURACION_PISTA), 0);
    if (pendingSeconds > MAX_DURACION_COLA) throw new ErrorAudio('La cola admite hasta 6 horas de audio pendiente.', 400);
    return result;
}

function crearAlmacenMusica(file, { io = fs, now = Date.now } = {}) {
    const json = crearAlmacenConfiguracionJson(file, io);
    function read() {
        const value = json.read();
        if (value.version !== undefined && value.version !== 1) throw Error('Versión de música desconocida.');
        const state = { version: 1, queues: {}, favorites: {}, ...value };
        for (const key of ['queues', 'favorites']) {
            if (!state[key] || typeof state[key] !== 'object' || Array.isArray(state[key])) throw Error('Registro de música inválido.');
        }
        return state;
    }
    function update(action) {
        // Todas las mutaciones son síncronas en el proceso único del bot.
        const state = read();
        const result = action(state);
        json.write(state);
        return result;
    }
    function listKey(name) {
        if (typeof name !== 'string' || !name.trim() || name.length > 60 || /[\p{Cc}]/u.test(name)) {
            throw new ErrorAudio('Escribe un nombre de lista de entre 1 y 60 caracteres.', 400);
        }
        return 'lista:' + name.trim().normalize('NFKC').toLowerCase();
    }
    const userKey = (guildId, userId) => String(guildId) + ':' + String(userId);
    return {
        check() { read(); return true; },
        getQueue(guildId) {
            const queue = read().queues[guildId];
            return queue ? { ...queue, tracks: limpiarPistas(queue.tracks) } : null;
        },
        listQueues() { return Object.keys(read().queues); },
        saveQueue(guildId, queue) {
            const clean = queue.tracks.length ? { voiceChannelId: queue.voiceChannelId, textChannelId: queue.textChannelId,
                tracks: limpiarPistas(queue.tracks), updatedAt: now() } : null;
            update(state => { if (clean) state.queues[guildId] = clean; else delete state.queues[guildId]; });
        },
        saveList(guildId, userId, name, tracks) {
            const key = listKey(name), clean = limpiarPistas(tracks);
            return update(state => {
                const favorites = state.favorites[userKey(guildId, userId)] ||= {};
                favorites[key] = { name: name.trim(), tracks: clean, updatedAt: now() };
                return favorites[key];
            });
        },
        listFavorites(guildId, userId) {
            return Object.values(read().favorites[userKey(guildId, userId)] || {})
                .map(({ name, tracks }) => ({ name, count: tracks.length })).sort((a, b) => a.name.localeCompare(b.name));
        },
        getList(guildId, userId, name) {
            const value = read().favorites[userKey(guildId, userId)]?.[listKey(name)];
            if (!value) throw new ErrorAudio('No encontré una lista guardada con ese nombre.', 404);
            return { ...value, tracks: limpiarPistas(value.tracks) };
        },
        deleteList(guildId, userId, name) {
            const key = listKey(name);
            update(state => {
                const favorites = state.favorites[userKey(guildId, userId)];
                if (!favorites?.[key]) throw new ErrorAudio('No encontré una lista guardada con ese nombre.', 404);
                delete favorites[key];
                if (!Object.keys(favorites).length) delete state.favorites[userKey(guildId, userId)];
            });
        },
        removeGuild(guildId) {
            update(state => {
                delete state.queues[guildId];
                for (const key of Object.keys(state.favorites)) if (key.startsWith(guildId + ':')) delete state.favorites[key];
            });
        },
    };
}

const auditPath = process.env.AUDIT_CONFIG_PATH || path.join(__dirname, '../config/audit-config.json');
const almacenMusica = crearAlmacenMusica(process.env.MUSIC_STATE_PATH || path.join(path.dirname(auditPath), 'music-state.json'));
module.exports = { crearAlmacenMusica, almacenMusica, limpiarPistas };
