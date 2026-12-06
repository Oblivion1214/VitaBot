const catalogo = require('../config/traducciones-en.json');

function escaparRegex(texto) {
    return texto.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
const plantillas = Object.entries(catalogo).filter(([texto]) => texto.includes('%{')).map(([texto, traduccion]) => {
    const nombres = [...texto.matchAll(/%\{(\w+)\}/g)].map(match => match[1]);
    const partes = texto.split(/%\{\w+\}/g).map(escaparRegex);
    return { patron: new RegExp('^' + partes.join('([\\s\\S]*?)') + '$'), nombres, traduccion };
});

function traducir(texto, idioma) {
    if (idioma !== 'en' || typeof texto !== 'string') return texto;
    if (Object.hasOwn(catalogo, texto)) return catalogo[texto];
    if (texto.startsWith('**Vita:** ')) return '**Vita:** ' + traducir(texto.slice(10), idioma);
    if (texto.startsWith('**') && texto.endsWith('**')) return '**' + traducir(texto.slice(2, -2), idioma) + '**';
    if (texto.startsWith('Resultado: ')) return 'Result: ' + traducir(texto.slice(11), idioma);
    for (const { patron, nombres, traduccion } of plantillas) {
        const match = patron.exec(texto);
        if (!match) continue;
        const valores = Object.fromEntries(nombres.map((nombre, index) => [nombre, match[index + 1]]));
        return traduccion.replace(/%\{(\w+)\}/g, (_, nombre) => valores[nombre]);
    }
    return texto;
}

const valoresOriginales = new Set(['❓ Pregunta', 'Canción', 'Canal de voz', 'Moderador', 'Redirecciones', 'Caso', 'Canal original', '📌 ID Canal']);
const descripcionesOriginales = new Set(['🎵 Solicitud de música', '💬 Mensaje para Vita', '🎵 Reproduciendo ahora']);

function localizarEmbed(builder, idioma) {
    const embed = typeof builder.toJSON === 'function' ? builder.toJSON() : { ...builder };
    const titulo = embed.title;
    const original = descripcionesOriginales.has(titulo) || (titulo?.startsWith('🎤 ') && embed.description !== 'Letra no disponible.');
    if (embed.title) embed.title = traducir(embed.title, idioma).slice(0, 256).toWellFormed();
    if (embed.description && !original) {
        embed.description = traducir(embed.description, idioma);
        if (titulo === '🎼 Cola de reproducción') {
            embed.description = embed.description.replace(/^📢 Vita está hablando\./, '📢 Vita is speaking.')
                .replace(/^Esperando canciones\./, 'Waiting for tracks.')
                .replace(/\n\n\*\*Próximas canciones · (\d+)\*\*\n/, '\n\n**Upcoming tracks · $1**\n')
                .replace(/\nLa cola está vacía\.$/, '\nThe queue is empty.');
        }
    }
    if (embed.description) embed.description = embed.description.slice(0, 4096).toWellFormed();
    if (embed.footer) embed.footer = { ...embed.footer, text: traducir(embed.footer.text, idioma).slice(0, 2048).toWellFormed() };
    if (embed.fields) embed.fields = embed.fields.map(field => {
        let value = valoresOriginales.has(field.name) ? field.value : traducir(field.value, idioma);
        if (field.name === 'Lectura de Vita') {
            const [veredicto, ...respuestaIA] = field.value.split('\n\n');
            const partes = veredicto.split(' Cobertura incompleta: ');
            const lectura = partes[0].startsWith('🔨 Hay detecciones confirmadas. ')
                ? '🔨 There are confirmed detections. ' + traducir(partes[0].slice('🔨 Hay detecciones confirmadas. '.length), idioma)
                : traducir(partes[0], idioma);
            value = lectura + (partes[1] ? ' Incomplete coverage: ' + partes[1].replace(' proveedores consultados.', ' providers consulted.') : '');
            if (respuestaIA.length) value += '\n\n' + respuestaIA.join('\n\n');
        }
        if (field.name === 'IPQS') value = value.replace(' Riesgo: ', ' Risk: ')
            .replace('Sospechoso', 'Suspicious');
        if (field.name === 'Indicadores') value = field.value.replace('Archivo ejecutable. ', 'Executable file. ')
            .replace('Almacenamiento externo. ', 'External storage. ').replace('Riesgo: ', 'Risk: ');
        if (field.name === 'Motivo') value = value.replace('Puntuación de riesgo ', 'Risk score ')
            .replace(' · Suplantación de identidad detectada', ' · Phishing detected').replace(' · Software malicioso detectado', ' · Malware detected');
        return { ...field, name: traducir(field.name, idioma).slice(0, 256).toWellFormed(), value: value.slice(0, 1024).toWellFormed() };
    });
    return embed;
}

function localizarComponente(builder, idioma) {
    const component = typeof builder.toJSON === 'function' ? builder.toJSON() : { ...builder };
    if (component.label) component.label = traducir(component.label, idioma).slice(0, 80).toWellFormed();
    if (component.placeholder) component.placeholder = traducir(component.placeholder, idioma);
    if (component.components) component.components = component.components.map(child => localizarComponente(child, idioma));
    // Las opciones de música son títulos y autores proporcionados por el extractor.
    if (component.options && component.custom_id !== 'audio_selection') {
        component.options = component.options.map(option => {
            if (['cfg_canal', 'setup_canal_log'].includes(component.custom_id) && option.value !== 'CREATE_OWN') return option;
            return { ...option, label: traducir(option.label, idioma), description: traducir(option.description, idioma) };
        });
    }
    return component;
}

function localizarMensaje(payload, idioma) {
    if (idioma !== 'en') return payload;
    if (typeof payload === 'string') return traducir(payload, idioma);
    if (!payload || typeof payload !== 'object') return payload;
    return { ...payload,
        ...(payload.content === undefined ? {} : { content: traducir(payload.content, idioma) }),
        ...(payload.embeds ? { embeds: payload.embeds.map(embed => localizarEmbed(embed, idioma)) } : {}),
        ...(payload.components ? { components: payload.components.map(component => localizarComponente(component, idioma)) } : {}),
    };
}

const mensajesPreparados = new WeakSet();
function prepararMensaje(message, obtenerIdioma) {
    if (!message || typeof message.edit !== 'function' || mensajesPreparados.has(message)) return message;
    mensajesPreparados.add(message);
    const edit = message.edit.bind(message);
    message.edit = (payload, ...args) => edit(localizarMensaje(payload, obtenerIdioma()), ...args);
    return message;
}
function prepararInteraccion(interaction, obtenerIdioma) {
    Object.defineProperty(interaction, 'idioma', { configurable: true, get: obtenerIdioma });
    for (const method of ['reply', 'editReply', 'followUp', 'update']) {
        if (typeof interaction[method] !== 'function') continue;
        const original = interaction[method].bind(interaction);
        interaction[method] = (payload, ...args) => original(localizarMensaje(payload, obtenerIdioma()), ...args);
    }
    prepararMensaje(interaction.message, obtenerIdioma);
    if (typeof interaction.fetchReply === 'function') {
        const fetchReply = interaction.fetchReply.bind(interaction);
        interaction.fetchReply = async (...args) => prepararMensaje(await fetchReply(...args), obtenerIdioma);
    }
}

function localizarComando(command) {
    const result = { ...command };
    const nombres = { cancion: 'track', mensaje: 'message', pregunta: 'question', cantidad: 'count', oponente: 'opponent', rol_a_dar: 'role',
        comando: 'command', nombre: 'name', pagina: 'page', canal: 'channel', opciones: 'answers', horas: 'hours',
        inicio: 'start', minutos: 'minutes', descripcion: 'description' };
    if (Object.hasOwn(nombres, result.name)) result.name_localizations = {
        ...result.name_localizations, 'en-US': nombres[result.name], 'en-GB': nombres[result.name],
    };
    if (result.description) result.description_localizations = { ...result.description_localizations,
        'en-US': traducir(result.description, 'en'), 'en-GB': traducir(result.description, 'en'),
    };
    if (result.options) result.options = result.options.map(localizarComando);
    return result;
}

module.exports = { traducir, localizarMensaje, prepararInteraccion, localizarComando };
