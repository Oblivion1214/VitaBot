// El idioma del contenido depende de /config, no del idioma del cliente Discord.
function obtenerGuiasAyuda(idioma, now = Date.now()) {
    const en = idioma === 'en';
    const t = (es, english) => en ? english : es;
    const example = text => '`' + text + '`';
    const date = new Date(now + 7 * 24 * 60 * 60_000).toISOString().slice(0, 10) + 'T20:00-06:00';
    return {
        ayuda: {
            label: t('Ayuda interactiva', 'Interactive help'),
            fields: [
                [t('Explorar y buscar', 'Browse and search'), t('Elige una categoría y usa Anterior/Siguiente para recorrer los comandos. Solo aparecen los que puedes usar.', 'Choose a category and use Previous/Next to browse commands. Only commands available to you are shown.')],
                [t('Ejemplos', 'Examples'), example('/ayuda') + '\n' + example(t('/ayuda comando: listas', '/ayuda command: listas'))],
                [t('Guías detalladas', 'Detailed guides'), t('Elige una opción de «Guías y ejemplos» para ver pasos, permisos y ejemplos. También puedes buscar el nombre exacto, como listas o config. El panel es privado y expira en 2 minutos.', 'Choose an item from “Guides and examples” for steps, permissions and examples. You can also search for an exact name, such as listas or config. This private panel expires after 2 minutes.')],
            ],
        },
        listas: {
            label: t('Listas y recuperación de cola', 'Playlists and queue recovery'),
            fields: [
                [t('Guardar tus favoritas', 'Save your favorites'), t('Mientras suena música, guarda la pista actual y las pendientes. Las listas son personales dentro de cada servidor. El mismo nombre actualiza la lista.', 'While music is playing, save the current track and pending tracks. Lists are personal within each server. Reusing a name updates that list.') + '\n' + example(t('/listas guardar nombre: Noche de juegos', '/listas guardar name: Game night'))],
                [t('Consultar, cargar y borrar', 'View, load and delete'), [example('/listas ver'), example(t('/listas ver pagina: 2', '/listas ver page: 2')), example(t('/listas cargar nombre: Noche de juegos', '/listas cargar name: Game night')), example(t('/listas borrar nombre: Noche de juegos', '/listas borrar name: Game night'))].join('\n') + '\n' + t('Para cargar debes estar en voz. Se añade a la cola: máximo 2 horas por pista y 6 horas pendientes.', 'Join voice to load a list. Tracks are added to the queue: up to 2 hours per track and 6 pending hours.')],
                [t('Recuperación manual', 'Manual recovery'), example('/listas recuperar') + '\n' + t('Entra al canal de voz original. No debe haber otra cola activa. Si hay rol DJ configurado, necesitas ese rol o Gestionar servidor. La pista interrumpida empieza desde el principio.', 'Join the original voice channel. No other queue can be active. If a DJ role is configured, you need that role or Manage Server. The interrupted track restarts from the beginning.')],
                [t('Recuperación automática', 'Automatic recovery'), t('Se configura desde /config y se intenta al arrancar el bot: requiere oyentes en el canal original, permisos, audio disponible y capacidad de reproducción. Si no se recupera, usa /listas recuperar. Detener o desconectar expresamente elimina la cola recuperable; tus listas favoritas se conservan.', 'Set this in /config. Recovery is attempted when the bot starts and requires listeners in the original channel, permissions, available audio and playback capacity. If recovery does not happen, use /listas recuperar. Explicitly stopping or disconnecting clears the recoverable queue; your favorite lists remain saved.')],
            ],
        },
        skip: {
            label: t('Rol DJ y votaciones', 'DJ role and skip voting'),
            fields: [
                [t('Configurar DJ', 'Set up DJs'), t('Crea un rol DJ en los ajustes de Discord, asígnalo a los responsables y selecciónalo en /config → Rol DJ. Necesitas Gestionar servidor para cambiar esa configuración. Vacía la selección para compartir los controles.', 'Create a DJ role in Discord settings, assign it to your music managers and select it in /config → DJ role. You need Manage Server to change this setting. Clear the selection to share controls.')],
                [t('Qué permite', 'What DJs can do'), t('Con un rol configurado, pausar, detener, desconectar y mezclar requieren ese rol o Gestionar servidor. El rol DJ no concede acceso a /config. Los controles se usan desde el mismo canal de voz.', 'With a role configured, pausing, stopping, disconnecting and shuffling require that role or Manage Server. The DJ role does not grant access to /config. Use music controls from the same voice channel.')],
                [t('Saltar o votar', 'Skip or vote'), example('/skip') + '\n' + t('El DJ, quien tenga Gestionar servidor y quien pidió la canción la saltan directamente. Los demás oyentes votan una vez por persona. Hace falta más de la mitad de los oyentes humanos: con 5, se necesitan 3 votos. Los votos se reinician al cambiar de canción. Sin rol DJ, los controles quedan compartidos y los saltos de canciones ajenas siguen usando votación.', 'DJs, members with Manage Server and the track requester skip directly. Other listeners vote once per person. More than half of the human listeners must vote: with 5 listeners, 3 votes are needed. Votes reset when the track changes. Without a DJ role, controls are shared and skipping someone else’s track still uses voting.')],
            ],
        },
        config: {
            label: t('Configurar idioma, DJ y recuperación', 'Configure language, DJs and recovery'),
            fields: [
                ['/config', t('Necesitas Gestionar servidor. El panel es privado y expira en 2 minutos. Ábrelo de nuevo con /config si caduca.', 'You need Manage Server. This private panel expires after 2 minutes. Run /config again if it expires.')],
                [t('Idioma del servidor', 'Server language'), t('Pulsa «Switch to English 🇺🇸» para inglés o «Cambiar a Español 🇲🇽» para español. Cambia las respuestas y estas guías para el servidor. Las etiquetas de opciones de Discord también dependen del idioma de tu aplicación.', 'Press “Switch to English 🇺🇸” for English or “Cambiar a Español 🇲🇽” for Spanish. This changes the server’s bot replies and these guides. Discord option labels also depend on your app language.')],
                [t('Rol DJ', 'DJ role'), t('Crea y asigna primero el rol en Discord. Selecciónalo en el menú Rol DJ. Para compartir controles, elimina la selección. DJ no concede Gestionar servidor ni acceso a este panel.', 'Create and assign the role in Discord first. Select it in the DJ role menu. Clear the selection to share controls. DJ does not grant Manage Server or access to this panel.')],
                [t('Recuperación de cola', 'Queue recovery'), t('Pulsa «Recuperación automática · Sí/No» para alternarla. Activada: se intenta al arrancar, con oyentes en el canal original y servicios disponibles. Desactivada: usa /listas recuperar desde ese canal. La pista comienza desde el principio.', 'Toggle “Auto recovery · On/Off”. On: recovery is attempted at startup with listeners in the original channel and services available. Off: use /listas recuperar from that channel. The interrupted track restarts from the beginning.')],
                [t('Guardar cambios', 'Save changes'), t('Idioma, rol DJ y recuperación se guardan inmediatamente. «Guardar Cambios» guarda las categorías de auditoría seleccionadas y cierra el panel.', 'Language, DJ role and recovery changes save immediately. “Save Changes” saves the selected audit categories and closes the panel.')],
            ],
        },
        diagnostico: {
            label: t('Diagnóstico de permisos y servicios', 'Permission and service diagnostics'),
            fields: [
                [t('Cómo usarlo', 'How to use it'), t('Necesitas Gestionar servidor. El informe es privado. Elige un canal de voz o únete a uno para comprobar sus permisos.', 'You need Manage Server. The report is private. Select a voice channel or join one to check its permissions.')],
                [t('Ejemplos', 'Examples'), [example('/diagnostico'), example(t('/diagnostico canal: General youtube: true', '/diagnostico channel: General youtube: true')), example(t('/diagnostico canal: General youtube: false', '/diagnostico channel: General youtube: false'))].join('\n')],
                [t('Qué comprueba', 'What it checks'), t('Permisos de texto, voz, encuestas y eventos; respuesta del servicio de audio; lectura del estado de listas y recuperación. YouTube se consulta por defecto: usa youtube: false para omitirlo. «Configurado» solo confirma que existe configuración, no la cuota ni el funcionamiento de los demás proveedores.', 'Text, voice, poll and event permissions; audio service response; playlist and recovery state readability. YouTube is checked by default: use youtube: false to skip it. “Configured” only confirms configuration exists, not quota or availability of other providers.')],
            ],
        },
        encuesta: {
            label: t('Crear encuestas', 'Create polls'),
            fields: [
                [t('Ejemplo', 'Example'), example(t('/encuesta pregunta: ¿Qué jugamos? opciones: Minecraft | Valorant | Fortnite horas: 24 multiple: false', '/encuesta question: What shall we play? answers: Minecraft | Valorant | Fortnite hours: 24 multiple: false'))],
                [t('Opciones y duración', 'Answers and duration'), t('Separa entre 2 y 10 opciones distintas con |. Máximo 55 caracteres por opción y 300 para la pregunta. Duración de 1 a 768 horas; por defecto, 24. Usa multiple: true para permitir varias respuestas por persona.', 'Separate 2–10 different answers with |. Each answer allows up to 55 characters and the question up to 300. Duration: 1–768 hours, default 24. Use multiple: true to allow multiple answers per person.')],
                [t('Permisos y publicación', 'Permissions and posting'), t('Tú y Vita necesitan Ver canal, Enviar mensajes y Crear encuestas en el canal actual. La encuesta se publica allí y los miembros votan directamente en Discord.', 'Both you and Vita need View Channel, Send Messages and Create Polls in the current channel. The poll is posted there and members vote directly in Discord.')],
            ],
        },
        evento: {
            label: t('Programar eventos', 'Schedule events'),
            fields: [
                [t('Crear en un canal de voz', 'Create in a voice channel'), example(t(`/evento crear nombre: Noche de juegos inicio: ${date} canal: General minutos: 120 descripcion: Partidas con la comunidad`, `/evento crear name: Game night start: ${date} channel: General minutes: 120 description: Community games`))],
                [t('Fecha y duración', 'Date and duration'), t('Sustituye la fecha por una futura con zona horaria: AAAA-MM-DDTHH:mm-06:00. -06:00 corresponde a Ciudad de México; ajusta el horario si estás en otra zona. minutos: 120 reserva 2 horas; si lo omites, se usa 1 hora.', 'Replace the date with a future date including its time zone: YYYY-MM-DDTHH:mm-06:00. -06:00 is Mexico City time; adjust for your time zone. minutes: 120 schedules 2 hours; omitting it uses 1 hour.')],
                [t('Consultar y cancelar', 'View and cancel'), [example('/evento listar'), example(t('/evento listar pagina: 2', '/evento listar page: 2')), example('/evento cancelar id: 1234567890123456789')].join('\n') + '\n' + t('Usa el ID real que aparece en /evento listar. Solo se cancelan eventos que aún no comienzan.', 'Use the real ID shown by /evento listar. Only events that have not started can be cancelled.')],
                [t('Permisos y seguimiento', 'Permissions and following'), t('Para crear: tú y Vita necesitan Ver canal, Conectar y Crear eventos en el canal elegido. Para cancelar: necesitas Gestionar eventos y acceso al canal. Los miembros pueden usar «Me interesa» en Discord para seguir el evento.', 'To create: both you and Vita need View Channel, Connect and Create Events in the chosen channel. To cancel: you need Manage Events and channel access. Members can use Discord’s “Interested” button to follow the event.')],
            ],
        },
    };
}

module.exports = { obtenerGuiasAyuda };
