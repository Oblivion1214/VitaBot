const { spawn } = require('node:child_process');
const { ErrorAudio } = require('./protocolo');

// Solo se devuelven categorías fijas. Nunca registrar stderr, URLs ni cookies.
function clasificarFalloAudio(text, stage) {
    if (/http error 429|too many requests/i.test(text)) return { code: 'youtube_rate_limit', message: 'YouTube limitó temporalmente las solicitudes de audio. Intenta de nuevo más tarde.' };
    if (/sign in|not a bot|cookies are no longer valid/i.test(text)) return { code: 'youtube_session', message: 'YouTube requiere revisar la sesión de acceso del servidor de audio.' };
    if (/http error 403|403 forbidden/i.test(text)) return { code: 'youtube_access', message: 'YouTube rechazó el acceso al audio. Intenta de nuevo más tarde.' };
    if (/requested format is not available/i.test(text)) return { code: 'audio_format', message: 'No hay un formato de audio disponible para este video.' };
    if (/signature extraction|challenge solving|nsig extraction/i.test(text)) return { code: 'extractor_incompatible', message: 'El extractor de audio necesita una actualización de compatibilidad con YouTube.' };
    if (stage === 'timeout') return { code: 'startup_timeout', message: 'La preparación del audio tardó demasiado. Intenta de nuevo.' };
    if (stage === 'encoder') return { code: 'encoder_failed', message: 'No se pudo convertir el audio en el servidor.' };
    return { code: 'audio_failed', message: 'No se pudo producir el audio en el servidor.' };
}

function observarErrores(proc) {
    let tail = Buffer.alloc(0);
    proc.stderr.on('data', chunk => { tail = Buffer.concat([tail, Buffer.from(chunk)]).subarray(-8192); });
    return () => tail.toString('utf8');
}

function ejecutarJsonLineas(binary, args, { signal, timeout = 30_000, spawnImpl = spawn } = {}) {
    return new Promise((resolve, reject) => {
        if (signal?.aborted) return reject(new ErrorAudio('Solicitud cancelada.', 499));
        const proc = spawnImpl(binary, args, { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
        const chunks = [];
        let size = 0, settled = false;
        const finish = (error, value) => {
            if (settled) return;
            settled = true; clearTimeout(timer); signal?.removeEventListener('abort', abort);
            if (error) { proc.kill(); reject(error); } else resolve(value);
        };
        const abort = () => finish(new ErrorAudio('Solicitud cancelada.', 499));
        const timer = setTimeout(() => finish(new ErrorAudio('La búsqueda tardó demasiado.', 504)), timeout);
        signal?.addEventListener('abort', abort, { once: true });
        proc.stdout.on('data', data => {
            size += data.length;
            if (size > 8 * 1024 * 1024) return finish(new ErrorAudio('La lista excede el tamaño permitido.', 413));
            if (!settled) chunks.push(data);
        });
        // No guardar ni publicar stderr: puede contener datos de sesión y URLs temporales.
        proc.stderr.resume();
        proc.once('error', () => finish(new ErrorAudio('No se pudo iniciar el extractor.')));
        proc.once('close', code => {
            if (code !== 0) return finish(new ErrorAudio('YouTube no permitió resolver esta búsqueda.'));
            try {
                const output = Buffer.concat(chunks).toString('utf8').trim();
                finish(null, output ? output.split(/\r?\n/).map(line => JSON.parse(line)) : []);
            } catch { finish(new ErrorAudio('El extractor devolvió una respuesta inválida.')); }
        });
    });
}

function transmitirOpus({ response, tools, inputArgs, bitrate, signal, inputStream, maxDurationSeconds,
    spawnImpl = spawn, onDone = () => {}, onDiagnostic = details => console.warn('[Audio]', JSON.stringify(details)) }) {
    let ended = false, started = false;
    let downloader, encoder;
    let downloaderErrors = () => '', encoderErrors = () => '';
    const cleanup = () => {
        if (ended) return;
        ended = true; clearTimeout(startup); clearTimeout(lifetime);
        signal?.removeEventListener('abort', cancel);
        encoder?.stdout.unpipe(response);
        if (encoder) downloader?.stdout.unpipe(encoder.stdin);
        inputStream?.destroy(); downloader?.kill(); encoder?.kill(); onDone();
    };
    const fail = (stage = 'stream', exitCode) => {
        if (ended) return;
        const failure = clasificarFalloAudio(downloaderErrors() + '\n' + encoderErrors(), stage);
        // La telemetría es auxiliar: un fallo del registrador no impide liberar los procesos.
        try { onDiagnostic({ stage, code: failure.code, ...(Number.isInteger(exitCode) ? { exitCode } : {}) }); } catch {}
        if (!response.headersSent) {
            response.writeHead(502, { 'Content-Type': 'application/json' });
            response.end(JSON.stringify({ error: failure.message }));
        } else response.destroy();
        cleanup();
    };
    const cancel = () => { response.destroy(); cleanup(); };
    const startup = setTimeout(() => fail('timeout'), 30_000);
    const lifetime = setTimeout(cancel, 6 * 60 * 60 * 1000).unref();
    response.once('close', cleanup);
    signal?.addEventListener('abort', cancel, { once: true });
    if (signal?.aborted) { cancel(); return cleanup; }
    try {
        encoder = spawnImpl(tools.ffmpeg, ['-hide_banner', '-loglevel', 'error', '-i', 'pipe:0', '-vn',
            ...(maxDurationSeconds ? ['-t', String(maxDurationSeconds)] : []),
            '-c:a', 'libopus', '-b:a', `${bitrate}k`, '-ar', '48000', '-ac', '2',
            '-compression_level', '5', '-frame_duration', '20', '-f', 'opus', 'pipe:1'],
        { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
        encoderErrors = observarErrores(encoder);
        encoder.once('error', () => fail('encoder')); encoder.stdin.on('error', () => {});
        encoder.stdout.once('data', () => {
            if (ended || response.destroyed) return;
            started = true; clearTimeout(startup);
            response.writeHead(200, { 'Content-Type': 'audio/ogg', 'Cache-Control': 'no-store', 'X-Audio-Bitrate': String(bitrate) });
        });
        encoder.stdout.on('error', () => fail('encoder'));
        encoder.stdout.pipe(response, { end: false }); // Backpressure HTTP -> FFmpeg -> yt-dlp.
        encoder.stdout.once('end', () => { if (ended) return; if (!started) fail('encoder'); else response.end(); });
        encoder.once('close', code => { if (!started || (code && !ended)) fail('encoder', code); });
        if (inputStream) {
            inputStream.once('error', () => fail('input')); inputStream.pipe(encoder.stdin);
        } else {
            downloader = spawnImpl(tools.ytDlp, inputArgs, { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
            downloaderErrors = observarErrores(downloader);
            downloader.once('error', () => fail('extractor')); downloader.stdout.on('error', () => fail('extractor'));
            downloader.stdout.pipe(encoder.stdin);
            downloader.once('close', code => { if (code && !ended) fail('extractor', code); });
        }
    } catch { fail(); }
    return cleanup;
}
module.exports = { ejecutarJsonLineas, transmitirOpus };
