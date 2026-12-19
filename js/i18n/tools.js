/* Texts of markers, people, search, segment-editor, tasks, vocabulary, summary, protocol-core.
 * Columns: Deutsch (key), English, Français, Español, Italiano. */
Unisono.i18n.rows([
    // Markers
    ['Unterbrechung', 'Interruption', 'Interruption', 'Interrupción', 'Interruzione'],
    ['Unterbrechungen', 'Interruptions', 'Interruptions', 'Interrupciones', 'Interruzioni'],
    ['Zu dieser Stelle springen', 'Jump to this point', 'Aller à ce passage', 'Ir a este punto', 'Vai a questo punto'],
    ['Bezeichnung des Merkers bei {1}', 'Label of the marker at {1}', 'Nom du repère à {1}', 'Nombre de la marca en {1}', 'Nome del segnaposto a {1}'],
    ['Merker entfernen', 'Remove marker', 'Retirer le repère', 'Quitar marca', 'Rimuovi segnaposto'],
    ['Merker „{1}“ entfernen', 'Remove marker “{1}”', 'Retirer le repère « {1} »', 'Quitar la marca «{1}»', 'Rimuovi il segnaposto «{1}»'],

    // People and projects
    ['Kein Projekt', 'No project', 'Aucun projet', 'Sin proyecto', 'Nessun progetto'],
    ['Name des Projekts', 'Project name', 'Nom du projet', 'Nombre del proyecto', 'Nome del progetto'],
    ['Name der Person', 'Person’s name', 'Nom de la personne', 'Nombre de la persona', 'Nome della persona'],
    ['Rolle oder Firma (optional)', 'Role or company (optional)', 'Rôle ou entreprise (facultatif)', 'Cargo o empresa (opcional)', 'Ruolo o azienda (facoltativo)'],
    ['Rolle oder Firma', 'Role or company', 'Rôle ou entreprise', 'Cargo o empresa', 'Ruolo o azienda'],
    ['„{1}“ steht schon in diesem Projekt.', '“{1}” is already in this project.', '« {1} » figure déjà dans ce projet.', '«{1}» ya está en este proyecto.', '«{1}» è già in questo progetto.'],
    ['Aktuelles Projekt', 'Current project', 'Projet actuel', 'Proyecto actual', 'Progetto attuale'],
    ['Als aktuelles Projekt verwenden', 'Use as current project', 'Utiliser comme projet actuel', 'Usar como proyecto actual', 'Usa come progetto attuale'],
    ['Person', 'Person', 'Personne', 'Persona', 'Persona'],
    ['Personen', 'People', 'Personnes', 'Personas', 'Persone'],
    ['Noch keine Personen. Namen werden der Spracherkennung als Fachbegriffe mitgegeben.', 'No people yet. Names are passed to speech recognition as terms.', 'Pas encore de personnes. Les noms sont transmis à la reconnaissance vocale comme termes techniques.', 'Aún no hay personas. Los nombres se pasan al reconocimiento de voz como términos.', 'Ancora nessuna persona. I nomi vengono passati al riconoscimento vocale come termini.'],
    ['Hinzufügen', 'Add', 'Ajouter', 'Añadir', 'Aggiungi'],

    // Protocol templates
    ['Stichpunkte', 'Bullet points', 'Points clés', 'Puntos clave', 'Punti chiave'],
    ['Protokoll mit Aufgaben', 'Minutes with tasks', 'Compte rendu avec tâches', 'Acta con tareas', 'Verbale con attività'],
    ['Baubesprechung', 'Site meeting', 'Réunion de chantier', 'Reunión de obra', 'Riunione di cantiere'],
    ['Begehung', 'Site inspection', 'Visite sur site', 'Visita de inspección', 'Sopralluogo'],
    ['Telefonnotiz', 'Phone note', 'Note téléphonique', 'Nota telefónica', 'Nota telefonica'],
    ['Die KI hat keine Aufgabenliste geliefert.', 'The AI returned no task list.', 'L’IA n’a renvoyé aucune liste de tâches.', 'La IA no devolvió ninguna lista de tareas.', 'L’IA non ha restituito alcun elenco di attività.'],
    ['Die Aufgabenliste der KI ließ sich nicht lesen.', 'The AI’s task list could not be read.', 'La liste de tâches de l’IA est illisible.', 'No se pudo leer la lista de tareas de la IA.', 'Impossibile leggere l’elenco di attività dell’IA.'],
    ['Erledigt', 'Done', 'Fait', 'Hecho', 'Fatto'],
    ['Verantwortlich', 'Owner', 'Responsable', 'Responsable', 'Responsabile'],
    ['Frist', 'Due', 'Échéance', 'Plazo', 'Scadenza'],

    // Search and replace
    ['{1} Treffer von „{2}“ durch „{3}“ ersetzen?', 'Replace {1} matches of “{2}” with “{3}”?', 'Remplacer {1} occurrences de « {2} » par « {3} » ?', '¿Sustituir {1} coincidencias de «{2}» por «{3}»?', 'Sostituire {1} occorrenze di «{2}» con «{3}»?'],
    ['Stelle', 'Place', 'Endroit', 'Lugar', 'Punto'],
    ['Stellen', 'Places', 'Endroits', 'Lugares', 'Punti'],

    // Segment editor
    ['Sprecher {1}', 'Speaker {1}', 'Intervenant {1}', 'Hablante {1}', 'Parlante {1}'],
    ['Redezeit:', 'Speaking time:', 'Temps de parole :', 'Tiempo de habla:', 'Tempo di parola:'],
    ['Pausen: {1}', 'Pauses: {1}', 'Pauses : {1}', 'Pausas: {1}', 'Pause: {1}'],
    ['Abschnitt', 'Section', 'Section', 'Sección', 'Sezione'],
    ['Abschnitte', 'Sections', 'Sections', 'Secciones', 'Sezioni'],
    ['Der Name gilt für alle Abschnitte dieses Sprechers.', 'The name applies to all sections of this speaker.', 'Le nom s’applique à toutes les sections de cet intervenant.', 'El nombre vale para todas las secciones de este hablante.', 'Il nome vale per tutte le sezioni di questo parlante.'],
    ['Name für Sprecher {1}', 'Name for speaker {1}', 'Nom de l’intervenant {1}', 'Nombre del hablante {1}', 'Nome del parlante {1}'],
    ['Zeit, in der niemand spricht', 'Time when nobody speaks', 'Temps pendant lequel personne ne parle', 'Tiempo en que nadie habla', 'Tempo in cui nessuno parla'],
    ['Pausen', 'Pauses', 'Pauses', 'Pausas', 'Pause'],
    ['– ohne Sprecher –', '– no speaker –', '– sans intervenant –', '– sin hablante –', '– senza parlante –'],
    ['+ Neuer Sprecher …', '+ New speaker …', '+ Nouvel intervenant …', '+ Nuevo hablante …', '+ Nuovo parlante …'],
    ['Das fertige Transkript erscheint hier. Jeder Abschnitt ist direkt bearbeitbar.', 'The finished transcript appears here. Every section can be edited directly.', 'La transcription terminée apparaît ici. Chaque section se modifie directement.', 'La transcripción terminada aparece aquí. Cada sección se puede editar directamente.', 'La trascrizione finita appare qui. Ogni sezione è modificabile direttamente.'],
    ['Sprecher dieses Abschnitts', 'Speaker of this section', 'Intervenant de cette section', 'Hablante de esta sección', 'Parlante di questa sezione'],
    ['Audio ab hier abspielen', 'Play audio from here', 'Lire l’audio à partir d’ici', 'Reproducir audio desde aquí', 'Riproduci audio da qui'],
    ['Mit nächstem Abschnitt zusammenführen', 'Merge with next section', 'Fusionner avec la section suivante', 'Unir con la sección siguiente', 'Unisci alla sezione successiva'],
    ['Abschnitt löschen', 'Delete section', 'Supprimer la section', 'Borrar sección', 'Elimina sezione'],
    ['Diesen Abschnitt löschen?', 'Delete this section?', 'Supprimer cette section ?', '¿Borrar esta sección?', 'Eliminare questa sezione?'],
    ['Text des Abschnitts', 'Section text', 'Texte de la section', 'Texto de la sección', 'Testo della sezione'],
    ['Kein Audio geladen – Datei erneut auswählen, um im Audio zu springen.', 'No audio loaded – choose the file again to jump in the audio.', 'Aucun audio chargé – choisissez à nouveau le fichier pour naviguer dans l’audio.', 'No hay audio cargado: vuelve a elegir el archivo para saltar en el audio.', 'Nessun audio caricato: scegli di nuovo il file per saltare nell’audio.'],

    // Summary
    ['Zusammenfassen', 'Summarise', 'Résumer', 'Resumir', 'Riassumi'],
    ['Protokoll-Vorlagen', 'Minutes templates', 'Modèles de compte rendu', 'Plantillas de acta', 'Modelli di verbale'],
    ['Bitte ein Modell angeben.', 'Please specify a model.', 'Indiquez un modèle.', 'Indica un modelo.', 'Indica un modello.'],
    ['„{1}“ erstellt.', '“{1}” created.', '« {1} » créé.', '«{1}» creado.', '«{1}» creato.'],
    ['Fehler bei der Zusammenfassung', 'Summary failed', 'Erreur lors du résumé', 'Error en el resumen', 'Errore nel riassunto'],

    // Tasks
    ['Frist (Datum oder Text)', 'Due (date or text)', 'Échéance (date ou texte)', 'Plazo (fecha o texto)', 'Scadenza (data o testo)'],
    ['Aufgabe löschen', 'Delete task', 'Supprimer la tâche', 'Borrar tarea', 'Elimina attività'],
    ['Aufgaben werden gesucht …', 'Looking for tasks …', 'Recherche des tâches …', 'Buscando tareas …', 'Ricerca delle attività …'],
    ['Suche Aufgaben mit {1} …', 'Looking for tasks with {1} …', 'Recherche des tâches avec {1} …', 'Buscando tareas con {1} …', 'Ricerca delle attività con {1} …'],
    ['Bitte zuerst unter „API-Keys“ einen Key für eine KI eintragen.', 'Please enter a key for an AI under “API keys” first.', 'Saisissez d’abord une clé pour une IA sous « Clés API ».', 'Introduce primero una clave para una IA en «Claves API».', 'Inserisci prima una chiave per un’IA in «Chiavi API».'],
    ['Bitte unter „Zusammenfassung“ ein Modell wählen.', 'Please choose a model under “Summary”.', 'Choisissez un modèle sous « Résumé ».', 'Elige un modelo en «Resumen».', 'Scegli un modello in «Riassunto».'],
    ['Keine neuen Aufgaben gefunden.', 'No new tasks found.', 'Aucune nouvelle tâche trouvée.', 'No se encontraron tareas nuevas.', 'Nessuna nuova attività trovata.'],
    ['Aufgaben erkennen nicht möglich', 'Detecting tasks not possible', 'Impossible de détecter les tâches', 'No se pueden detectar tareas', 'Impossibile riconoscere le attività'],

    // Vocabulary
    ['Dieses Modell unterstützt keine Fachbegriffe – die Liste wird nicht mitgeschickt.', 'This model does not support terms – the list is not sent.', 'Ce modèle ne prend pas en charge les termes techniques – la liste n’est pas envoyée.', 'Este modelo no admite términos: la lista no se envía.', 'Questo modello non supporta i termini: l’elenco non viene inviato.'],
    ['1 Fachbegriff wird mitgeschickt.', '1 term is sent along.', '1 terme est envoyé.', 'Se envía 1 término.', 'Viene inviato 1 termine.'],
    ['{1} Fachbegriffe werden mitgeschickt.', '{1} terms are sent along.', '{1} termes sont envoyés.', 'Se envían {1} términos.', 'Vengono inviati {1} termini.'],
    ['nur Einzelwörter', 'single words only', 'mots isolés uniquement', 'solo palabras sueltas', 'solo parole singole'],
    ['max. {1} Wörter je Begriff', 'max. {1} words per term', '{1} mots max. par terme', 'máx. {1} palabras por término', 'max. {1} parole per termine'],
    ['{1} übersprungen ({2}): {3}', '{1} skipped ({2}): {3}', '{1} ignoré(s) ({2}) : {3}', '{1} omitido(s) ({2}): {3}', '{1} saltato/i ({2}): {3}'],
    ['Begriff', 'Term', 'Terme', 'Término', 'Termine'],
    ['Schon vorhanden: {1}.', 'Already there: {1}.', 'Déjà présent : {1}.', 'Ya existe: {1}.', 'Già presente: {1}.'],
    ['Die Fachbegriffsliste ist leer.', 'The term list is empty.', 'La liste des termes est vide.', 'La lista de términos está vacía.', 'L’elenco dei termini è vuoto.'],
]);
