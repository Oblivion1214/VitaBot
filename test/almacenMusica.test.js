const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { crearAlmacenMusica } = require('../utils/almacenMusica');
const track = { url: 'https://youtu.be/jNQXAC9IVRw', title: 'Sí.', durationSeconds: 19, requestedBy: 'user-a' };
function fixture(t) {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'vita-music-'));
    t.after(() => fs.rmSync(root, { recursive: true, force: true }));
    const file = path.join(root, 'music-state.json');
    return { file, store: crearAlmacenMusica(file) };
}
test('las listas son personales por servidor y conservan títulos y enlaces canónicos tras reiniciar', t => {
    const { file, store } = fixture(t);
    store.saveList('guild-a', 'user-a', 'Favoritas', [track]);
    store.saveList('guild-a', 'user-b', 'Favoritas', [{ ...track, title: 'Otra' }]);
    store.saveList('guild-b', 'user-a', 'Favoritas', [{ ...track, title: 'Otro servidor' }]);
    const restarted = crearAlmacenMusica(file);
    assert.equal(restarted.getList('guild-a', 'user-a', 'FAVORITAS').tracks[0].title, 'Sí.');
    assert.equal(restarted.getList('guild-a', 'user-a', 'favoritas').tracks[0].url, 'https://www.youtube.com/watch?v=jNQXAC9IVRw');
    restarted.deleteList('guild-a', 'user-a', 'favoritas');
    assert.equal(restarted.listFavorites('guild-a', 'user-a').length, 0);
    assert.equal(restarted.getList('guild-a', 'user-b', 'Favoritas').tracks[0].title, 'Otra');
    assert.equal(restarted.getList('guild-b', 'user-a', 'Favoritas').tracks[0].title, 'Otro servidor');
});
test('persiste la cola con su canal, solicitante y duración y permite borrarla explícitamente', t => {
    const { file, store } = fixture(t);
    store.saveQueue('guild', { voiceChannelId: 'voice', textChannelId: 'text', tracks: [track] });
    const saved = crearAlmacenMusica(file).getQueue('guild');
    assert.equal(saved.voiceChannelId, 'voice'); assert.equal(saved.textChannelId, 'text');
    assert.equal(saved.tracks[0].requestedBy, 'user-a'); assert.equal(saved.tracks[0].durationSeconds, 19);
    store.saveQueue('guild', { tracks: [] });
    assert.equal(store.getQueue('guild'), null);
});
test('un fallo de disco o un archivo dañado conserva la última copia sin resetear el estado', t => {
    const { file, store } = fixture(t);
    store.saveList('guild', 'user', 'A', [track]);
    const original = fs.readFileSync(file, 'utf8');
    const broken = crearAlmacenMusica(file, { io: { ...fs, renameSync() { throw Error('disk failure'); } } });
    assert.throws(() => broken.saveList('guild', 'user', 'B', [track]));
    assert.equal(fs.readFileSync(file, 'utf8'), original);
    fs.writeFileSync(file, '{broken');
    assert.throws(() => store.saveList('guild', 'user', 'B', [track]));
    assert.equal(fs.readFileSync(file, 'utf8'), '{broken');
});
test('valida límites al guardar y elimina únicamente los datos del servidor retirado', t => {
    const { store } = fixture(t);
    assert.throws(() => store.saveList('guild', 'user', 'larga', [{ ...track, durationSeconds: 7201 }]), /2 horas/);
    assert.throws(() => store.saveList('guild', 'user', 'cola', Array(5).fill({ ...track, durationSeconds: 7200 })), /6 horas/);
    store.saveList('guild', 'user', '__proto__', [track]);
    assert.equal(store.getList('guild', 'user', '__proto__').tracks.length, 1);
    store.saveList('other', 'user', 'A', [track]);
    store.removeGuild('guild');
    assert.equal(store.listFavorites('guild', 'user').length, 0);
    assert.equal(store.getList('other', 'user', 'A').tracks.length, 1);
});
