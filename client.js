window.__ModuleLoader__.load({
  id: '@thestreamcode/dsh-memory',
  factory(require) {
    const React = require('react')
    const { useCallback, useEffect, useMemo, useRef, useState } = React
    const h = React.createElement

    const API_BASE = 'api/dsh-memory'
    const KINDS = ['preference', 'fact', 'decision', 'lesson']
    const DEFAULT_LIMITS = { maxEntriesPerScope: 30, maxTextChars: 400 }
    const NO_WORKSPACES = Object.freeze([])
    const LOCALE_NS = 'dsh-memory'
    const FALLBACK_LOCALE = 'en'

    /** Select the registered DSH workspaces from the Workspace page's snapshot. */
    const selectWorkspaceItems = (state) => Array.isArray(state?.items) ? state.items : NO_WORKSPACES

    /** The page card can be rendered without a Workspace seat, for example in tests. */
    function noWorkspaces() {
      return NO_WORKSPACES
    }

    /** Dictionary key for each stored note kind. */
    const KIND_KEYS = Object.freeze({
      preference: 'kind.preference',
      fact: 'kind.fact',
      decision: 'kind.decision',
      lesson: 'kind.lesson',
    })

    /** Dictionary key for every API failure code the page can surface. */
    const ERROR_KEYS = Object.freeze({
      unreachable: 'error.unreachable',
      http: 'error.http',
      'not-found': 'error.notFound',
      conflict: 'error.conflict',
      limit: 'error.limit',
      invalid: 'error.invalid',
      'invalid-body': 'error.invalid',
      'invalid-json': 'error.invalid',
      'invalid-scope': 'error.invalid',
      'invalid-workspace': 'error.invalid',
      'method-not-allowed': 'error.invalid',
      'body-too-large': 'error.bodyTooLarge',
      'owner-only': 'error.ownerOnly',
      'storage-error': 'error.storageError',
    })

    // Client dictionaries for the eight interface locales DSH ships. The slot
    // `locale` seat and `ctx.locale.bind` read this namespace. English is
    // complete and doubles as the in-page fallback when no locale service is
    // installed, so a missing `t` seat still renders English copy.
    const MESSAGES = Object.freeze({
      en: Object.freeze({
        'title': 'Memory',
        'lede': 'What matters to you and how we work, kept between sessions. Only important notes stay; newer ones replace older ones. Correct anything that is wrong.',
        'count.one': '{count} note',
        'count.many': '{count} notes',
        'count.filtered': '{visible} of {total} notes',
        'count.filtered.one': '{visible} of {total} note',
        'group.global': 'Global',
        'group.global.label': 'Global notes',
        'group.workspace.label': 'Workspace {name} notes',
        'add.action': 'Add note',
        'add.action.long': 'Add a note',
        'add.close': 'Close editor',
        'empty.title': 'Nothing remembered yet.',
        'empty.text': 'Ask me to remember a preference or a decision, and it will be kept here for later sessions. You can also add a note yourself.',
        'loading': 'Loading memory\u2026',
        'retry': 'Retry',
        'filter.label': 'Filter notes',
        'filter.empty': 'No notes match "{query}".',
        'filter.clear': 'Clear filter',
        'note.updated': 'Updated {date}',
        'note.updated.title': 'Last updated {date}',
        'note.provenance.session': 'Session {id}',
        'note.provenance.page': 'Added on this page',
        'note.provenance.saved': 'Saved earlier',
        'note.label': '{kind} note: {text}',
        'note.edit.label': 'Edit note: {text}',
        'note.delete.label': 'Delete note: {text}',
        'kind.preference': 'Preference',
        'kind.fact': 'Fact',
        'kind.decision': 'Decision',
        'kind.lesson': 'Lesson',
        'action.edit': 'Edit',
        'action.delete': 'Delete',
        'action.cancel': 'Cancel',
        'action.save': 'Save changes',
        'action.deleting': 'Deleting\u2026',
        'action.saving': 'Saving\u2026',
        'confirm.delete': 'Delete this note?',
        'form.label': 'New note',
        'form.text.label': 'New note text',
        'form.placeholder': 'A preference, decision or fact worth keeping\u2026',
        'form.kind': 'Kind',
        'form.scope': 'Scope',
        'form.workspace': 'Workspace',
        'form.workspaces': 'Workspaces',
        'form.scope.global': 'Global',
        'form.scope.workspace': 'Workspace',
        'form.counter': '{count} / {max}',
        'form.edit.label': 'Edit note {id}',
        'form.edit.text': 'Note text',
        'date.unknown': 'Unknown date',
        'status.added': 'Note added: {text}',
        'status.saved': 'Note saved: {text}',
        'status.deleted': 'Note deleted: {text}',
        'status.duplicate': 'That note already exists. Nothing was added.',
        'error.load': 'The Memory page could not load its notes.',
        'error.save': 'The note could not be saved. Try again.',
        'error.delete': 'The note could not be deleted. Try again.',
        'error.empty': 'Write a note first.',
        'error.emptyEdit': 'A note cannot be empty.',
        'error.unreachable': 'Could not reach the Memory service. Check that the plugin is enabled and try again.',
        'error.http': 'The request failed (HTTP {status}).',
        'error.invalid': 'The request was rejected. Check the note and try again.',
        'error.notFound': 'That note no longer exists. Reload the page.',
        'error.conflict': 'That note already exists. Edit the existing note instead.',
        'error.limit': 'This scope is full. Delete a note before adding another.',
        'error.moveLimit': 'The destination scope is full. Delete a note there before moving this note.',
        'error.ownerOnly': 'The Memory page and its API are available only to the owner of this DSH Host.',
        'error.bodyTooLarge': 'The request is too large.',
        'error.storageError': 'Could not access the memory store. Try again.',
      }),
      zh: Object.freeze({
        'title': '记忆',
        'lede': '对你重要的事，以及我们的协作方式，会跨会话保留。只保留重要的笔记；较新的笔记会覆盖较旧的。发现错误请直接修正。',
        'count.one': '{count} 条笔记',
        'count.many': '{count} 条笔记',
        'count.filtered': '共 {total} 条，显示 {visible} 条',
        'count.filtered.one': '共 {total} 条，显示 {visible} 条',
        'group.global': '全局',
        'group.global.label': '全局笔记',
        'group.workspace.label': '工作区 {name} 的笔记',
        'add.action': '添加笔记',
        'add.action.long': '添加一条笔记',
        'add.close': '关闭编辑器',
        'empty.title': '还没有记住任何内容。',
        'empty.text': '让我记住一条偏好或决定，它就会保留在这里供之后的会话使用。你也可以自己添加笔记。',
        'loading': '正在加载记忆\u2026',
        'retry': '重试',
        'filter.label': '筛选笔记',
        'filter.empty': '没有与“{query}”匹配的笔记。',
        'filter.clear': '清除筛选',
        'note.updated': '更新于 {date}',
        'note.updated.title': '最后更新于 {date}',
        'note.provenance.session': '会话 {id}',
        'note.provenance.page': '在本页添加',
        'note.provenance.saved': '更早保存',
        'note.label': '{kind}笔记：{text}',
        'note.edit.label': '编辑笔记：{text}',
        'note.delete.label': '删除笔记：{text}',
        'kind.preference': '偏好',
        'kind.fact': '事实',
        'kind.decision': '决定',
        'kind.lesson': '经验',
        'action.edit': '编辑',
        'action.delete': '删除',
        'action.cancel': '取消',
        'action.save': '保存更改',
        'action.deleting': '正在删除\u2026',
        'action.saving': '正在保存\u2026',
        'confirm.delete': '删除这条笔记？',
        'form.label': '新笔记',
        'form.text.label': '新笔记正文',
        'form.placeholder': '值得保留的偏好、决定或事实\u2026',
        'form.kind': '类型',
        'form.scope': '范围',
        'form.workspace': '工作区',
        'form.workspaces': '工作区',
        'form.scope.global': '全局',
        'form.scope.workspace': '工作区',
        'form.counter': '{count} / {max}',
        'form.edit.label': '编辑笔记 {id}',
        'form.edit.text': '笔记正文',
        'date.unknown': '日期未知',
        'status.added': '已添加笔记：{text}',
        'status.saved': '已保存笔记：{text}',
        'status.deleted': '已删除笔记：{text}',
        'status.duplicate': '这条笔记已存在，没有添加任何内容。',
        'error.load': '记忆页面无法加载笔记。',
        'error.save': '无法保存笔记，请重试。',
        'error.delete': '无法删除笔记，请重试。',
        'error.empty': '请先写一条笔记。',
        'error.emptyEdit': '笔记不能为空。',
        'error.unreachable': '无法连接记忆服务。请确认插件已启用后重试。',
        'error.http': '请求失败（HTTP {status}）。',
        'error.invalid': '请求被拒绝。请检查笔记后重试。',
        'error.notFound': '该笔记已不存在。请重新加载页面。',
        'error.conflict': '这条笔记已存在。请改为编辑已有笔记。',
        'error.limit': '该范围已满。请先删除一条笔记再添加。',
        'error.moveLimit': '目标范围已满。请先删除目标范围中的一条笔记，再移动此笔记。',
        'error.ownerOnly': '记忆页面及其 API 仅对本 DSH 主机的所有者开放。',
        'error.bodyTooLarge': '请求内容过大。',
        'error.storageError': '无法访问记忆存储，请重试。',
      }),
      ja: Object.freeze({
        'title': 'メモリー',
        'lede': 'あなたにとって大切なことと、私たちの進め方をセッションをまたいで残します。残るのは重要なメモだけです。新しいメモが古いものを上書きします。間違いはその場で直してください。',
        'count.one': '{count} 件のメモ',
        'count.many': '{count} 件のメモ',
        'count.filtered': '{total} 件中 {visible} 件',
        'count.filtered.one': '{total} 件中 {visible} 件',
        'group.global': 'グローバル',
        'group.global.label': 'グローバルのメモ',
        'group.workspace.label': 'ワークスペース {name} のメモ',
        'add.action': 'メモを追加',
        'add.action.long': 'メモを追加する',
        'add.close': 'エディターを閉じる',
        'empty.title': 'まだ何も記録されていません。',
        'empty.text': '残しておきたい好みや決定を伝えてください。以降のセッションのためにここに残ります。自分でメモを追加することもできます。',
        'loading': 'メモリーを読み込み中\u2026',
        'retry': '再試行',
        'filter.label': 'メモを絞り込む',
        'filter.empty': '「{query}」に一致するメモはありません。',
        'filter.clear': '絞り込みを解除',
        'note.updated': '{date} に更新',
        'note.updated.title': '最終更新 {date}',
        'note.provenance.session': 'セッション {id}',
        'note.provenance.page': 'このページで追加',
        'note.provenance.saved': '以前に保存',
        'note.label': '{kind}のメモ: {text}',
        'note.edit.label': 'メモを編集: {text}',
        'note.delete.label': 'メモを削除: {text}',
        'kind.preference': '好み',
        'kind.fact': '事実',
        'kind.decision': '決定',
        'kind.lesson': '学び',
        'action.edit': '編集',
        'action.delete': '削除',
        'action.cancel': 'キャンセル',
        'action.save': '変更を保存',
        'action.deleting': '削除中\u2026',
        'action.saving': '保存中\u2026',
        'confirm.delete': 'このメモを削除しますか？',
        'form.label': '新しいメモ',
        'form.text.label': '新しいメモの本文',
        'form.placeholder': '残す価値のある好み、決定、事実\u2026',
        'form.kind': '種類',
        'form.scope': '範囲',
        'form.workspace': 'ワークスペース',
        'form.workspaces': 'ワークスペース',
        'form.scope.global': 'グローバル',
        'form.scope.workspace': 'ワークスペース',
        'form.counter': '{count} / {max}',
        'form.edit.label': 'メモ {id} を編集',
        'form.edit.text': 'メモの本文',
        'date.unknown': '日付不明',
        'status.added': 'メモを追加しました: {text}',
        'status.saved': 'メモを保存しました: {text}',
        'status.deleted': 'メモを削除しました: {text}',
        'status.duplicate': '同じメモがすでにあります。何も追加されませんでした。',
        'error.load': 'メモリーページがメモを読み込めませんでした。',
        'error.save': 'メモを保存できませんでした。もう一度お試しください。',
        'error.delete': 'メモを削除できませんでした。もう一度お試しください。',
        'error.empty': '先にメモを書いてください。',
        'error.emptyEdit': 'メモを空にはできません。',
        'error.unreachable': 'メモリーサービスに接続できませんでした。プラグインが有効か確認してもう一度お試しください。',
        'error.http': 'リクエストに失敗しました（HTTP {status}）。',
        'error.invalid': 'リクエストは拒否されました。メモを確認してもう一度お試しください。',
        'error.notFound': 'そのメモはすでにありません。ページを再読み込みしてください。',
        'error.conflict': '同じメモがすでにあります。既存のメモを編集してください。',
        'error.limit': 'この範囲は上限に達しています。追加する前にメモを削除してください。',
        'error.moveLimit': '移動先の範囲がいっぱいです。このメモを移動する前に、移動先のメモを削除してください。',
        'error.ownerOnly': 'メモリーページとその API は、この DSH ホストの所有者だけが利用できます。',
        'error.bodyTooLarge': 'リクエストが大きすぎます。',
        'error.storageError': 'メモリーストアにアクセスできませんでした。もう一度お試しください。',
      }),
      es: Object.freeze({
        'title': 'Memoria',
        'lede': 'Lo que te importa y cómo trabajamos, conservado entre sesiones. Solo se quedan las notas importantes; las nuevas sustituyen a las anteriores. Corrige lo que esté mal.',
        'count.one': '{count} nota',
        'count.many': '{count} notas',
        'count.filtered': '{visible} de {total} notas',
        'count.filtered.one': '{visible} de {total} nota',
        'group.global': 'Global',
        'group.global.label': 'Notas globales',
        'group.workspace.label': 'Notas del espacio de trabajo {name}',
        'add.action': 'Añadir nota',
        'add.action.long': 'Añadir una nota',
        'add.close': 'Cerrar editor',
        'empty.title': 'Todavía no hay nada guardado.',
        'empty.text': 'Pídeme que recuerde una preferencia o una decisión y se quedará aquí para próximas sesiones. También puedes añadir una nota tú mismo.',
        'loading': 'Cargando memoria\u2026',
        'retry': 'Reintentar',
        'filter.label': 'Filtrar notas',
        'filter.empty': 'Ninguna nota coincide con «{query}».',
        'filter.clear': 'Quitar filtro',
        'note.updated': 'Actualizada el {date}',
        'note.updated.title': 'Última actualización: {date}',
        'note.provenance.session': 'Sesión {id}',
        'note.provenance.page': 'Añadida en esta página',
        'note.provenance.saved': 'Guardada antes',
        'note.label': 'Nota de tipo {kind}: {text}',
        'note.edit.label': 'Editar nota: {text}',
        'note.delete.label': 'Eliminar nota: {text}',
        'kind.preference': 'Preferencia',
        'kind.fact': 'Dato',
        'kind.decision': 'Decisión',
        'kind.lesson': 'Lección',
        'action.edit': 'Editar',
        'action.delete': 'Eliminar',
        'action.cancel': 'Cancelar',
        'action.save': 'Guardar cambios',
        'action.deleting': 'Eliminando\u2026',
        'action.saving': 'Guardando\u2026',
        'confirm.delete': '¿Eliminar esta nota?',
        'form.label': 'Nueva nota',
        'form.text.label': 'Texto de la nueva nota',
        'form.placeholder': 'Una preferencia, decisión o dato que merezca conservarse\u2026',
        'form.kind': 'Tipo',
        'form.scope': 'Ámbito',
        'form.workspace': 'Espacio de trabajo',
        'form.workspaces': 'Espacios de trabajo',
        'form.scope.global': 'Global',
        'form.scope.workspace': 'Espacio de trabajo',
        'form.counter': '{count} / {max}',
        'form.edit.label': 'Editar nota {id}',
        'form.edit.text': 'Texto de la nota',
        'date.unknown': 'Fecha desconocida',
        'status.added': 'Nota añadida: {text}',
        'status.saved': 'Nota guardada: {text}',
        'status.deleted': 'Nota eliminada: {text}',
        'status.duplicate': 'Esa nota ya existe. No se añadió nada.',
        'error.load': 'La página de Memoria no pudo cargar sus notas.',
        'error.save': 'No se pudo guardar la nota. Inténtalo de nuevo.',
        'error.delete': 'No se pudo eliminar la nota. Inténtalo de nuevo.',
        'error.empty': 'Escribe una nota primero.',
        'error.emptyEdit': 'Una nota no puede estar vacía.',
        'error.unreachable': 'No se pudo contactar con el servicio de Memoria. Comprueba que el plugin esté activado e inténtalo de nuevo.',
        'error.http': 'La solicitud falló (HTTP {status}).',
        'error.invalid': 'La solicitud fue rechazada. Revisa la nota e inténtalo de nuevo.',
        'error.notFound': 'Esa nota ya no existe. Recarga la página.',
        'error.conflict': 'Esa nota ya existe. Edita la nota existente.',
        'error.limit': 'Este ámbito está lleno. Elimina una nota antes de añadir otra.',
        'error.moveLimit': 'El ámbito de destino está lleno. Elimina una nota allí antes de mover esta nota.',
        'error.ownerOnly': 'La página de Memoria y su API solo están disponibles para el propietario de este Host de DSH.',
        'error.bodyTooLarge': 'La solicitud es demasiado grande.',
        'error.storageError': 'No se pudo acceder al almacén de memoria. Inténtalo de nuevo.',
      }),
      fr: Object.freeze({
        'title': 'Mémoire',
        'lede': 'Ce qui compte pour vous et notre façon de travailler, conservé entre les sessions. Seules les notes importantes restent ; les plus récentes remplacent les plus anciennes. Corrigez ce qui est faux.',
        'count.one': '{count} note',
        'count.many': '{count} notes',
        'count.filtered': '{visible} sur {total} notes',
        'count.filtered.one': '{visible} sur {total} note',
        'group.global': 'Global',
        'group.global.label': 'Notes globales',
        'group.workspace.label': 'Notes de l’espace de travail {name}',
        'add.action': 'Ajouter',
        'add.action.long': 'Ajouter une note',
        'add.close': 'Fermer l’éditeur',
        'empty.title': 'Rien n’a encore été mémorisé.',
        'empty.text': 'Demandez-moi de retenir une préférence ou une décision : elle restera ici pour les prochaines sessions. Vous pouvez aussi ajouter une note vous-même.',
        'loading': 'Chargement de la mémoire\u2026',
        'retry': 'Réessayer',
        'filter.label': 'Filtrer les notes',
        'filter.empty': 'Aucune note ne correspond à « {query} ».',
        'filter.clear': 'Effacer le filtre',
        'note.updated': 'Mise à jour le {date}',
        'note.updated.title': 'Dernière mise à jour : {date}',
        'note.provenance.session': 'Session {id}',
        'note.provenance.page': 'Ajoutée sur cette page',
        'note.provenance.saved': 'Enregistrée plus tôt',
        'note.label': 'Note ({kind}) : {text}',
        'note.edit.label': 'Modifier la note : {text}',
        'note.delete.label': 'Supprimer la note : {text}',
        'kind.preference': 'Préférence',
        'kind.fact': 'Fait',
        'kind.decision': 'Décision',
        'kind.lesson': 'Leçon',
        'action.edit': 'Modifier',
        'action.delete': 'Supprimer',
        'action.cancel': 'Annuler',
        'action.save': 'Enregistrer les modifications',
        'action.deleting': 'Suppression\u2026',
        'action.saving': 'Enregistrement\u2026',
        'confirm.delete': 'Supprimer cette note ?',
        'form.label': 'Nouvelle note',
        'form.text.label': 'Texte de la nouvelle note',
        'form.placeholder': 'Une préférence, une décision ou un fait à retenir\u2026',
        'form.kind': 'Type',
        'form.scope': 'Portée',
        'form.workspace': 'Espace de travail',
        'form.workspaces': 'Espaces de travail',
        'form.scope.global': 'Global',
        'form.scope.workspace': 'Espace de travail',
        'form.counter': '{count} / {max}',
        'form.edit.label': 'Modifier la note {id}',
        'form.edit.text': 'Texte de la note',
        'date.unknown': 'Date inconnue',
        'status.added': 'Note ajoutée : {text}',
        'status.saved': 'Note enregistrée : {text}',
        'status.deleted': 'Note supprimée : {text}',
        'status.duplicate': 'Cette note existe déjà. Rien n’a été ajouté.',
        'error.load': 'La page Mémoire n’a pas pu charger ses notes.',
        'error.save': 'La note n’a pas pu être enregistrée. Réessayez.',
        'error.delete': 'La note n’a pas pu être supprimée. Réessayez.',
        'error.empty': 'Écrivez d’abord une note.',
        'error.emptyEdit': 'Une note ne peut pas être vide.',
        'error.unreachable': 'Impossible de joindre le service Mémoire. Vérifiez que le plugin est activé, puis réessayez.',
        'error.http': 'La requête a échoué (HTTP {status}).',
        'error.invalid': 'La requête a été refusée. Vérifiez la note, puis réessayez.',
        'error.notFound': 'Cette note n’existe plus. Rechargez la page.',
        'error.conflict': 'Cette note existe déjà. Modifiez la note existante.',
        'error.limit': 'Cette portée est pleine. Supprimez une note avant d’en ajouter une autre.',
        'error.moveLimit': 'La portée de destination est pleine. Supprimez-y une note avant de déplacer cette note.',
        'error.ownerOnly': 'La page Mémoire et son API ne sont accessibles qu’au propriétaire de cet hôte DSH.',
        'error.bodyTooLarge': 'La requête est trop volumineuse.',
        'error.storageError': 'Impossible d’accéder au stockage de la mémoire. Réessayez.',
      }),
      de: Object.freeze({
        'title': 'Gedächtnis',
        'lede': 'Was Ihnen wichtig ist und wie wir arbeiten, über Sitzungen hinweg bewahrt. Nur wichtige Notizen bleiben; neuere ersetzen ältere. Korrigieren Sie, was nicht stimmt.',
        'count.one': '{count} Notiz',
        'count.many': '{count} Notizen',
        'count.filtered': '{visible} von {total} Notizen',
        'count.filtered.one': '{visible} von {total} Notiz',
        'group.global': 'Global',
        'group.global.label': 'Globale Notizen',
        'group.workspace.label': 'Notizen im Arbeitsbereich {name}',
        'add.action': 'Notiz hinzufügen',
        'add.action.long': 'Eine Notiz hinzufügen',
        'add.close': 'Editor schließen',
        'empty.title': 'Noch nichts gemerkt.',
        'empty.text': 'Bitten Sie mich, eine Präferenz oder eine Entscheidung zu merken; sie bleibt für spätere Sitzungen hier. Sie können auch selbst eine Notiz hinzufügen.',
        'loading': 'Gedächtnis wird geladen\u2026',
        'retry': 'Erneut versuchen',
        'filter.label': 'Notizen filtern',
        'filter.empty': 'Keine Notiz passt zu „{query}“.',
        'filter.clear': 'Filter löschen',
        'note.updated': 'Aktualisiert am {date}',
        'note.updated.title': 'Zuletzt aktualisiert: {date}',
        'note.provenance.session': 'Sitzung {id}',
        'note.provenance.page': 'Auf dieser Seite hinzugefügt',
        'note.provenance.saved': 'Früher gespeichert',
        'note.label': 'Notiz ({kind}): {text}',
        'note.edit.label': 'Notiz bearbeiten: {text}',
        'note.delete.label': 'Notiz löschen: {text}',
        'kind.preference': 'Präferenz',
        'kind.fact': 'Fakt',
        'kind.decision': 'Entscheidung',
        'kind.lesson': 'Lektion',
        'action.edit': 'Bearbeiten',
        'action.delete': 'Löschen',
        'action.cancel': 'Abbrechen',
        'action.save': 'Änderungen speichern',
        'action.deleting': 'Wird gelöscht\u2026',
        'action.saving': 'Wird gespeichert\u2026',
        'confirm.delete': 'Diese Notiz löschen?',
        'form.label': 'Neue Notiz',
        'form.text.label': 'Text der neuen Notiz',
        'form.placeholder': 'Eine Präferenz, Entscheidung oder ein Fakt, der es wert ist\u2026',
        'form.kind': 'Art',
        'form.scope': 'Bereich',
        'form.workspace': 'Arbeitsbereich',
        'form.workspaces': 'Arbeitsbereiche',
        'form.scope.global': 'Global',
        'form.scope.workspace': 'Arbeitsbereich',
        'form.counter': '{count} / {max}',
        'form.edit.label': 'Notiz {id} bearbeiten',
        'form.edit.text': 'Notiztext',
        'date.unknown': 'Unbekanntes Datum',
        'status.added': 'Notiz hinzugefügt: {text}',
        'status.saved': 'Notiz gespeichert: {text}',
        'status.deleted': 'Notiz gelöscht: {text}',
        'status.duplicate': 'Diese Notiz existiert bereits. Es wurde nichts hinzugefügt.',
        'error.load': 'Die Gedächtnisseite konnte ihre Notizen nicht laden.',
        'error.save': 'Die Notiz konnte nicht gespeichert werden. Versuchen Sie es erneut.',
        'error.delete': 'Die Notiz konnte nicht gelöscht werden. Versuchen Sie es erneut.',
        'error.empty': 'Schreiben Sie zuerst eine Notiz.',
        'error.emptyEdit': 'Eine Notiz darf nicht leer sein.',
        'error.unreachable': 'Der Gedächtnisdienst ist nicht erreichbar. Prüfen Sie, ob das Plugin aktiviert ist, und versuchen Sie es erneut.',
        'error.http': 'Die Anfrage ist fehlgeschlagen (HTTP {status}).',
        'error.invalid': 'Die Anfrage wurde abgelehnt. Prüfen Sie die Notiz und versuchen Sie es erneut.',
        'error.notFound': 'Diese Notiz existiert nicht mehr. Laden Sie die Seite neu.',
        'error.conflict': 'Diese Notiz existiert bereits. Bearbeiten Sie stattdessen die vorhandene Notiz.',
        'error.limit': 'Dieser Bereich ist voll. Löschen Sie eine Notiz, bevor Sie eine neue hinzufügen.',
        'error.moveLimit': 'Der Zielbereich ist voll. Löschen Sie dort eine Notiz, bevor Sie diese Notiz verschieben.',
        'error.ownerOnly': 'Die Gedächtnisseite und ihre API sind nur für den Eigentümer dieses DSH-Hosts verfügbar.',
        'error.bodyTooLarge': 'Die Anfrage ist zu groß.',
        'error.storageError': 'Auf den Gedächtnisspeicher konnte nicht zugegriffen werden. Versuchen Sie es erneut.',
      }),
      ru: Object.freeze({
        'title': 'Память',
        'lede': 'То, что вам важно, и то, как мы работаем, сохраняется между сеансами. Остаются только важные заметки; новые заменяют старые. Исправляйте то, что неверно.',
        'count.one': 'Всего заметок: {count}',
        'count.many': 'Всего заметок: {count}',
        'count.filtered': 'Показано {visible} из {total}',
        'count.filtered.one': 'Показано {visible} из {total}',
        'group.global': 'Общие',
        'group.global.label': 'Общие заметки',
        'group.workspace.label': 'Заметки рабочей области {name}',
        'add.action': 'Добавить заметку',
        'add.action.long': 'Добавить заметку',
        'add.close': 'Закрыть редактор',
        'empty.title': 'Пока ничего не запомнено.',
        'empty.text': 'Попросите меня запомнить предпочтение или решение — оно останется здесь для следующих сеансов. Вы также можете добавить заметку сами.',
        'loading': 'Загрузка памяти\u2026',
        'retry': 'Повторить',
        'filter.label': 'Фильтр заметок',
        'filter.empty': 'Нет заметок, соответствующих «{query}».',
        'filter.clear': 'Сбросить фильтр',
        'note.updated': 'Обновлено {date}',
        'note.updated.title': 'Последнее обновление: {date}',
        'note.provenance.session': 'Сеанс {id}',
        'note.provenance.page': 'Добавлено на этой странице',
        'note.provenance.saved': 'Сохранено раньше',
        'note.label': 'Заметка ({kind}): {text}',
        'note.edit.label': 'Изменить заметку: {text}',
        'note.delete.label': 'Удалить заметку: {text}',
        'kind.preference': 'Предпочтение',
        'kind.fact': 'Факт',
        'kind.decision': 'Решение',
        'kind.lesson': 'Урок',
        'action.edit': 'Изменить',
        'action.delete': 'Удалить',
        'action.cancel': 'Отмена',
        'action.save': 'Сохранить изменения',
        'action.deleting': 'Удаление\u2026',
        'action.saving': 'Сохранение\u2026',
        'confirm.delete': 'Удалить эту заметку?',
        'form.label': 'Новая заметка',
        'form.text.label': 'Текст новой заметки',
        'form.placeholder': 'Предпочтение, решение или факт, которые стоит сохранить\u2026',
        'form.kind': 'Тип',
        'form.scope': 'Область',
        'form.workspace': 'Рабочая область',
        'form.workspaces': 'Рабочие области',
        'form.scope.global': 'Общая',
        'form.scope.workspace': 'Рабочая область',
        'form.counter': '{count} / {max}',
        'form.edit.label': 'Изменить заметку {id}',
        'form.edit.text': 'Текст заметки',
        'date.unknown': 'Дата неизвестна',
        'status.added': 'Заметка добавлена: {text}',
        'status.saved': 'Заметка сохранена: {text}',
        'status.deleted': 'Заметка удалена: {text}',
        'status.duplicate': 'Такая заметка уже есть. Ничего не добавлено.',
        'error.load': 'Страница памяти не смогла загрузить заметки.',
        'error.save': 'Не удалось сохранить заметку. Повторите попытку.',
        'error.delete': 'Не удалось удалить заметку. Повторите попытку.',
        'error.empty': 'Сначала напишите заметку.',
        'error.emptyEdit': 'Заметка не может быть пустой.',
        'error.unreachable': 'Не удалось связаться со службой памяти. Проверьте, что плагин включён, и повторите попытку.',
        'error.http': 'Запрос не выполнен (HTTP {status}).',
        'error.invalid': 'Запрос отклонён. Проверьте заметку и повторите попытку.',
        'error.notFound': 'Такой заметки больше нет. Перезагрузите страницу.',
        'error.conflict': 'Такая заметка уже есть. Измените существующую заметку.',
        'error.limit': 'Эта область заполнена. Удалите заметку, прежде чем добавлять новую.',
        'error.moveLimit': 'Целевая область заполнена. Удалите заметку в ней, прежде чем перемещать эту заметку.',
        'error.ownerOnly': 'Страница памяти и её API доступны только владельцу этого хоста DSH.',
        'error.bodyTooLarge': 'Запрос слишком большой.',
        'error.storageError': 'Не удалось получить доступ к хранилищу памяти. Повторите попытку.',
      }),
      pt: Object.freeze({
        'title': 'Memória',
        'lede': 'O que importa para você e como trabalhamos, mantido entre sessões. Só ficam as notas importantes; as mais novas substituem as antigas. Corrija o que estiver errado.',
        'count.one': '{count} nota',
        'count.many': '{count} notas',
        'count.filtered': '{visible} de {total} notas',
        'count.filtered.one': '{visible} de {total} nota',
        'group.global': 'Global',
        'group.global.label': 'Notas globais',
        'group.workspace.label': 'Notas do workspace {name}',
        'add.action': 'Adicionar nota',
        'add.action.long': 'Adicionar uma nota',
        'add.close': 'Fechar editor',
        'empty.title': 'Nada foi memorizado ainda.',
        'empty.text': 'Peça para eu lembrar de uma preferência ou decisão e ela ficará aqui para as próximas sessões. Você também pode adicionar uma nota.',
        'loading': 'Carregando memória\u2026',
        'retry': 'Tentar de novo',
        'filter.label': 'Filtrar notas',
        'filter.empty': 'Nenhuma nota corresponde a “{query}”.',
        'filter.clear': 'Limpar filtro',
        'note.updated': 'Atualizada em {date}',
        'note.updated.title': 'Última atualização: {date}',
        'note.provenance.session': 'Sessão {id}',
        'note.provenance.page': 'Adicionada nesta página',
        'note.provenance.saved': 'Salva antes',
        'note.label': 'Nota ({kind}): {text}',
        'note.edit.label': 'Editar nota: {text}',
        'note.delete.label': 'Excluir nota: {text}',
        'kind.preference': 'Preferência',
        'kind.fact': 'Fato',
        'kind.decision': 'Decisão',
        'kind.lesson': 'Lição',
        'action.edit': 'Editar',
        'action.delete': 'Excluir',
        'action.cancel': 'Cancelar',
        'action.save': 'Salvar alterações',
        'action.deleting': 'Excluindo\u2026',
        'action.saving': 'Salvando\u2026',
        'confirm.delete': 'Excluir esta nota?',
        'form.label': 'Nova nota',
        'form.text.label': 'Texto da nova nota',
        'form.placeholder': 'Uma preferência, decisão ou fato que vale guardar\u2026',
        'form.kind': 'Tipo',
        'form.scope': 'Escopo',
        'form.workspace': 'Workspace',
        'form.workspaces': 'Workspaces',
        'form.scope.global': 'Global',
        'form.scope.workspace': 'Workspace',
        'form.counter': '{count} / {max}',
        'form.edit.label': 'Editar nota {id}',
        'form.edit.text': 'Texto da nota',
        'date.unknown': 'Data desconhecida',
        'status.added': 'Nota adicionada: {text}',
        'status.saved': 'Nota salva: {text}',
        'status.deleted': 'Nota excluída: {text}',
        'status.duplicate': 'Essa nota já existe. Nada foi adicionado.',
        'error.load': 'A página Memória não conseguiu carregar as notas.',
        'error.save': 'Não foi possível salvar a nota. Tente novamente.',
        'error.delete': 'Não foi possível excluir a nota. Tente novamente.',
        'error.empty': 'Escreva uma nota primeiro.',
        'error.emptyEdit': 'Uma nota não pode ficar vazia.',
        'error.unreachable': 'Não foi possível falar com o serviço Memória. Verifique se o plugin está ativado e tente novamente.',
        'error.http': 'A requisição falhou (HTTP {status}).',
        'error.invalid': 'A requisição foi recusada. Verifique a nota e tente novamente.',
        'error.notFound': 'Essa nota não existe mais. Recarregue a página.',
        'error.conflict': 'Essa nota já existe. Edite a nota existente.',
        'error.limit': 'Este escopo está cheio. Exclua uma nota antes de adicionar outra.',
        'error.moveLimit': 'O escopo de destino está cheio. Exclua uma nota nele antes de mover esta nota.',
        'error.ownerOnly': 'A página Memória e sua API estão disponíveis apenas para o proprietário deste Host DSH.',
        'error.bodyTooLarge': 'A requisição é grande demais.',
        'error.storageError': 'Não foi possível acessar o armazenamento de memória. Tente novamente.',
      }),
    })

    /** Client locale service, when the host installed one. */
    let localeRuntime = null

    /** Fill `{name}` placeholders, leaving unknown names untouched. */
    function interpolate(template, params) {
      if (params === null || params === undefined) return template
      return template.replace(/\{(\w+)\}/g, (match, name) =>
        Object.prototype.hasOwnProperty.call(params, name) ? String(params[name]) : match)
    }

    /** English dictionary lookup used when no `t` seat is available. */
    function translateEnglish(key, params) {
      const template = MESSAGES[FALLBACK_LOCALE][key]
      return typeof template === 'string' ? interpolate(template, params) : key
    }

    /** Resolve the slot-provided translator, falling back to English. */
    function translatorOf(props) {
      return props !== null && typeof props === 'object' && typeof props.t === 'function'
        ? props.t
        : translateEnglish
    }

    /** Resolve one error into active-locale copy: dictionary key, then server text. */
    function errorMessage(error, t, fallbackKey) {
      if (typeof error === 'string') return error.length > 0 ? error : t(fallbackKey)
      if (error !== null && typeof error === 'object') {
        const key = typeof error.key === 'string' ? error.key : ERROR_KEYS[error.code]
        if (typeof key === 'string') return t(key, error.params ?? null)
        if (typeof error.message === 'string' && error.message.length > 0) return error.message
      }
      return t(fallbackKey)
    }

    /** Note counter for a total, honouring the singular form. */
    function noteCount(count, t) {
      return t(count === 1 ? 'count.one' : 'count.many', { count })
    }

    /** Active locale id from the DSH client locale service, empty when unavailable. */
    function activeLocaleTag() {
      const runtime = localeRuntime
      if (runtime === null) return ''
      try {
        const snapshot = typeof runtime.getSnapshot === 'function'
          ? runtime.getSnapshot()
          : typeof runtime.getLocale === 'function' ? runtime.getLocale() : null
        const active = snapshot === null || typeof snapshot !== 'object' ? null : snapshot.active
        return typeof active === 'string' ? active.trim() : ''
      } catch {
        return ''
      }
    }

    /** First usable browser language tag, empty when the browser exposes none. */
    function browserLocaleTag() {
      if (typeof navigator === 'undefined' || navigator === null) return ''
      const languages = Array.isArray(navigator.languages) ? navigator.languages : []
      for (const tag of [...languages, navigator.language]) {
        if (typeof tag === 'string' && tag.trim().length > 0) return tag.trim()
      }
      return ''
    }

    /**
     * Intl locale candidates in priority order: the active DSH locale, the
     * browser locale, then English. The browser time zone is left untouched.
     */
    function localeCandidates() {
      const candidates = []
      const active = activeLocaleTag()
      if (active.length > 0) candidates.push(active)
      const browser = browserLocaleTag()
      if (browser.length > 0 && browser !== active) candidates.push(browser)
      if (!candidates.includes(FALLBACK_LOCALE)) candidates.push(FALLBACK_LOCALE)
      return candidates
    }

    const DATE_OPTIONS = Object.freeze({ day: 'numeric', month: 'short', year: 'numeric' })
    const DATE_TIME_OPTIONS = Object.freeze({
      day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit',
    })
    const dateFormatters = new Map()

    /** Cached formatter for one tag; throws for a malformed tag. */
    function dateFormatter(tag, withTime) {
      const key = `${tag}\u0000${withTime ? 'date-time' : 'date'}`
      let formatter = dateFormatters.get(key)
      if (formatter === undefined) {
        formatter = new Intl.DateTimeFormat(tag, withTime ? DATE_TIME_OPTIONS : DATE_OPTIONS)
        dateFormatters.set(key, formatter)
      }
      return formatter
    }

    /** Format a timestamp, or null when it is not a representable date. */
    function formatDateValue(milliseconds, withTime) {
      const date = new Date(milliseconds)
      if (Number.isNaN(date.getTime())) return null
      for (const tag of localeCandidates()) {
        try {
          return dateFormatter(tag, withTime).format(date)
        } catch {
          // A malformed tag: try the next candidate.
        }
      }
      try {
        return new Intl.DateTimeFormat(undefined, withTime ? DATE_TIME_OPTIONS : DATE_OPTIONS).format(date)
      } catch {
        return withTime ? date.toISOString() : date.toISOString().slice(0, 10)
      }
    }

    function formatDate(milliseconds, t) {
      const formatted = formatDateValue(milliseconds, false)
      return formatted === null ? t('date.unknown') : formatted
    }

    function formatDateTime(milliseconds, t) {
      const formatted = formatDateValue(milliseconds, true)
      return formatted === null ? t('date.unknown') : formatted
    }

    function apiUrl(endpoint) {
      try {
        return new URL(`${API_BASE}/${endpoint}`, document.baseURI).toString()
      } catch {
        return `/${API_BASE}/${endpoint}`
      }
    }

    /** Build a transport failure carrying the code the page localizes. */
    function requestFailure(code, params) {
      const error = new Error('')
      error.code = code
      if (params !== undefined) error.params = params
      return error
    }

    async function apiRequest(endpoint, options = {}) {
      const headers = { Accept: 'application/json', ...(options.headers ?? {}) }
      if (options.body !== undefined) headers['Content-Type'] = 'application/json'
      let response
      try {
        response = await fetch(apiUrl(endpoint), { ...options, headers })
      } catch {
        throw requestFailure('unreachable')
      }
      let payload = null
      try {
        payload = await response.json()
      } catch {
        // Keep the status-based failure below when the body is not JSON.
      }
      if (!response.ok || !payload || payload.ok !== true) {
        const code = typeof payload?.error === 'string' ? payload.error : ''
        if (code.length > 0) {
          const error = new Error(typeof payload?.message === 'string' ? payload.message : '')
          error.code = code
          throw error
        }
        // A response without a stable code keeps whatever the server said.
        if (typeof payload?.message === 'string' && payload.message.length > 0) throw new Error(payload.message)
        throw requestFailure('http', { status: response.status })
      }
      return payload
    }

    function cleanText(value) {
      return String(value ?? '').replace(/\s+/g, ' ').trim()
    }

    function truncate(value, max = 56) {
      const text = cleanText(value)
      return text.length > max ? `${text.slice(0, max - 1)}\u2026` : text
    }

    function kindLabel(kind, t) {
      const key = KIND_KEYS[typeof kind === 'string' ? kind : '']
      return t(key ?? KIND_KEYS.fact)
    }

    function workspaceName(path) {
      if (typeof path !== 'string' || !path) return 'Workspace'
      const parts = path.split(/[\\/]+/).filter(Boolean)
      return parts.length > 0 ? parts[parts.length - 1] : path
    }

    function samePath(left, right) {
      if (typeof left !== 'string' || typeof right !== 'string') return false
      const a = left.trim().replace(/[\\/]+$/, '')
      const b = right.trim().replace(/[\\/]+$/, '')
      return a.length > 0 && (a === b || a.toLowerCase() === b.toLowerCase())
    }

    function entryWorkspaceIds(entry) {
      return Array.isArray(entry?.workspaceIds)
        ? entry.workspaceIds.filter((workspaceId) => typeof workspaceId === 'string' && workspaceId.trim().length > 0)
        : []
    }

    function entryWorkspaces(entry) {
      if (Array.isArray(entry?.workspaces)) {
        const paths = entry.workspaces.filter((path) => typeof path === 'string' && path.length > 0)
        if (paths.length > 0) return paths
      }
      return typeof entry?.workspace === 'string' && entry.workspace.length > 0 ? [entry.workspace] : []
    }

    function tokenKind(token) {
      return token.startsWith('id:') ? 'id' : 'path'
    }

    function tokenValue(token) {
      return token.slice(token.indexOf(':') + 1)
    }

    function choiceForToken(token, choices) {
      return choices.find((choice) => choice.token === token)
    }

    /** Build selectable workspace options from DSH 0.4 workspace ids and unresolved legacy paths. */
    function buildWorkspaceChoices(registeredWorkspaces, entries) {
      const choices = []
      const registeredPaths = []
      for (const workspace of registeredWorkspaces) {
        const workspaceId = typeof workspace?.workspaceId === 'string'
          ? workspace.workspaceId
          : typeof workspace?.id === 'string' ? workspace.id : ''
        if (workspaceId.length === 0) continue
        const token = `id:${workspaceId}`
        if (choices.some((choice) => choice.token === token)) continue
        const path = typeof workspace.path === 'string' ? workspace.path : ''
        if (path.length > 0) registeredPaths.push(path)
        const label = typeof workspace.title === 'string' && workspace.title.trim().length > 0
          ? workspace.title.trim()
          : workspaceName(path || workspaceId)
        choices.push({ token, kind: 'id', value: workspaceId, label, detail: path })
      }
      for (const entry of entries) {
        for (const path of entryWorkspaces(entry)) {
          if (registeredPaths.some((registered) => samePath(registered, path))) continue
          const token = `path:${path}`
          if (choices.some((choice) => choice.token === token)) continue
          choices.push({ token, kind: 'path', value: path, label: workspaceName(path), detail: path })
        }
      }
      return choices.sort((a, b) => a.label.localeCompare(b.label))
    }

    /** Prefer canonical workspace ids when a legacy path belongs to a registered workspace. */
    function normalizeEntryTokens(entry, choices) {
      if (entry?.scope === 'global') return []
      const ids = entryWorkspaceIds(entry)
      if (ids.length > 0) return ids.map((workspaceId) => `id:${workspaceId}`)
      return entryWorkspaces(entry).map((path) => {
        const match = choices.find((choice) => choice.kind === 'id' && choice.detail && samePath(choice.detail, path))
        return match ? match.token : `path:${path}`
      })
    }

    function workspacePayload(tokens) {
      const workspaceIds = tokens.filter((token) => tokenKind(token) === 'id').map(tokenValue)
      const workspaces = tokens.filter((token) => tokenKind(token) === 'path').map(tokenValue)
      if (workspaceIds.length > 0 && workspaces.length > 0) return { error: true }
      if (workspaceIds.length > 0) return { workspaceIds }
      return { workspaces }
    }

    function workspaceNames(tokens, choices) {
      return tokens.map((token) => {
        const choice = choiceForToken(token, choices)
        if (choice) return choice.label
        return tokenKind(token) === 'id' ? tokenValue(token) : workspaceName(tokenValue(token))
      }).join(', ')
    }

    function workspaceDetails(tokens, choices) {
      return tokens.map((token) => {
        const choice = choiceForToken(token, choices)
        if (choice) return choice.detail || choice.label
        return tokenValue(token)
      }).join(', ')
    }

    function sameWorkspaces(left, right) {
      return left.length === right.length && left.every((token) => right.includes(token))
    }

    function toggleWorkspaceToken(current, token, checked) {
      if (!checked) return current.filter((item) => item !== token)
      const family = tokenKind(token)
      const sameFamily = current.filter((item) => tokenKind(item) === family)
      return sameFamily.includes(token) ? sameFamily : [...sameFamily, token]
    }

    /** Scope and Workspace selectors shared by the Add note and Edit note forms. */
    function scopeWorkspaceFields({ t, scope, selected, choices, disabled, onScopeChange, onToggleWorkspace }) {
      if (choices.length === 0) return []
      const fields = [
        h('label', { className: 'dm-field' },
          h('span', null, t('form.scope')),
          h('select', {
            className: 'dm-select', value: scope, disabled,
            onChange: onScopeChange, 'aria-label': t('form.scope'),
          },
            h('option', { value: 'global' }, t('form.scope.global')),
            h('option', { value: 'workspace' }, t('form.scope.workspace')),
          ),
        ),
      ]
      if (scope === 'workspace') {
        fields.push(h('div', {
          className: 'dm-field dm-workspace-field',
          role: 'group',
          'aria-label': t('form.workspaces'),
        },
          h('span', null, t('form.workspaces')),
          h('div', { className: 'dm-workspace-choices' },
            choices.map((choice) => h('label', {
              key: choice.token,
              className: 'dm-workspace-option',
              title: choice.detail || choice.label,
            },
              h('input', {
                type: 'checkbox',
                value: choice.token,
                checked: selected.includes(choice.token),
                disabled,
                onChange: (event) => onToggleWorkspace(choice.token, event.target.checked),
              }),
              h('span', null, choice.label),
            )),
          ),
        ))
      }
      return fields
    }

    function groupEntries(entries, choices) {
      const groups = new Map()
      for (const entry of entries) {
        const workspaces = normalizeEntryTokens(entry, choices)
        const key = entry.scope === 'global'
          ? 'global'
          : `ws:${JSON.stringify([...workspaces].sort())}`
        let group = groups.get(key)
        if (group === undefined) {
          group = {
            key,
            scope: entry.scope,
            workspaces,
            items: [],
          }
          groups.set(key, group)
        }
        group.items.push(entry)
      }
      const out = [...groups.values()]
      for (const group of out) group.items.sort((a, b) => b.updatedAt - a.updatedAt || a.id.localeCompare(b.id))
      out.sort((a, b) => {
        if (a.scope !== b.scope) return a.scope === 'global' ? -1 : 1
        return workspaceNames(a.workspaces, choices).localeCompare(workspaceNames(b.workspaces, choices))
      })
      return out
    }

    function matchesFilter(entry, words, choices) {
      if (words.length === 0) return true
      const tokens = normalizeEntryTokens(entry, choices)
      const haystack = `${entry.text} ${entry.kind} ${entry.scope === 'global' ? 'global' : `${workspaceNames(tokens, choices)} ${workspaceDetails(tokens, choices)}`}`
        .toLowerCase()
      return words.every((word) => haystack.includes(word))
    }

    function provenance(entry, t) {
      const source = entry.source ?? {}
      if (typeof source.sessionId === 'string' && source.sessionId.length > 0) {
        return t('note.provenance.session', { id: source.sessionId.slice(0, 8) })
      }
      if (source.origin === 'ui') return t('note.provenance.page')
      return t('note.provenance.saved')
    }

    const CSS = `
.dm-page {
  --dm-serif: Georgia, 'Iowan Old Style', 'Palatino Linotype', 'Book Antiqua', serif;
  display: flex;
  flex-direction: column;
  width: 100%;
  height: 100%;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
  color: var(--dsw-alias-label-primary);
  background: var(--dsw-alias-bg-base);
  font-family: inherit;
  font-size: 14px;
  line-height: 1.5;
  -webkit-font-smoothing: antialiased;
}
.dm-page * { box-sizing: border-box; }
.dm-scroll { flex: 1; min-height: 0; overflow-y: auto; overflow-x: hidden; }
.dm-column { width: 100%; max-width: 840px; margin: 0 auto; padding: 44px 32px 88px; }
.dm-header {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 24px;
  padding-bottom: 22px;
  margin-bottom: 26px;
  border-bottom: 1px solid var(--dsw-alias-border-l1);
}
.dm-title {
  margin: 0 0 7px;
  font-family: var(--dm-serif);
  font-size: 32px;
  font-weight: 500;
  line-height: 1.08;
  letter-spacing: -0.015em;
}
.dm-lede { margin: 0; max-width: 530px; color: var(--dsw-alias-label-secondary); font-size: 13.5px; line-height: 1.55; }
.dm-side { display: flex; flex-direction: column; align-items: flex-end; gap: 10px; flex: none; }
.dm-count { color: var(--dsw-alias-label-secondary); font-size: 12px; font-variant-numeric: tabular-nums; }
.dm-page button { font-family: inherit; }
.dm-primary, .dm-secondary, .dm-action, .dm-filter, .dm-select, .dm-textarea, .dm-edit-text {
  font-family: inherit;
  color: var(--dsw-alias-label-primary);
}
.dm-primary {
  border: none;
  border-radius: 999px;
  padding: 8px 16px;
  background: var(--dsw-alias-button-info-fill);
  color: var(--dsw-alias-label-on-color);
  font-size: 13px;
  font-weight: 600;
  line-height: 1.3;
  cursor: pointer;
  transition: background-color .15s ease;
}
.dm-primary:hover:not(:disabled) { background: var(--dsw-alias-button-info-hover); }
.dm-primary:disabled { opacity: .45; cursor: default; }
.dm-primary.dm-small { padding: 6px 13px; font-size: 12.5px; }
.dm-secondary {
  border: 1px solid var(--dsw-alias-border-l1);
  border-radius: 999px;
  padding: 6px 12px;
  background: transparent;
  font-size: 12.5px;
  line-height: 1.3;
  cursor: pointer;
}
.dm-secondary:hover:not(:disabled) { background: var(--dsw-alias-interactive-bg-hover); }
.dm-secondary:disabled { opacity: .45; cursor: default; }
.dm-action {
  border: none;
  border-radius: 7px;
  padding: 4px 8px;
  background: transparent;
  color: var(--dsw-alias-label-secondary);
  font-size: 12.5px;
  line-height: 1.3;
  cursor: pointer;
  transition: color .15s ease, background-color .15s ease;
}
.dm-action:hover:not(:disabled) { color: var(--dsw-alias-label-primary); background: var(--dsw-alias-interactive-bg-hover); }
.dm-action:disabled { opacity: .45; cursor: default; }
.dm-danger-text { color: var(--dsw-alias-state-error-primary); }
.dm-danger-text:hover:not(:disabled) { color: var(--dsw-alias-state-error-primary); background: var(--dsw-alias-interactive-bg-hover); }
.dm-page button:focus-visible, .dm-page select:focus-visible, .dm-page input:focus-visible, .dm-page textarea:focus-visible {
  outline: 2px solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary));
  outline-offset: 2px;
}
.dm-toolbar { display: flex; align-items: center; gap: 10px; margin-bottom: 24px; }
.dm-filter {
  width: 100%;
  max-width: 310px;
  border: 1px solid var(--dsw-alias-border-l1);
  border-radius: 9px;
  padding: 7px 11px;
  background: var(--dsw-alias-bg-layer-1);
  font-size: 13px;
  line-height: 1.4;
}
.dm-filter::placeholder { color: var(--dsw-alias-label-secondary); }
.dm-composer {
  display: flex;
  flex-direction: column;
  gap: 11px;
  margin-bottom: 26px;
  padding: 15px 18px 13px;
  border: 1px solid var(--dsw-alias-border-l1);
  border-radius: 14px;
  background: var(--dsw-alias-bg-layer-1);
}
.dm-textarea, .dm-edit-text {
  width: 100%;
  border: none;
  padding: 0;
  background: transparent;
  font-family: var(--dm-serif);
  font-size: 17px;
  line-height: 1.55;
  resize: vertical;
}
.dm-textarea { min-height: 54px; max-height: 220px; }
.dm-textarea::placeholder { color: var(--dsw-alias-label-secondary); }
.dm-edit-text {
  min-height: 82px;
  max-height: 320px;
  border: 1px solid var(--dsw-alias-border-l1);
  border-radius: 10px;
  padding: 10px 12px;
  background: var(--dsw-alias-bg-base);
}
.dm-controls { display: flex; align-items: center; flex-wrap: wrap; gap: 9px 14px; }
.dm-field { display: flex; align-items: center; gap: 6px; color: var(--dsw-alias-label-secondary); font-size: 12px; white-space: nowrap; }
.dm-workspace-field { align-items: flex-start; flex-wrap: wrap; white-space: normal; }
.dm-workspace-choices { display: flex; flex-wrap: wrap; align-items: center; gap: 5px 12px; }
.dm-workspace-option {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  color: var(--dsw-alias-label-primary);
  font-size: 12.5px;
  line-height: 1.3;
  white-space: nowrap;
  cursor: pointer;
}
.dm-workspace-option input { margin: 0; accent-color: var(--dsw-alias-button-info-fill); }
.dm-select {
  max-width: 220px;
  border: 1px solid var(--dsw-alias-border-l1);
  border-radius: 8px;
  padding: 4px 6px;
  background: var(--dsw-alias-bg-layer-1);
  font-size: 12.5px;
  line-height: 1.3;
}
/* Native option rows are painted by the browser in a separate popup: a transparent
   select leaves that popup white while the rows inherit the theme's light text. */
.dm-select option {
  background: var(--dsw-alias-bg-layer-1);
  color: var(--dsw-alias-label-primary);
}
.dm-counter { margin-left: auto; color: var(--dsw-alias-label-secondary); font-size: 12px; font-variant-numeric: tabular-nums; white-space: nowrap; }
.dm-form-actions { display: flex; align-items: center; gap: 6px; flex: none; }
.dm-form-error { margin: 0; color: var(--dsw-alias-state-error-primary); font-size: 12.5px; line-height: 1.5; }
.dm-notice {
  margin: -8px 0 20px;
  padding: 8px 12px;
  border: 1px solid var(--dsw-alias-border-l1);
  border-radius: 9px;
  background: var(--dsw-alias-bg-layer-1);
  color: var(--dsw-alias-label-primary);
  font-size: 12.5px;
  line-height: 1.5;
}
.dm-notice:empty { display: none; }
.dm-groups { display: flex; flex-direction: column; gap: 36px; }
.dm-group-head {
  display: flex;
  align-items: baseline;
  gap: 12px;
  padding-bottom: 9px;
  border-bottom: 1px solid var(--dsw-alias-border-l1);
}
.dm-group-heading { display: flex; align-items: baseline; flex-wrap: wrap; gap: 4px 12px; min-width: 0; }
.dm-group-title { margin: 0; font-family: var(--dm-serif); font-size: 20px; font-weight: 500; line-height: 1.25; letter-spacing: -0.005em; }
.dm-group-path { margin: 0; max-width: 430px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--dsw-alias-label-secondary); font-size: 11.5px; }
.dm-group-count { margin-left: auto; flex: none; color: var(--dsw-alias-label-secondary); font-size: 12px; font-variant-numeric: tabular-nums; }
.dm-note { display: flex; align-items: flex-start; gap: 16px; padding: 16px 0 18px; border-bottom: 1px solid var(--dsw-alias-border-l1); }
.dm-group .dm-note:last-child { border-bottom: none; }
.dm-note-main { flex: 1; min-width: 0; }
.dm-note-text { margin: 0; font-family: var(--dm-serif); font-size: 17px; font-weight: 400; line-height: 1.58; letter-spacing: -0.003em; overflow-wrap: anywhere; }
.dm-note-meta { display: flex; flex-wrap: wrap; align-items: baseline; gap: 3px 8px; margin-top: 7px; color: var(--dsw-alias-label-secondary); font-size: 12px; line-height: 1.45; }
.dm-kind { font-weight: 600; }
.dm-meta-sep { color: var(--dsw-alias-label-secondary); opacity: .65; }
.dm-note-actions { display: flex; align-items: center; gap: 1px; flex: none; }
.dm-confirm-actions { display: flex; flex-direction: column; align-items: flex-end; gap: 6px; flex: none; max-width: 190px; }
.dm-confirm-text { color: var(--dsw-alias-label-secondary); font-size: 12px; line-height: 1.4; text-align: right; }
.dm-confirm-buttons { display: flex; align-items: center; gap: 4px; }
.dm-confirm-buttons .dm-secondary { padding: 4px 10px; font-size: 12px; }
.dm-confirm-error { margin: 4px 0 0; color: var(--dsw-alias-state-error-primary); font-size: 12px; text-align: right; }
.dm-edit-row { padding: 16px 0 18px; border-bottom: 1px solid var(--dsw-alias-border-l1); }
.dm-group .dm-edit-row:last-child { border-bottom: none; }
.dm-edit-row .dm-controls { margin-top: 10px; }
.dm-empty { display: flex; flex-direction: column; align-items: center; text-align: center; padding: 68px 24px 52px; }
.dm-empty-glyph { width: 50px; height: 50px; margin-bottom: 20px; color: var(--dsw-alias-label-secondary); }
.dm-empty-title { margin: 0 0 8px; font-family: var(--dm-serif); font-size: 24px; font-weight: 500; letter-spacing: -0.01em; }
.dm-empty-text { margin: 0 0 20px; max-width: 430px; color: var(--dsw-alias-label-secondary); font-size: 14px; line-height: 1.6; }
.dm-loading { padding: 72px 24px; text-align: center; color: var(--dsw-alias-label-secondary); font-size: 14px; }
.dm-filter-empty { display: flex; flex-direction: column; align-items: center; gap: 10px; padding: 44px 16px 30px; text-align: center; color: var(--dsw-alias-label-secondary); font-size: 14px; }
.dm-filter-empty p { margin: 0; }
.dm-load-error { display: flex; flex-direction: column; align-items: flex-start; gap: 12px; padding: 12px 16px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 12px; background: var(--dsw-alias-bg-layer-1); }
.dm-load-error p { margin: 0; color: var(--dsw-alias-label-primary); font-size: 13.5px; }
.dm-sr { position: absolute; width: 1px; height: 1px; margin: -1px; padding: 0; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; border: 0; }
@media (max-width: 640px) {
  .dm-column { padding: 28px 20px 64px; }
  .dm-header { flex-direction: column; align-items: flex-start; gap: 16px; }
  .dm-title { font-size: 28px; }
  .dm-side { flex-direction: row; align-items: center; justify-content: space-between; width: 100%; }
  .dm-note { flex-wrap: wrap; }
  .dm-note-actions { margin-left: auto; }
  .dm-confirm-actions { max-width: none; align-items: flex-start; width: 100%; }
  .dm-confirm-text { text-align: left; }
  .dm-group-path { max-width: 100%; }
  .dm-counter { margin-left: 0; }
}
@media (prefers-reduced-motion: reduce) {
  .dm-page * { transition: none !important; animation: none !important; }
}
@media (pointer: coarse) {
  .dm-action { min-height: 40px; padding: 8px 10px; }
  .dm-primary, .dm-secondary { min-height: 40px; }
  .dm-select { min-height: 36px; }
  .dm-filter { min-height: 40px; }
  .dm-confirm-buttons .dm-secondary { min-height: 36px; }
}
`

    function MemoryIcon({ size = 18, strokeWidth = 1.8, className }) {
      return h('svg', {
        width: size,
        height: size,
        viewBox: '0 0 24 24',
        fill: 'none',
        stroke: 'currentColor',
        strokeWidth,
        strokeLinecap: 'round',
        strokeLinejoin: 'round',
        'aria-hidden': true,
        ...(className ? { className } : {}),
      },
        h('path', { d: 'M6.5 3.6h11a1.9 1.9 0 0 1 1.9 1.9v15.4L12 16.55 4.6 20.9V5.5a1.9 1.9 0 0 1 1.9-1.9Z' }),
        h('path', { d: 'M12 7.1c.3 1.75 1.25 2.7 3 3-1.75.3-2.7 1.25-3 3-.3-1.75-1.25-2.7-3-3 1.75-.3 2.7-1.25 3-3Z' }),
      )
    }

    function LoadError({ t, message, onRetry }) {
      return h('div', { className: 'dm-load-error', role: 'alert' },
        h('p', null, message || t('error.load')),
        h('button', { type: 'button', className: 'dm-secondary', onClick: onRetry }, t('retry')),
      )
    }

    function AddNote({ t, limits, workspaces, onSaved, onCancel }) {
      const maxChars = limits?.maxTextChars ?? DEFAULT_LIMITS.maxTextChars
      const [text, setText] = useState('')
      const [kind, setKind] = useState('fact')
      const [scope, setScope] = useState('global')
      const [selectedWorkspaces, setSelectedWorkspaces] = useState(() => workspaces.length > 0 ? [workspaces[0].token] : [])
      const [saving, setSaving] = useState(false)
      const [error, setError] = useState(null)
      const areaRef = useRef(null)

      useEffect(() => {
        if (areaRef.current !== null) areaRef.current.focus()
      }, [])

      const onScopeChange = useCallback((event) => {
        const next = event.target.value === 'workspace' ? 'workspace' : 'global'
        setScope(next)
        if (next === 'workspace') {
          setSelectedWorkspaces((current) => current.length > 0 || workspaces.length === 0
            ? current
            : [workspaces[0].token])
        }
      }, [workspaces])

      const toggleWorkspace = useCallback((token, checked) => {
        setSelectedWorkspaces((current) => toggleWorkspaceToken(current, token, checked))
      }, [])

      const submit = useCallback(async (event) => {
        if (event) event.preventDefault()
        if (saving) return
        const cleaned = cleanText(text)
        if (!cleaned) {
          setError({ key: 'error.empty' })
          return
        }
        const target = workspacePayload(selectedWorkspaces)
        if (scope === 'workspace' && (selectedWorkspaces.length === 0 || target.error)) {
          setError({ key: 'error.invalid' })
          return
        }
        setSaving(true)
        setError(null)
        try {
          const payload = await apiRequest('entries', {
            method: 'POST',
            body: JSON.stringify({
              text,
              kind,
              scope,
              ...(scope === 'workspace' ? target : {}),
            }),
          })
          onSaved(payload)
        } catch (requestError) {
          setError(requestError)
          setSaving(false)
        }
      }, [kind, onSaved, saving, scope, selectedWorkspaces, text])

      const onKeyDown = useCallback((event) => {
        if (event.key === 'Escape' && !saving) {
          event.preventDefault()
          onCancel()
        }
      }, [onCancel, saving])

      return h('form', { className: 'dm-composer', onSubmit: submit, onKeyDown, 'aria-label': t('form.label') },
        h('textarea', {
          ref: areaRef,
          className: 'dm-textarea',
          value: text,
          onChange: (event) => setText(event.target.value),
          placeholder: t('form.placeholder'),
          'aria-label': t('form.text.label'),
          'aria-describedby': 'dm-add-count',
          autoComplete: 'off',
          name: 'text',
          rows: 2,
          maxLength: maxChars,
          disabled: saving,
          spellCheck: true,
        }),
        h('div', { className: 'dm-controls' },
          h('label', { className: 'dm-field' },
            h('span', null, t('form.kind')),
            h('select', {
              className: 'dm-select', value: kind, disabled: saving,
              onChange: (event) => setKind(event.target.value), 'aria-label': t('form.kind'),
            }, KINDS.map((value) => h('option', { key: value, value }, kindLabel(value, t)))),
          ),
          ...scopeWorkspaceFields({
            t, scope, selected: selectedWorkspaces, choices: workspaces, disabled: saving,
            onScopeChange,
            onToggleWorkspace: toggleWorkspace,
          }),
          h('span', { id: 'dm-add-count', className: 'dm-counter' }, t('form.counter', { count: text.length, max: maxChars })),
          h('div', { className: 'dm-form-actions' },
            h('button', { type: 'button', className: 'dm-secondary', onClick: onCancel, disabled: saving }, t('action.cancel')),
            h('button', {
              type: 'submit', className: 'dm-primary dm-small',
              disabled: saving || cleanText(text).length === 0 || (scope === 'workspace' && selectedWorkspaces.length === 0),
            }, saving ? t('action.saving') : t('add.action')),
          ),
        ),
        error !== null ? h('p', { className: 'dm-form-error', role: 'alert' }, errorMessage(error, t, 'error.save')) : null,
      )
    }

    function EditNote({ t, entry, limits, workspaces = [], onSaved, onCancel }) {
      const maxChars = limits?.maxTextChars ?? DEFAULT_LIMITS.maxTextChars
      const initialScope = entry.scope === 'workspace' ? 'workspace' : 'global'
      const initialWorkspaces = useMemo(() => normalizeEntryTokens(entry, workspaces), [entry, workspaces])
      const [text, setText] = useState(entry.text)
      const [kind, setKind] = useState(entry.kind)
      const [scope, setScope] = useState(initialScope)
      const [selectedWorkspaces, setSelectedWorkspaces] = useState(() => initialWorkspaces.length > 0
        ? initialWorkspaces
        : workspaces.length > 0 ? [workspaces[0].token] : [])
      const [saving, setSaving] = useState(false)
      const [error, setError] = useState(null)
      const areaRef = useRef(null)

      const choices = workspaces

      useEffect(() => {
        if (areaRef.current !== null) areaRef.current.focus()
      }, [])

      const onScopeChange = useCallback((event) => {
        const next = event.target.value === 'workspace' ? 'workspace' : 'global'
        setScope(next)
        if (next === 'workspace' && selectedWorkspaces.length === 0 && choices.length > 0) {
          setSelectedWorkspaces([choices[0].token])
        }
      }, [choices, selectedWorkspaces])

      const toggleWorkspace = useCallback((token, checked) => {
        setSelectedWorkspaces((current) => toggleWorkspaceToken(current, token, checked))
      }, [])

      const scopeChanged = scope !== initialScope
      const workspacesChanged = scope === 'workspace' && !sameWorkspaces(selectedWorkspaces, initialWorkspaces)
      const unchanged = cleanText(text) === entry.text && kind === entry.kind && !scopeChanged && !workspacesChanged
      const missingWorkspace = scope === 'workspace' && selectedWorkspaces.length === 0

      const submit = useCallback(async (event) => {
        if (event) event.preventDefault()
        if (saving || unchanged) return
        if (!cleanText(text)) {
          setError({ key: 'error.emptyEdit' })
          return
        }
        const target = workspacePayload(selectedWorkspaces)
        if (scope === 'workspace' && (selectedWorkspaces.length === 0 || target.error)) {
          setError({ key: 'error.invalid' })
          return
        }
        setSaving(true)
        setError(null)
        try {
          const payload = await apiRequest(`entries/${encodeURIComponent(entry.id)}`, {
            method: 'PATCH',
            body: JSON.stringify({
              text,
              kind,
              scope,
              ...(scope === 'workspace' ? target : {}),
            }),
          })
          onSaved(payload)
        } catch (requestError) {
          setError(requestError?.code === 'limit' ? { key: 'error.moveLimit' } : requestError)
          setSaving(false)
        }
      }, [entry.id, kind, onSaved, saving, scope, selectedWorkspaces, text, unchanged])

      const onKeyDown = useCallback((event) => {
        if (event.key === 'Escape' && !saving) {
          event.preventDefault()
          onCancel()
        }
      }, [onCancel, saving])

      return h('form', { className: 'dm-edit-row', onSubmit: submit, onKeyDown, 'aria-label': t('form.edit.label', { id: entry.id }) },
        h('textarea', {
          ref: areaRef,
          className: 'dm-edit-text',
          value: text,
          onChange: (event) => setText(event.target.value),
          'aria-label': t('form.edit.text'),
          'aria-describedby': `dm-edit-count-${entry.id}`,
          autoComplete: 'off',
          name: 'text',
          rows: 3,
          maxLength: maxChars,
          disabled: saving,
        }),
        h('div', { className: 'dm-controls' },
          h('label', { className: 'dm-field' },
            h('span', null, t('form.kind')),
            h('select', {
              className: 'dm-select', value: kind, disabled: saving,
              onChange: (event) => setKind(event.target.value), 'aria-label': t('form.kind'),
            }, KINDS.map((value) => h('option', { key: value, value }, kindLabel(value, t)))),
          ),
          ...scopeWorkspaceFields({
            t, scope, selected: selectedWorkspaces, choices, disabled: saving,
            onScopeChange,
            onToggleWorkspace: toggleWorkspace,
          }),
          h('span', { id: `dm-edit-count-${entry.id}`, className: 'dm-counter' }, t('form.counter', { count: text.length, max: maxChars })),
          h('div', { className: 'dm-form-actions' },
            h('button', { type: 'button', className: 'dm-secondary', onClick: onCancel, disabled: saving }, t('action.cancel')),
            h('button', {
              type: 'submit', className: 'dm-primary dm-small',
              disabled: saving || unchanged || missingWorkspace || cleanText(text).length === 0,
            }, saving ? t('action.saving') : t('action.save')),
          ),
        ),
        error !== null ? h('p', { className: 'dm-form-error', role: 'alert' }, errorMessage(error, t, 'error.save')) : null,
      )
    }

    function NoteRow({ t, entry, editing, confirming, busy, error, limits, workspaces = [], onEdit, onSaved, onCancelEdit, onAskDelete, onCancelDelete, onConfirmDelete, onRegisterEditButton }) {
      const cancelDeleteRef = useRef(null)
      useEffect(() => {
        if (confirming && cancelDeleteRef.current !== null) cancelDeleteRef.current.focus()
      }, [confirming])
      if (editing) {
        return h(EditNote, { t, entry, limits, workspaces, onSaved, onCancel: () => onCancelEdit(entry.id) })
      }
      const text = entry.text
      const label = truncate(text, 56)
      return h('article', { className: 'dm-note', 'aria-label': t('note.label', { kind: kindLabel(entry.kind, t), text: truncate(text, 80) }) },
        h('div', { className: 'dm-note-main' },
          h('p', { className: 'dm-note-text' }, text),
          h('div', { className: 'dm-note-meta' },
            h('span', { className: 'dm-kind' }, kindLabel(entry.kind, t)),
            h('span', { className: 'dm-meta-sep', 'aria-hidden': true }, '\u00B7'),
            h('span', null, provenance(entry, t)),
            h('span', { className: 'dm-meta-sep', 'aria-hidden': true }, '\u00B7'),
            h('span', { title: t('note.updated.title', { date: formatDateTime(entry.updatedAt, t) }) }, t('note.updated', { date: formatDate(entry.updatedAt, t) })),
          ),
        ),
        confirming
          ? h('div', {
              className: 'dm-confirm-actions',
              onKeyDown: (event) => {
                if (event.key === 'Escape' && !busy) {
                  event.preventDefault()
                  onCancelDelete(entry.id)
                }
              },
            },
              h('span', { className: 'dm-confirm-text' }, t('confirm.delete')),
              h('div', { className: 'dm-confirm-buttons' },
                h('button', {
                  type: 'button', className: 'dm-secondary dm-danger-text',
                  disabled: busy, onClick: () => onConfirmDelete(entry),
                  'aria-label': t('note.delete.label', { text: label }),
                }, busy ? t('action.deleting') : t('action.delete')),
                h('button', {
                  ref: cancelDeleteRef, type: 'button', className: 'dm-action',
                  onClick: () => onCancelDelete(entry.id), disabled: busy,
                }, t('action.cancel')),
              ),
              error ? h('p', { className: 'dm-confirm-error', role: 'alert' }, errorMessage(error, t, 'error.delete')) : null,
            )
          : h('div', { className: 'dm-note-actions' },
              h('button', {
                ref: (node) => onRegisterEditButton(entry.id, node),
                type: 'button', className: 'dm-action', onClick: () => onEdit(entry.id),
                'aria-label': t('note.edit.label', { text: label }),
              }, t('action.edit')),
              h('button', {
                type: 'button', className: 'dm-action', onClick: () => onAskDelete(entry.id),
                'aria-label': t('note.delete.label', { text: label }),
              }, t('action.delete')),
            ),
      )
    }

    function MemoryPage(props) {
      const t = translatorOf(props)
      const useRegisteredWorkspaces = typeof props.useWorkspaces === 'function'
        ? props.useWorkspaces
        : noWorkspaces
      const registeredWorkspaces = useRegisteredWorkspaces(selectWorkspaceItems)
      const [entries, setEntries] = useState([])
      const [limits, setLimits] = useState(DEFAULT_LIMITS)
      const [loading, setLoading] = useState(true)
      const [loadError, setLoadError] = useState(null)
      const [adding, setAdding] = useState(false)
      const [editingId, setEditingId] = useState(null)
      const [confirmId, setConfirmId] = useState(null)
      const [deleting, setDeleting] = useState(false)
      const [deleteError, setDeleteError] = useState(null)
      const [filter, setFilter] = useState('')
      const [announcement, setAnnouncement] = useState('')
      const filterRef = useRef(null)
      const aliveRef = useRef(true)
      const addButtonRef = useRef(null)
      const editButtonRefs = useRef(new Map())

      const focusSoon = (getNode) => {
        if (typeof window === 'undefined') return
        const run = () => {
          const node = getNode()
          if (node && typeof node.focus === 'function') node.focus()
        }
        if (typeof window.requestAnimationFrame === 'function') window.requestAnimationFrame(run)
        else setTimeout(run, 0)
      }

      const registerEditButton = useCallback((id, node) => {
        if (node) editButtonRefs.current.set(id, node)
        else editButtonRefs.current.delete(id)
      }, [])

      useEffect(() => {
        aliveRef.current = true
        return () => { aliveRef.current = false }
      }, [])

      const load = useCallback(async () => {
        setLoading(true)
        setLoadError(null)
        try {
          const payload = await apiRequest('entries')
          if (!aliveRef.current) return
          setEntries(Array.isArray(payload.entries) ? payload.entries : [])
          if (payload.limits && Number.isInteger(payload.limits.maxTextChars)) setLimits(payload.limits)
        } catch (error) {
          if (aliveRef.current) setLoadError(error)
        } finally {
          if (aliveRef.current) setLoading(false)
        }
      }, [])

      useEffect(() => { void load() }, [load])

      const workspaces = useMemo(() => buildWorkspaceChoices(registeredWorkspaces, entries), [entries, registeredWorkspaces])

      const activeWords = useMemo(() => filter.toLowerCase().split(/\s+/).filter(Boolean), [filter])

      const visibleEntries = useMemo(() => entries.filter((entry) => matchesFilter(entry, activeWords, workspaces)), [entries, activeWords, workspaces])
      const groups = useMemo(() => groupEntries(visibleEntries, workspaces), [visibleEntries, workspaces])

      const announce = useCallback((message) => {
        setAnnouncement('')
        if (typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function') {
          window.requestAnimationFrame(() => setAnnouncement(message))
        } else {
          setAnnouncement(message)
        }
      }, [])

      useEffect(() => {
        if (!announcement) return undefined
        const timer = setTimeout(() => setAnnouncement(''), 6000)
        return () => clearTimeout(timer)
      }, [announcement])

      const handleSaved = useCallback((payload, mode) => {
        const entry = payload?.entry
        if (!entry) return
        setEntries((current) => current.some((item) => item.id === entry.id)
          ? current.map((item) => item.id === entry.id ? entry : item)
          : [entry, ...current])
        setAdding(false)
        setEditingId(null)
        setConfirmId(null)
        setDeleteError(null)
        setFilter('')
        announce(payload.duplicate
          ? t('status.duplicate')
          : t(mode === 'edit' ? 'status.saved' : 'status.added', { text: truncate(entry.text) }))
        if (mode === 'edit') focusSoon(() => editButtonRefs.current.get(entry.id))
        else focusSoon(() => addButtonRef.current)
      }, [announce, t])

      const onAddSaved = useCallback((payload) => handleSaved(payload, 'add'), [handleSaved])
      const onEditSaved = useCallback((payload) => handleSaved(payload, 'edit'), [handleSaved])

      const startAdd = useCallback(() => {
        setAdding(true)
        setConfirmId(null)
        setDeleteError(null)
      }, [])

      const cancelAdd = useCallback(() => {
        setAdding(false)
        focusSoon(() => addButtonRef.current)
      }, [])

      const startEdit = useCallback((id) => {
        setEditingId(id)
        setConfirmId(null)
        setDeleteError(null)
      }, [])

      const cancelEdit = useCallback((id) => {
        setEditingId(null)
        focusSoon(() => editButtonRefs.current.get(id))
      }, [])

      const askDelete = useCallback((id) => {
        setConfirmId(id)
        setEditingId(null)
        setDeleteError(null)
      }, [])

      const cancelDelete = useCallback((id) => {
        setConfirmId(null)
        setDeleteError(null)
        focusSoon(() => editButtonRefs.current.get(id))
      }, [])

      const confirmDelete = useCallback(async (entry) => {
        if (deleting) return
        setDeleting(true)
        setDeleteError(null)
        try {
          await apiRequest(`entries/${encodeURIComponent(entry.id)}`, { method: 'DELETE' })
          setEntries((current) => current.filter((item) => item.id !== entry.id))
          setConfirmId(null)
          announce(t('status.deleted', { text: truncate(entry.text) }))
          focusSoon(() => editButtonRefs.current.values().next().value ?? addButtonRef.current)
        } catch (error) {
          setDeleteError(error)
        } finally {
          setDeleting(false)
        }
      }, [announce, deleting, t])

      const clearFilter = useCallback(() => {
        setFilter('')
        if (filterRef.current !== null) filterRef.current.focus()
      }, [])

      const count = entries.length
      const showSide = !loading && !loadError
      const filterActive = activeWords.length > 0
      const countLabel = filterActive
        ? t(count === 1 ? 'count.filtered.one' : 'count.filtered', { visible: visibleEntries.length, total: count })
        : noteCount(count, t)

      let content
      if (loading && entries.length === 0) {
        content = h('div', { className: 'dm-loading', role: 'status' }, t('loading'))
      } else if (loadError && entries.length === 0) {
        content = h(LoadError, { t, message: errorMessage(loadError, t, 'error.load'), onRetry: () => { void load() } })
      } else if (entries.length === 0) {
        content = h('div', { className: 'dm-empty' },
          h(MemoryIcon, { size: 50, strokeWidth: 1.3, className: 'dm-empty-glyph' }),
          h('h2', { className: 'dm-empty-title' }, t('empty.title')),
          h('p', { className: 'dm-empty-text' }, t('empty.text')),
          adding ? null : h('button', { type: 'button', className: 'dm-primary dm-small', onClick: startAdd }, t('add.action.long')),
        )
      } else if (groups.length === 0) {
        content = h('div', { className: 'dm-filter-empty', role: 'status' },
          h('p', null, t('filter.empty', { query: filter.trim() })),
          h('button', { type: 'button', className: 'dm-secondary', onClick: clearFilter }, t('filter.clear')),
        )
      } else {
        content = h('div', { className: 'dm-groups' },
          groups.map((group) => h('section', {
            key: group.key,
            className: 'dm-group',
            'aria-label': group.scope === 'global'
              ? t('group.global.label')
              : t('group.workspace.label', { name: workspaceNames(group.workspaces, workspaces) }),
          },
            h('div', { className: 'dm-group-head' },
              h('div', { className: 'dm-group-heading' },
                h('h2', { className: 'dm-group-title' }, group.scope === 'global' ? t('group.global') : workspaceNames(group.workspaces, workspaces)),
                group.scope === 'workspace' ? h('p', { className: 'dm-group-path', title: workspaceDetails(group.workspaces, workspaces) }, workspaceDetails(group.workspaces, workspaces)) : null,
              ),
              h('span', { className: 'dm-group-count' }, noteCount(group.items.length, t)),
            ),
            group.items.map((entry) => h(NoteRow, {
              key: entry.id,
              t,
              entry,
              limits,
              workspaces,
              editing: editingId === entry.id,
              confirming: confirmId === entry.id,
              busy: deleting,
              error: confirmId === entry.id ? deleteError : '',
              onEdit: startEdit,
              onSaved: onEditSaved,
              onCancelEdit: cancelEdit,
              onAskDelete: askDelete,
              onCancelDelete: cancelDelete,
              onConfirmDelete: confirmDelete,
              onRegisterEditButton: registerEditButton,
            })),
          )),
        )
      }

      return h('section', { className: 'dm-page', 'aria-label': t('title') },
        h('style', null, CSS),
        h('div', { className: 'dm-scroll' },
          h('div', { className: 'dm-column' },
            h('header', { className: 'dm-header' },
              h('div', null,
                h('h1', { className: 'dm-title' }, t('title')),
                h('p', { className: 'dm-lede' }, t('lede')),
              ),
              showSide
                ? h('div', { className: 'dm-side' },
                    h('span', { className: 'dm-count' }, countLabel),
                    h('button', {
                      ref: addButtonRef,
                      type: 'button', className: 'dm-primary',
                      onClick: adding ? cancelAdd : startAdd,
                      'aria-expanded': adding,
                    }, adding ? t('add.close') : t('add.action')),
                  )
                : null,
            ),
            h('p', { className: 'dm-notice', role: 'status', 'aria-live': 'polite' }, announcement),
            !loading && !loadError && adding ? h(AddNote, { t, limits, workspaces, onSaved: onAddSaved, onCancel: cancelAdd }) : null,
            !loading && !loadError && entries.length > 0 ? h('div', { className: 'dm-toolbar' },
              h('input', {
                ref: filterRef,
                className: 'dm-filter',
                type: 'search',
                value: filter,
                onChange: (event) => setFilter(event.target.value),
                placeholder: t('filter.label'),
                'aria-label': t('filter.label'),
                spellCheck: false,
              }),
            ) : null,
            content,
          ),
        ),
      )
    }

    return {
      inject: ['slots', 'locale'],
      apply(ctx) {
        const locale = ctx.locale ?? null
        if (locale !== null && typeof locale.register === 'function') {
          localeRuntime = locale
          ctx.effect(() => locale.register(LOCALE_NS, MESSAGES), 'dsh-memory: locale dictionaries')
        }
        const localize = locale !== null && typeof locale.bind === 'function'
        const t = localize ? locale.bind(LOCALE_NS) : translateEnglish
        ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
          name: 'sidebar.panellist',
          id: 'memory',
          order: 26,
          label: () => t('title'),
        }, MemoryIcon))
        ctx.slots.inject('main', () => ctx.slots.register({
          name: 'main',
          key: 'memory',
          ...(localize ? { locale: LOCALE_NS } : {}),
        }, MemoryPage))
      },
    }
  },
})
