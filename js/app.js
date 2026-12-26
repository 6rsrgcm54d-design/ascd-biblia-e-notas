/**
 * ASCD - Aplicativo de Estudo Bíblico, Sermões & Journaling
 * Digitação Rica com Formatação (Fontes, Tamanhos, Negrito, Itálico, Sublinhado e Marca-Textos)
 * Exportação em DOC, Excel e PDF para Anotações, Sermões e Journal.
 * Multi-seleção e exportação em lote de vários sermões e notas simultaneamente.
 * Modo Dividido com salvamento de anotação da página bíblica.
 * Journal com Seção de Oração e Lista interativa de "O que Fazer Nesse Dia".
 */

// Estado Global da Aplicação
const ASCD = {
  activeTab: 'biblia',
  isSplitView: false,
  currentBibleBook: 'sl',
  currentBibleChapter: 23,
  currentBibleVersion: 'nvi',
  theme: 'youversion',

  // Caderno de Estudos Bíblicos
  notes: [],
  activeNoteId: null,
  noteCurrentMode: 'hybrid',
  selectedNotes: new Set(),
  notesSelectMode: false,

  // Anotações de Sermões
  sermons: [],
  activeSermonId: null,
  sermonCurrentMode: 'hybrid',
  selectedSermons: new Set(),
  sermonsSelectMode: false,

  // Journaling com Calendário
  journalEntries: {}, // chave: 'YYYY-MM-DD'
  currentJournalDate: '', // 'YYYY-MM-DD'
  journalCurrentMode: 'hybrid',
  calendarYear: new Date().getFullYear(),
  calendarMonth: new Date().getMonth(), // 0-indexed
  selectedJournalDates: new Set(),
  journalSelectMode: false,

  // Anotações de Páginas Bíblicas (Modo Dividido)
  biblePageNotes: {}, // chave: `${bookId}_${chapterNum}`
  splitCurrentMode: 'hybrid',

  // Marcadores de Cor dos Versículos Bíblicos (legado por versículo inteiro)
  bibleVerseColors: {}, // chave: `${bookId}_${chapterNum}`, valor: { verseNum: '#color' }

  // Marcadores de Cor por Palavra / Frase / Versículo na Bíblia
  bibleTextHighlights: {}, // chave: `${bookId}_${chapterNum}_${version}`, valor: { verseNum: innerHTML }

  // Notas na Margem da Bíblia (caixas livres estilo GoodNotes)
  bibleMarginNotes: {}, // chave: `${bookId}_${chapterNum}`, valor: [{ id, html, left, top, width, fontSize, createdAt, updatedAt }]

  // Devocional Diário (Our Daily Bread / Pão Diário)
  currentDevotionalDate: '',
  devotionalFavorites: [],
  devotionalFontSize: 100,
  devotionalAudioPlaying: false,
  devotionalAudioRate: 1.0,
  devotionalSpeechUtterance: null,
  devotionalDrawerTab: 'recent'
};

// Configuracao publica do Firebase Web SDK (SEM chaves privadas nem segredos de servidor).
// Substitua apiKey pela nova Web API Key restrita por dominio (HTTP referrer) gerada na Consola Firebase/GCP.
const FIREBASE_CLIENT_CONFIG = window.ASCD_FIREBASE_CONFIG || {
  apiKey: "AIzaSyA4hpeVEkKQykjB9e6OmSJL-YnLSGVrBzM",
  authDomain: "ascd-app.firebaseapp.com",
  projectId: "ascd-app"
};

// Endpoint seguro da Netlify Function (verifica o Firebase ID Token via Admin SDK no servidor)
const SYNC_API_ENDPOINT = '/api/sync';

let autoSyncTimeout = null;
let isSyncingCloud = false;
let ASCD_AUTH_INSTANCE = null;
let ASCD_CURRENT_USER = null;

async function getAuthIdToken(forceRefresh = false) {
  if (!ASCD_CURRENT_USER || typeof ASCD_CURRENT_USER.getIdToken !== 'function') {
    return null;
  }
  try {
    return await ASCD_CURRENT_USER.getIdToken(forceRefresh);
  } catch (err) {
    console.warn('Erro ao obter ID token Firebase:', err);
    return null;
  }
}

function initAppSecurity() {
  const lockScreen = document.getElementById('ascd-auth-lockscreen');
  const emailInput = document.getElementById('ascd-auth-email');
  const authInput = document.getElementById('ascd-auth-input');
  const authError = document.getElementById('ascd-auth-error');
  const togglePwdBtn = document.getElementById('btn-toggle-auth-pwd');
  const lockAppBtn = document.getElementById('btn-lock-app');

  if (!lockScreen) return;

  // Alternar visibilidade da senha (olho)
  if (togglePwdBtn && authInput) {
    togglePwdBtn.addEventListener('click', () => {
      const isPwd = authInput.type === 'password';
      authInput.type = isPwd ? 'text' : 'password';
      togglePwdBtn.innerHTML = isPwd
        ? `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24"/><line x1="1" y1="1" x2="23" y2="23"/></svg>`
        : `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>`;
    });
  }

  const OFFLINE_SESSION_KEY = 'ascd_offline_session_active';

  function hasOfflineActiveSession() {
    try {
      const raw = localStorage.getItem(OFFLINE_SESSION_KEY);
      if (!raw) return false;
      const parsed = JSON.parse(raw);
      return Boolean(parsed && parsed.uid);
    } catch (_) {
      return false;
    }
  }

  function unlockInOfflineMode() {
    lockScreen.classList.add('unlocked');
    if (authError) authError.textContent = '';
    const lockLabel = lockAppBtn?.querySelector('span');
    if (lockLabel) lockLabel.textContent = 'Sair';
    const badge = document.getElementById('sheets-autosync-badge');
    if (badge) {
      badge.innerHTML = '📶 <span style="font-weight:600;">Modo Offline</span>';
    }
  }

  // Se o utilizador já tinha sessão iniciada no iPad/dispositivo (sem fazer logout) e está sem internet,
  // desbloquear imediatamente para uso offline sem pedir credenciais!
  if (!navigator.onLine && hasOfflineActiveSession()) {
    unlockInOfflineMode();
  }

  // Permitir deslocamento horizontal da barra superior com roda do rato (além do deslize tátil no iPad)
  const topbarEl = document.querySelector('.app-topbar');
  if (topbarEl) {
    topbarEl.addEventListener('wheel', (e) => {
      if (Math.abs(e.deltaY) > Math.abs(e.deltaX) && topbarEl.scrollWidth > topbarEl.clientWidth) {
        e.preventDefault();
        topbarEl.scrollLeft += e.deltaY;
      }
    }, { passive: false });
  }

  // Inicializar Firebase Authentication no cliente
  if (typeof firebase !== 'undefined' && typeof firebase.auth === 'function') {
    try {
      if (!firebase.apps.length) {
        firebase.initializeApp(FIREBASE_CLIENT_CONFIG);
      }
      ASCD_AUTH_INSTANCE = firebase.auth();

      // Garantir persistência LOCAL por defeito para manter sessão ativa no iPad mesmo offline
      ASCD_AUTH_INSTANCE.setPersistence(firebase.auth.Auth.Persistence.LOCAL).catch(() => {});

      ASCD_AUTH_INSTANCE.onAuthStateChanged((user) => {
        ASCD_CURRENT_USER = user || null;
        if (user) {
          // Guardar marcador de sessão ativa local (só é apagado se o utilizador clicar em "Sair")
          try {
            localStorage.setItem(OFFLINE_SESSION_KEY, JSON.stringify({
              uid: user.uid,
              email: user.email || '',
              ts: Date.now()
            }));
          } catch (_) {}

          lockScreen.classList.add('unlocked');
          if (authError) authError.textContent = '';
          const lockLabel = lockAppBtn?.querySelector('span');
          if (lockLabel) lockLabel.textContent = 'Sair';

          if (navigator.onLine) {
            const badge = document.getElementById('sheets-autosync-badge');
            if (badge) badge.innerHTML = '⚡ <span style="font-weight:600;">Nuvem Ativa</span>';
            // Sincronizacao bidirecional segura ao iniciar sessao:
            pullFromCloud(true).then((pulled) => {
              if (pulled !== false) {
                executeCloudSync(true);
              }
            });
          } else {
            unlockInOfflineMode();
          }
        } else {
          // Se estiver SEM internet e o utilizador não fez logout, manter desbloqueado em Modo Offline
          if (!navigator.onLine && hasOfflineActiveSession()) {
            unlockInOfflineMode();
            return;
          }
          // Online sem utilizador autenticado -> limpar marcador e pedir login
          try { localStorage.removeItem(OFFLINE_SESSION_KEY); } catch (_) {}
          lockScreen.classList.remove('unlocked');
          const lockLabel = lockAppBtn?.querySelector('span');
          if (lockLabel) lockLabel.textContent = 'Bloquear';
          setTimeout(() => {
            if (emailInput) emailInput.focus();
          }, 150);
        }
      });

      // Atualizar estado visual quando a ligação à internet cai ou volta
      window.addEventListener('offline', () => {
        const badge = document.getElementById('sheets-autosync-badge');
        if (badge) badge.innerHTML = '📶 <span style="font-weight:600;">Modo Offline</span>';
      });
      window.addEventListener('online', () => {
        const badge = document.getElementById('sheets-autosync-badge');
        if (badge) badge.innerHTML = '⚡ <span style="font-weight:600;">Nuvem Ativa</span>';
        if (ASCD_CURRENT_USER) {
          syncAllNow(false);
        }
      });
    } catch (err) {
      console.error('Erro ao inicializar Firebase Auth:', err);
      if (!navigator.onLine && hasOfflineActiveSession()) {
        unlockInOfflineMode();
      } else if (authError) {
        authError.textContent = 'Configuração Firebase Auth pendente (verifique a Web API Key).';
      }
    }
  } else {
    // SDK Firebase não carregou (ex: abriu a app no iPad em modo de avião)
    if (hasOfflineActiveSession()) {
      unlockInOfflineMode();
      window.addEventListener('online', () => {
        showToast('📶 Ligação restabelecida! A sincronizar...');
        setTimeout(() => window.location.reload(), 1200);
      });
    } else if (authError) {
      authError.textContent = 'Sem ligação à Internet. Ligue-se uma primeira vez para iniciar sessão e ativar o modo offline.';
    }
  }

  // Botão na barra superior para terminar sessão (Sign Out)
  if (lockAppBtn) {
    lockAppBtn.addEventListener('click', async () => {
      try { localStorage.removeItem(OFFLINE_SESSION_KEY); } catch (_) {}
      if (ASCD_AUTH_INSTANCE && ASCD_CURRENT_USER) {
        try {
          await ASCD_AUTH_INSTANCE.signOut();
          showToast('🔒 Sessão terminada com segurança');
        } catch (err) {
          console.warn('Erro ao sair:', err);
        }
      }
      lockScreen.classList.remove('unlocked');
      if (authInput) {
        authInput.value = '';
        authInput.classList.remove('error');
      }
      if (authError) authError.textContent = '';
    });
  }
}

async function handleAuthSubmit(mode = 'signin') {
  const emailInput = document.getElementById('ascd-auth-email');
  const authInput = document.getElementById('ascd-auth-input');
  const authError = document.getElementById('ascd-auth-error');
  const rememberCheckbox = document.getElementById('ascd-auth-remember');

  if (!ASCD_AUTH_INSTANCE) {
    if (authError) authError.textContent = 'Firebase Auth não inicializado. Configure a Web API Key.';
    return;
  }

  const email = (emailInput?.value || '').trim();
  const password = (authInput?.value || '').trim();

  if (!email || !password) {
    if (authError) authError.textContent = 'Preencha o email e a palavra-passe.';
    return;
  }

  try {
    if (authError) authError.textContent = 'A autenticar...';
    const persistence = (rememberCheckbox && rememberCheckbox.checked)
      ? firebase.auth.Auth.Persistence.LOCAL
      : firebase.auth.Auth.Persistence.SESSION;
    await ASCD_AUTH_INSTANCE.setPersistence(persistence);

    if (mode === 'signup') {
      await ASCD_AUTH_INSTANCE.createUserWithEmailAndPassword(email, password);
      showToast('✓ Conta criada e sessão iniciada!');
    } else {
      await ASCD_AUTH_INSTANCE.signInWithEmailAndPassword(email, password);
      showToast('✓ Sessão iniciada com sucesso!');
    }
  } catch (err) {
    if (authInput) authInput.classList.add('error');
    if (authError) authError.textContent = mapFirebaseAuthError(err);
  }
}

async function handlePasswordReset() {
  const emailInput = document.getElementById('ascd-auth-email');
  const authError = document.getElementById('ascd-auth-error');
  const email = (emailInput?.value || '').trim();
  if (!ASCD_AUTH_INSTANCE) return;
  if (!email) {
    if (authError) authError.textContent = 'Introduza o seu email primeiro para recuperar a palavra-passe.';
    return;
  }
  try {
    await ASCD_AUTH_INSTANCE.sendPasswordResetEmail(email);
    if (authError) authError.textContent = '';
    showToast('📧 Email de recuperação enviado!');
  } catch (err) {
    if (authError) authError.textContent = mapFirebaseAuthError(err);
  }
}

function mapFirebaseAuthError(err) {
  const code = err?.code || '';
  if (code === 'auth/invalid-credential' || code === 'auth/wrong-password' || code === 'auth/user-not-found') {
    return 'Email ou palavra-passe incorretos.';
  }
  if (code === 'auth/email-already-in-use') {
    return 'Este email já tem uma conta registada.';
  }
  if (code === 'auth/weak-password') {
    return 'A palavra-passe deve ter pelo menos 6 caracteres.';
  }
  if (code === 'auth/invalid-email') {
    return 'Formato de email inválido.';
  }
  if (code === 'auth/popup-closed-by-user') {
    return 'Janela de login Google fechada antes de concluir.';
  }
  return err?.message || 'Erro de autenticação. Tente novamente.';
}

// Inicialização Geral
document.addEventListener('DOMContentLoaded', () => {
  initAppSecurity();
  loadStoredData();
  setupNavigation();
  setupThemes();
  setupBibleReader();
  setupBibleVerseHighlighter();
  setupBibleMarginNotes();
  setupDevotional();
  setupTextToolbars();
  setupHybridNotes();
  setupSermons();
  setupJournal();
  setupAttachmentsHandlers();
  setupSplitScreen();
  setupSheetsSyncModal();
  initSheetsSyncIndicator();
  setupHardwareKeyboardMode();

  // A sincronização inicial é disparada apenas por onAuthStateChanged quando o utilizador está autenticado.

  // Ao focar a janela ou voltar à aba no computador ou iPad, puxar novidades apenas se autenticado
  window.addEventListener('focus', () => {
    if (ASCD_CURRENT_USER) pullFromCloud(true);
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && ASCD_CURRENT_USER) {
      pullFromCloud(true);
    }
  });

  // Verificação periódica em segundo plano (a cada 20s) apenas com sessão autenticada
  setInterval(() => {
    if (ASCD_CURRENT_USER && navigator.onLine && !isSyncingCloud && document.visibilityState === 'visible') {
      pullFromCloud(true);
    }
  }, 20000);

  // Salvar imediatamente se o usuário fechar a aba, recarregar ou suspender o app no iPad/telemóvel
  window.addEventListener('beforeunload', () => saveActiveWork());
  window.addEventListener('pagehide', () => saveActiveWork());
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') saveActiveWork();
  });

  // Abrir na aba inicial (Bíblia)
  showTab('biblia');
});

function saveActiveWork() {
  try {
    if (ASCD.activeTab === 'journal') {
      saveCurrentJournalEntry(false);
    } else if (ASCD.activeTab === 'biblia' && ASCD.isSplitView) {
      saveCurrentBiblePageStudy(false);
    }
  } catch (e) {
    console.warn('Erro ao salvar trabalho ativo:', e);
  }
}

/**
 * ==========================================================================
 * SUPORTE A TECLADO EXTERNO / FÍSICO NO IPAD (Sem teclado virtual nem manchas)
 * ==========================================================================
 */
function setupHardwareKeyboardMode() {
  // Desativado por defeito. Só é ativado se o utilizador clicar expressamente no botão do cabeçalho
  const saved = localStorage.getItem('ascd_hardware_keyboard');
  const isEnabled = saved === 'true';
  applyHardwareKeyboardMode(isEnabled);

  const btnToggle = document.getElementById('btn-toggle-hardware-kb');
  if (btnToggle) {
    btnToggle.addEventListener('click', () => {
      const nextState = !ASCD.hardwareKeyboardMode;
      applyHardwareKeyboardMode(nextState);
      showToast(nextState
        ? '⌨️ Teclado Físico ATIVADO: O teclado virtual do iPad não subirá e não ocupará espaço no ecrã.'
        : '📱 Teclado Virtual ATIVADO: O teclado no ecrã do iPad voltará a aparecer.');
    });
  }

  // ATENÇÃO: NUNCA adicionar listener de keydown para autodetectar teclado físico,
  // pois no iPadOS tocar nas teclas do teclado de ecrã (virtual) também dispara eventos keydown,
  // o que fechava o teclado do iPad após digitar apenas uma letra!

  // Garantir que nenhum foco ative o teclado virtual do iPad apenas QUANDO o utilizador ativou expressamente o modo físico
  document.addEventListener('focusin', (e) => {
    if (ASCD.hardwareKeyboardMode && (e.target.isContentEditable || e.target.classList.contains('rich-editor-box'))) {
      e.target.setAttribute('inputmode', 'none');
    }
  });
}

function applyHardwareKeyboardMode(enabled) {
  ASCD.hardwareKeyboardMode = !!enabled;
  localStorage.setItem('ascd_hardware_keyboard', ASCD.hardwareKeyboardMode ? 'true' : 'false');

  const editors = document.querySelectorAll('.rich-editor-box, [contenteditable="true"]');
  editors.forEach(el => {
    if (ASCD.hardwareKeyboardMode) {
      el.setAttribute('inputmode', 'none');
    } else {
      el.removeAttribute('inputmode');
    }
  });

  const btn = document.getElementById('btn-toggle-hardware-kb');
  const label = document.getElementById('btn-toggle-hardware-kb-label');
  if (btn) {
    btn.classList.toggle('active', ASCD.hardwareKeyboardMode);
  }
  if (label) {
    label.textContent = ASCD.hardwareKeyboardMode ? '⌨️ Físico Ativo' : '⌨️ Teclado Físico';
  }
}

/**
 * ==========================================================================
 * PERSISTÊNCIA LOCAL (LOCALSTORAGE)
 * ==========================================================================
 */
function loadStoredData() {
  try {
    // 1. Caderno de Notas
    const savedNotes = localStorage.getItem('ascd_notes');
    if (savedNotes) {
      ASCD.notes = JSON.parse(savedNotes);
    } else {
      ASCD.notes = [
        {
          id: 'note-1',
          title: 'Estudo Exegético: Salmos 23 - O Bom Pastor',
          category: 'Estudo Bíblico',
          date: '26/09/2026',
          mode: 'hybrid',
          content: '<blockquote><strong>Salmos 23:1</strong> — "O Senhor é o meu pastor; nada me faltará."</blockquote><p>Observações exegéticas: No texto hebraico original, a expressão <em>Yahweh Ro\'i</em> expressa o cuidado vigilante, afetuoso e constante do pastor que conhece cada ovelha pelo nome.</p><p><strong>Aplicações:</strong></p><ul><li>O descanso em pastos verdejantes simboliza a paz interior fornecida pela presença divina.</li><li>Águas de repouso (<em>Menuchot</em>) referem-se a águas tranquilas, sem correnteza que amedronte o rebanho.</li></ul>'
        }
      ];
      saveNotes();
    }

    // 2. Anotações de Sermões
    const savedSermons = localStorage.getItem('ascd_sermons');
    if (savedSermons) {
      ASCD.sermons = JSON.parse(savedSermons);
    } else {
      ASCD.sermons = [
        {
          id: 'sermon-1',
          title: 'O Poder da Cruz e a Graça Imerecida',
          preacher: 'Pr. Lucas Ferreira',
          passage: 'Romanos 8:31-39',
          date: '2026-09-20',
          mode: 'hybrid',
          content: '<blockquote><strong>Romanos 8:31</strong> — "Que diremos, pois, a estas coisas? Se Deus é por nós, quem será contra nós?"</blockquote><p><strong>1. Fundamento Inabalável:</strong> A nossa segurança não depende de nossos sentimentos diários, mas da obra consumada na cruz.</p><p><strong>2. A Entrega Absoluta:</strong> Aquele que nem mesmo a seu próprio Filho poupou, como não nos dará também com ele todas as coisas?</p><p><strong>3. Vitória Eterna:</strong> Em todas estas coisas somos mais do que vencedores, por aquele que nos amou.</p>'
        }
      ];
      saveSermons();
    }

    // 3. Registros de Journaling (com Oração e Tarefas) — começar sempre do vazio
    const todayStr = getTodayDateStr();
    ASCD.currentJournalDate = todayStr;
    const savedJournal = localStorage.getItem('ascd_journal');
    if (savedJournal) {
      try {
        ASCD.journalEntries = JSON.parse(savedJournal) || {};
      } catch (_) {
        ASCD.journalEntries = {};
      }
    } else {
      ASCD.journalEntries = {};
    }

    // Limpeza de quaisquer registros ou tarefas pré-feitas de exemplo para começar sempre do vazio
    let cleanedLegacyJournal = false;
    Object.keys(ASCD.journalEntries).forEach(k => {
      const entry = ASCD.journalEntries[k];
      if (entry && (
        entry.title === 'Meditações Matinais e Gratidão' ||
        entry.verse === 'Salmos 23:1-3' ||
        (entry.tasks && entry.tasks.some(t => t.id === 't-1' || t.id === 't-2' || t.id === 't-3'))
      )) {
        delete ASCD.journalEntries[k];
        trackDeletedId('JOURNAL-' + k);
        cleanedLegacyJournal = true;
      }
    });
    if (cleanedLegacyJournal) {
      saveJournalEntries();
    }

    // 4. Anotações de Páginas Bíblicas (Modo Dividido)
    const savedBibleNotes = localStorage.getItem('ascd_bible_page_notes');
    if (savedBibleNotes) {
      ASCD.biblePageNotes = JSON.parse(savedBibleNotes);
    }

    // 4b. Marcadores de Cor dos Versículos Bíblicos
    const savedVerseColors = localStorage.getItem('ascd_verse_colors');
    if (savedVerseColors) {
      try { ASCD.bibleVerseColors = JSON.parse(savedVerseColors); } catch (_) { ASCD.bibleVerseColors = {}; }
    }

    // 4b-2. Marcadores de Cor por Palavra / Frase na Bíblia
    const savedTextHighlights = localStorage.getItem('ascd_bible_text_highlights');
    if (savedTextHighlights) {
      try { ASCD.bibleTextHighlights = JSON.parse(savedTextHighlights); } catch (_) { ASCD.bibleTextHighlights = {}; }
    }

    // 4c. Notas na Margem da Bíblia
    const savedMarginNotes = localStorage.getItem('ascd_margin_notes');
    if (savedMarginNotes) {
      try { ASCD.bibleMarginNotes = JSON.parse(savedMarginNotes); } catch (_) { ASCD.bibleMarginNotes = {}; }
    }

    // 5. Tema (YouVersion, Notas, Claro e Marinho)
    const savedTheme = localStorage.getItem('ascd_theme');
    if (savedTheme && ['youversion', 'notas', 'claro', 'marinho'].includes(savedTheme)) {
      ASCD.theme = savedTheme;
    } else if (savedTheme === 'pergaminho') {
      ASCD.theme = 'youversion';
      localStorage.setItem('ascd_theme', 'youversion');
    } else if (savedTheme === 'escuro' || savedTheme === 'grafite') {
      ASCD.theme = 'marinho';
      localStorage.setItem('ascd_theme', 'marinho');
    }

    // 6. Versão da Bíblia (NVI predefinida)
    const hasNviDefaultApplied = localStorage.getItem('ascd_default_nvi_v1') === '1';
    const savedVersion = localStorage.getItem('ascd_bible_version');
    if (!hasNviDefaultApplied) {
      ASCD.currentBibleVersion = 'nvi';
      localStorage.setItem('ascd_bible_version', 'nvi');
      localStorage.setItem('ascd_default_nvi_v1', '1');
    } else if (savedVersion && ['nvi', 'bpt', 'ntlh', 'aa'].includes(savedVersion)) {
      ASCD.currentBibleVersion = savedVersion;
    } else {
      ASCD.currentBibleVersion = 'nvi';
      localStorage.setItem('ascd_bible_version', 'nvi');
    }

    // 6b. Restaurar última passagem bíblica lida (livro e capítulo)
    const savedBook = localStorage.getItem('ascd_last_bible_book');
    const savedChap = parseInt(localStorage.getItem('ascd_last_bible_chapter'), 10);
    if (savedBook && typeof BIBLE_BOOKS !== 'undefined' && BIBLE_BOOKS.some(b => b.id === savedBook)) {
      ASCD.currentBibleBook = savedBook;
      if (savedChap && savedChap >= 1) {
        ASCD.currentBibleChapter = savedChap;
      }
    }

    // 7. Webhook do Google Sheets
    const savedWebhook = localStorage.getItem('ascd_sheets_webhook_url');
    if (!savedWebhook || !savedWebhook.includes('AKfycbzVkYm6O0RgadN5_WE1dnabzVJsXGAoK7mQWzudynQZJMpT0rig4LqO366HrKAA9VDiLA')) {
      localStorage.setItem('ascd_sheets_webhook_url', DEFAULT_SHEETS_WEBHOOK_URL);
    }

    // 8. Devocionais Favoritos & Tamanho de Letra
    const savedDevoFavs = localStorage.getItem('ascd_devotional_favs');
    if (savedDevoFavs) ASCD.devotionalFavorites = JSON.parse(savedDevoFavs);
    const savedDevoFontSize = localStorage.getItem('ascd_devotional_font_size');
    if (savedDevoFontSize) ASCD.devotionalFontSize = parseInt(savedDevoFontSize, 10);

    // 9. Rastreio de Itens Excluídos (para merge inteligente com Google Sheets)
    const savedDeletedIds = localStorage.getItem('ascd_deleted_ids');
    ASCD.deletedIds = savedDeletedIds ? JSON.parse(savedDeletedIds) : [];
  } catch (err) {
    console.warn('Erro ao carregar dados locais:', err);
  }
}

function trackDeletedId(id) {
  if (!id) return;
  if (!ASCD.deletedIds) ASCD.deletedIds = [];
  if (!ASCD.deletedIds.includes(id)) {
    ASCD.deletedIds.push(id);
    try {
      localStorage.setItem('ascd_deleted_ids', JSON.stringify(ASCD.deletedIds));
    } catch (_) {}
  }
}

function saveNotes() {
  try {
    localStorage.setItem('ascd_notes', JSON.stringify(ASCD.notes));
  } catch (e) {
    console.error('Erro ao salvar notas:', e);
  }
  triggerAutoSyncToCloud();
}

function saveSermons() {
  try {
    localStorage.setItem('ascd_sermons', JSON.stringify(ASCD.sermons));
  } catch (e) {
    console.error('Erro ao salvar sermões:', e);
  }
  triggerAutoSyncToCloud();
}

function saveJournalEntries() {
  try {
    localStorage.setItem('ascd_journal', JSON.stringify(ASCD.journalEntries));
  } catch (e) {
    console.error('Erro ao salvar journal:', e);
  }
  triggerAutoSyncToCloud();
}

function saveBiblePageNotes() {
  try {
    localStorage.setItem('ascd_bible_page_notes', JSON.stringify(ASCD.biblePageNotes));
  } catch (e) {
    console.error('Erro ao salvar notas de páginas bíblicas:', e);
  }
  triggerAutoSyncToCloud();
}

function saveBibleVerseColors() {
  try {
    localStorage.setItem('ascd_verse_colors', JSON.stringify(ASCD.bibleVerseColors));
  } catch (_) {}
  triggerAutoSyncToCloud();
}

function saveBibleTextHighlights() {
  try {
    localStorage.setItem('ascd_bible_text_highlights', JSON.stringify(ASCD.bibleTextHighlights));
  } catch (_) {}
  triggerAutoSyncToCloud();
}

function saveBibleMarginNotes() {
  try {
    localStorage.setItem('ascd_margin_notes', JSON.stringify(ASCD.bibleMarginNotes));
  } catch (_) {}
  triggerAutoSyncToCloud();
}

/**
 * ==========================================================================
 * MARCADORES DE COR NO TEXTO BÍBLICO (PALAVRA, FRASE, VERSÍCULO OU MAIS TEXTO)
 * ==========================================================================
 */
function setupBibleVerseHighlighter() {
  const colors = ['green', 'yellow', 'red', 'blue', 'clear'];
  colors.forEach(c => {
    const btn = document.getElementById(`bible-hl-${c}`);
    if (!btn) return;
    btn.addEventListener('mousedown', (e) => e.preventDefault());
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      applyVerseHighlight(c === 'clear' ? null : btn.dataset.hl);
      hideBibleFloatingHlPopover();
    });
  });

  // Criar popover flutuante rápido ao selecionar texto nos versículos (Marcadores + Nova Nota GoodNotes)
  let popover = document.getElementById('bible-floating-hl-popover');
  if (!popover) {
    popover = document.createElement('div');
    popover.id = 'bible-floating-hl-popover';
    popover.className = 'bible-floating-hl-popover';
    popover.innerHTML = `
      <button type="button" class="bible-hl-btn" data-hl="#BBF7D0" title="Verde Claro"><span class="hl-swatch" style="background:#BBF7D0;"></span></button>
      <button type="button" class="bible-hl-btn" data-hl="#FEF08A" title="Amarelo Claro"><span class="hl-swatch" style="background:#FEF08A;"></span></button>
      <button type="button" class="bible-hl-btn" data-hl="#FECDD3" title="Vermelho Claro"><span class="hl-swatch" style="background:#FECDD3;"></span></button>
      <button type="button" class="bible-hl-btn" data-hl="#BAE6FD" title="Azul Claro"><span class="hl-swatch" style="background:#BAE6FD;"></span></button>
      <button type="button" class="bible-hl-btn bible-hl-clear-btn" data-hl="" title="Remover marcação">
        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
      </button>
      <button type="button" class="bible-popover-note-btn" id="bible-popover-add-note" title="Criar caixa de nota na coluna direita alinhada com este texto">
        <span>📝 Nota</span>
      </button>
    `;
    document.body.appendChild(popover);

    popover.querySelectorAll('.bible-hl-btn').forEach(btn => {
      btn.addEventListener('mousedown', (e) => e.preventDefault());
      btn.addEventListener('click', (e) => {
        e.preventDefault();
        const color = btn.dataset.hl || null;
        applyVerseHighlight(color);
        hideBibleFloatingHlPopover();
      });
    });

    const btnPopNote = popover.querySelector('#bible-popover-add-note');
    if (btnPopNote) {
      btnPopNote.addEventListener('mousedown', (e) => e.preventDefault());
      btnPopNote.addEventListener('click', (e) => {
        e.preventDefault();
        const sel = window.getSelection();
        const marginCol = document.getElementById('bible-margin-column');
        let topOffset = 12;
        if (sel && sel.rangeCount > 0 && marginCol) {
          const selRect = sel.getRangeAt(0).getBoundingClientRect();
          const marginRect = marginCol.getBoundingClientRect();
          topOffset = Math.max(8, Math.round(selRect.top - marginRect.top));
        }
        hideBibleFloatingHlPopover();
        window.getSelection()?.removeAllRanges();
        addMarginNote(14, topOffset);
      });
    }
  }

  const versesDisplay = document.getElementById('bible-verses-display');
  if (versesDisplay) {
    const checkSelection = () => {
      setTimeout(() => {
        const rows = getSelectedVerseRows();
        if (rows.length > 0) {
          const sel = window.getSelection();
          if (sel && sel.rangeCount > 0) {
            const rect = sel.getRangeAt(0).getBoundingClientRect();
            if (rect.width > 0 || rect.height > 0) {
              const pop = document.getElementById('bible-floating-hl-popover');
              if (pop) {
                pop.style.left = `${Math.max(12, Math.min(window.innerWidth - 270, rect.left + rect.width / 2 - 115))}px`;
                pop.style.top = `${Math.max(12, rect.top - 48)}px`;
                pop.classList.add('visible');
              }
            }
          }
        } else {
          hideBibleFloatingHlPopover();
        }
      }, 20);
    };
    versesDisplay.addEventListener('mouseup', checkSelection);
    versesDisplay.addEventListener('touchend', checkSelection);

    // Ao copiar frase/versículo do Leitor Bíblico, remover SEMPRE qualquer cor de fundo/background
    versesDisplay.addEventListener('copy', (e) => {
      const sel = window.getSelection();
      if (!sel || sel.isCollapsed) return;
      const plainText = sel.toString().replace(/\s+\n/g, '\n').trim();
      if (!plainText) return;
      if (e.clipboardData) {
        e.preventDefault();
        e.clipboardData.setData('text/plain', plainText);
        e.clipboardData.setData('text/html', escapeHtml(plainText).replace(/\n/g, '<br>'));
      }
    });
  }

  document.addEventListener('mousedown', (e) => {
    if (!e.target.closest('#bible-floating-hl-popover') && !e.target.closest('#bible-hl-toolbar')) {
      const sel = window.getSelection();
      if (!sel || sel.isCollapsed) {
        hideBibleFloatingHlPopover();
      }
    }
  });
}

function hideBibleFloatingHlPopover() {
  const pop = document.getElementById('bible-floating-hl-popover');
  if (pop) pop.classList.remove('visible');
}

function getSelectedVerseRows() {
  const sel = window.getSelection();
  if (!sel || sel.isCollapsed || sel.rangeCount === 0) return [];
  const range = sel.getRangeAt(0);
  const versesDisplay = document.getElementById('bible-verses-display');
  if (!versesDisplay || !versesDisplay.contains(range.commonAncestorContainer)) {
    const anchorRow = sel.anchorNode?.nodeType === 1
      ? sel.anchorNode.closest('.verse-row')
      : sel.anchorNode?.parentElement?.closest('.verse-row');
    return anchorRow ? [anchorRow] : [];
  }

  const allRows = Array.from(versesDisplay.querySelectorAll('.verse-row'));
  return allRows.filter(row => {
    try {
      return range.intersectsNode(row);
    } catch (_) {
      return false;
    }
  });
}

function applyVerseHighlight(color) {
  const sel = window.getSelection();
  if (!sel || sel.isCollapsed || sel.rangeCount === 0) {
    showToast('Selecione uma palavra, frase ou versículo na Bíblia antes de aplicar a cor');
    return;
  }

  const range = sel.getRangeAt(0);
  const rows = getSelectedVerseRows();
  if (!rows.length) {
    showToast('Selecione texto dentro dos versículos bíblicos');
    return;
  }

  const ver = ASCD.currentBibleVersion || 'bpt';
  const legacyKey = `${ASCD.currentBibleBook}_${ASCD.currentBibleChapter}`;
  const hlKey = `${ASCD.currentBibleBook}_${ASCD.currentBibleChapter}_${ver}`;
  if (!ASCD.bibleTextHighlights) ASCD.bibleTextHighlights = {};
  if (!ASCD.bibleTextHighlights[hlKey]) ASCD.bibleTextHighlights[hlKey] = {};

  rows.forEach(row => {
    const verseNum = parseInt(row.dataset.verse, 10);
    const textSpan = row.querySelector('.verse-text');
    if (!textSpan) return;

    if (color) {
      // Coletar nós de texto dentro de textSpan que cruzam a seleção
      const walker = document.createTreeWalker(textSpan, NodeFilter.SHOW_TEXT, null);
      const textNodes = [];
      let n;
      while ((n = walker.nextNode())) {
        if (range.intersectsNode(n) && n.nodeValue.length > 0) {
          textNodes.push(n);
        }
      }

      textNodes.forEach(tNode => {
        const start = (tNode === range.startContainer) ? range.startOffset : 0;
        const end = (tNode === range.endContainer) ? range.endOffset : tNode.nodeValue.length;
        if (end <= start) return;

        // Se já está dentro de um <mark class="bible-hl-mark">, se cobrir todo o texto do mark, apenas atualiza a cor
        const parentMark = tNode.parentElement?.closest('mark.bible-hl-mark');
        if (parentMark && start === 0 && end === tNode.nodeValue.length && parentMark.childNodes.length === 1) {
          parentMark.style.backgroundColor = color;
          return;
        }

        const sliceText = tNode.nodeValue.slice(start, end);
        if (!sliceText) return;

        const before = tNode.nodeValue.slice(0, start);
        const after = tNode.nodeValue.slice(end);
        const mark = document.createElement('mark');
        mark.className = 'bible-hl-mark';
        mark.style.backgroundColor = color;
        mark.textContent = sliceText;

        const parent = tNode.parentNode;
        if (before) parent.insertBefore(document.createTextNode(before), tNode);
        parent.insertBefore(mark, tNode);
        if (after) parent.insertBefore(document.createTextNode(after), tNode);
        parent.removeChild(tNode);
      });
    } else {
      // Remover marcações dentro da seleção
      const marks = Array.from(textSpan.querySelectorAll('mark.bible-hl-mark'));
      marks.forEach(m => {
        let intersects = false;
        try { intersects = range.intersectsNode(m); } catch (_) {}
        if (intersects) {
          const parent = m.parentNode;
          while (m.firstChild) parent.insertBefore(m.firstChild, m);
          parent.removeChild(m);
        }
      });

      // Limpar também eventual marcação legada do versículo inteiro
      if (ASCD.bibleVerseColors && ASCD.bibleVerseColors[legacyKey] && ASCD.bibleVerseColors[legacyKey][verseNum]) {
        delete ASCD.bibleVerseColors[legacyKey][verseNum];
        row.style.background = '';
        delete row.dataset.hl;
        textSpan.style.cssText = '';
        saveBibleVerseColors();
      }
    }

    textSpan.normalize();

    if (textSpan.querySelector('mark.bible-hl-mark')) {
      ASCD.bibleTextHighlights[hlKey][verseNum] = textSpan.innerHTML;
    } else {
      delete ASCD.bibleTextHighlights[hlKey][verseNum];
    }
  });

  saveBibleTextHighlights();
  sel.removeAllRanges();
  showToast(color ? '🖍️ Marcação aplicada ao texto selecionado' : 'Marcação removida');
}

/**
 * ==========================================================================
 * NOTAS NA MARGEM DA BÍBLIA (COLUNA LIVRE ESTILO GOODNOTES)
 * ==========================================================================
 */
/**
 * ==========================================================================
 * CATÁLOGO PARTILHADO DE SELOS DE ESTUDO (DIÁRIO + LEITOR BÍBLICO)
 * ==========================================================================
 */
const STUDY_STAMPS_GROUPS = [
  {
    title: 'Aplicação Pessoal',
    stamps: [
      { icon: '⚠️', label: 'Pecado a confessar', bg: '#FFE4E6', color: '#9F1239', border: '#FECDD3' },
      { icon: '✨', label: 'Promessa a confiar', bg: '#FEF3C7', color: '#92400E', border: '#FDE68A' },
      { icon: '📜', label: 'Mandamento a obedecer', bg: '#DBEAFE', color: '#1E40AF', border: '#BFDBFE' },
      { icon: '🔄', label: 'Mudança de atitude', bg: '#DCFCE7', color: '#166534', border: '#BBF7D0' },
      { icon: '👣', label: 'Exemplo a seguir', bg: '#CCFBF1', color: '#115E59', border: '#99F6E4' },
      { icon: '🚫', label: 'Erro a evitar', bg: '#FFEDD5', color: '#9A3412', border: '#FED7AA' },
      { icon: '🙏', label: 'Oração a fazer', bg: '#F3E8FF', color: '#6B21A8', border: '#E9D5FF' },
      { icon: '💛', label: 'Verdades sobre Deus', bg: '#E0E7FF', color: '#3730A3', border: '#C7D2FE' }
    ]
  },
  {
    title: 'Estudo, Teologia & Aplicação',
    stamps: [
      { icon: '🔍', label: 'Palavra-chave / Original', bg: '#E0F2FE', color: '#075985', border: '#BAE6FD' },
      { icon: '📖', label: 'Contexto histórico', bg: '#F5F3FF', color: '#5B21B6', border: '#DDD6FE' },
      { icon: '🔗', label: 'Referência cruzada', bg: '#ECFEFF', color: '#155E75', border: '#A5F3FC' },
      { icon: '💡', label: 'Ideia principal', bg: '#FEF9C3', color: '#854D0E', border: '#FEF08A' },
      { icon: '❓', label: 'Dúvida / Aprofundar', bg: '#F1F5F9', color: '#334155', border: '#CBD5E1' },
      { icon: '✝️', label: 'Cristo no texto', bg: '#FCE7F3', color: '#9D174D', border: '#FBCFE8' },
      { icon: '🕊️', label: 'Obra do Espírito', bg: '#ECFDF5', color: '#065F46', border: '#A7F3D0' },
      { icon: '⏳', label: 'Profecia / Cumprimento', bg: '#EDE9FE', color: '#4C1D95', border: '#C4B5FD' },
      { icon: '⭐', label: 'Versículo para memorizar', bg: '#FFFBEB', color: '#B45309', border: '#FDE68A' },
      { icon: '📚', label: 'Ideia para estudo', bg: '#EFF6FF', color: '#1D4ED8', border: '#BFDBFE' },
      { icon: '❤️', label: 'Louvor & Gratidão', bg: '#FFF1F2', color: '#BE123C', border: '#FECDD3' }
    ]
  }
];

function buildStudyStampsHtml() {
  return STUDY_STAMPS_GROUPS.map(g => `
    <div class="journal-stamps-group-label">${g.title}</div>
    <div class="journal-stamps-grid">
      ${g.stamps.map(s => `
        <button type="button" class="journal-stamp-btn"
          data-icon="${s.icon}" data-label="${s.label}" data-bg="${s.bg}" data-color="${s.color}" data-border="${s.border}"
          style="background:${s.bg}; color:${s.color}; border-color:${s.border};">
          <span>${s.icon}</span><span>${s.label}</span>
        </button>
      `).join('')}
    </div>
  `).join('');
}

function insertStudyStampIntoEditor(editor, stamp) {
  if (!editor || !stamp) return;
  editor.focus();
  const stampHtml = `<span class="journal-stamp-badge" contenteditable="false" style="background:${stamp.bg}; color:${stamp.color}; border:1px solid ${stamp.border || 'transparent'};">${stamp.icon} ${stamp.label}</span>&nbsp;`;
  const sel = window.getSelection();
  if (sel && sel.rangeCount > 0 && editor.contains(sel.getRangeAt(0).commonAncestorContainer)) {
    document.execCommand('insertHTML', false, stampHtml);
  } else {
    editor.insertAdjacentHTML('beforeend', (editor.innerHTML.trim() ? '<br>' : '') + stampHtml);
    const range = document.createRange();
    range.selectNodeContents(editor);
    range.collapse(false);
    sel?.removeAllRanges();
    sel?.addRange(range);
  }
}

let activeMarginStampTarget = null;

function openBibleMarginStampsPopover(anchorBtn, editor, onAfterInsert) {
  let pop = document.getElementById('bible-margin-stamps-popover');
  if (!pop) {
    pop = document.createElement('div');
    pop.id = 'bible-margin-stamps-popover';
    pop.className = 'bible-margin-stamps-popover';
    pop.innerHTML = buildStudyStampsHtml();
    document.body.appendChild(pop);

    pop.querySelectorAll('.journal-stamp-btn').forEach(btn => {
      btn.addEventListener('mousedown', (e) => e.preventDefault());
      btn.addEventListener('click', (e) => {
        e.preventDefault();
        if (activeMarginStampTarget && activeMarginStampTarget.editor) {
          insertStudyStampIntoEditor(activeMarginStampTarget.editor, {
            icon: btn.dataset.icon,
            label: btn.dataset.label,
            bg: btn.dataset.bg,
            color: btn.dataset.color,
            border: btn.dataset.border
          });
          if (typeof activeMarginStampTarget.onAfterInsert === 'function') {
            activeMarginStampTarget.onAfterInsert();
          }
        }
        pop.classList.remove('open');
      });
    });

    document.addEventListener('mousedown', (e) => {
      if (!e.target.closest('#bible-margin-stamps-popover') && !e.target.closest('.mn-stamps-btn')) {
        pop.classList.remove('open');
      }
    });
  }

  const isSameBtn = activeMarginStampTarget && activeMarginStampTarget.btn === anchorBtn && pop.classList.contains('open');
  if (isSameBtn) {
    pop.classList.remove('open');
    return;
  }

  activeMarginStampTarget = { btn: anchorBtn, editor, onAfterInsert };
  const rect = anchorBtn.getBoundingClientRect();
  const popW = Math.min(410, window.innerWidth * 0.92);
  const left = Math.max(10, Math.min(window.innerWidth - popW - 10, rect.right - popW));
  const spaceBelow = window.innerHeight - rect.bottom;
  const top = spaceBelow > 240 ? rect.bottom + 6 : Math.max(10, rect.top - 366);
  pop.style.left = `${left}px`;
  pop.style.top = `${top}px`;
  pop.classList.add('open');
}

/**
 * ==========================================================================
 * ANCORAGEM INTELIGENTE DAS NOTAS AOS VERSÍCULOS (iPad 12.9" <-> Telemóvel + A+/A-)
 * ==========================================================================
 */
function computeVerseAnchorForTop(topPx) {
  const marginCol = document.getElementById('bible-margin-column');
  const versesDisplay = document.getElementById('bible-verses-display');
  if (!marginCol || !versesDisplay) return { anchorVerse: null, anchorOffsetRatio: 0 };

  const marginRect = marginCol.getBoundingClientRect();
  const rows = Array.from(versesDisplay.querySelectorAll('.verse-row[data-verse]'));
  if (!rows.length) return { anchorVerse: null, anchorOffsetRatio: 0 };

  let bestRow = rows[0];
  let bestTop = 0;
  let bestHeight = 1;
  let bestDist = Infinity;

  rows.forEach(row => {
    const r = row.getBoundingClientRect();
    const rTop = r.top - marginRect.top;
    const rHeight = Math.max(1, r.height);
    const rBottom = rTop + rHeight;

    let dist = 0;
    if (topPx < rTop) dist = rTop - topPx;
    else if (topPx > rBottom) dist = topPx - rBottom;
    else dist = 0;

    if (dist < bestDist) {
      bestDist = dist;
      bestRow = row;
      bestTop = rTop;
      bestHeight = rHeight;
    }
  });

  const anchorVerse = parseInt(bestRow.dataset.verse, 10) || 1;
  const rawRatio = (topPx - bestTop) / bestHeight;
  const anchorOffsetRatio = Math.max(-0.15, Math.min(1.15, Number(rawRatio.toFixed(3))));
  return { anchorVerse, anchorOffsetRatio };
}

function repositionMarginNotes() {
  const marginCol = document.getElementById('bible-margin-column');
  const versesDisplay = document.getElementById('bible-verses-display');
  if (!marginCol || !versesDisplay || marginCol.clientWidth === 0) return;

  const key = `${ASCD.currentBibleBook}_${ASCD.currentBibleChapter}`;
  const notes = ASCD.bibleMarginNotes[key] || [];
  if (!notes.length) {
    updateMarginColumnMinHeight();
    return;
  }

  const marginRect = marginCol.getBoundingClientRect();
  const isPhone = window.innerWidth <= 600;
  const colW = marginCol.clientWidth;

  const placed = [];

  notes.forEach((note, idx) => {
    const block = marginCol.querySelector(`.margin-note-block[data-note-id="${note.id}"]`);
    if (!block) return;

    // Se nota antiga ainda não tem anchorVerse, inferir uma vez com base na posição guardada
    if (!note.anchorVerse && typeof note.top === 'number') {
      const inferred = computeVerseAnchorForTop(note.top);
      if (inferred.anchorVerse) {
        note.anchorVerse = inferred.anchorVerse;
        note.anchorOffsetRatio = inferred.anchorOffsetRatio;
      }
    }

    let targetTop = typeof note.top === 'number' ? note.top : (54 + idx * 140);
    if (note.anchorVerse) {
      const vRow = versesDisplay.querySelector(`.verse-row[data-verse="${note.anchorVerse}"]`);
      if (vRow) {
        const r = vRow.getBoundingClientRect();
        const relTop = r.top - marginRect.top;
        const ratio = typeof note.anchorOffsetRatio === 'number' ? note.anchorOffsetRatio : 0;
        targetTop = Math.max(52, Math.round(relTop + ratio * r.height));
      }
    }

    let targetWidth = isPhone ? Math.max(100, colW - 10) : Math.min(note.width || 240, Math.max(160, colW - 16));
    let targetLeft = isPhone ? 6 : (
      typeof note.leftRatio === 'number'
        ? Math.round(note.leftRatio * colW)
        : (typeof note.left === 'number' ? note.left : 14)
    );
    if (!isPhone) {
      targetLeft = Math.max(8, Math.min(Math.max(8, colW - targetWidth - 6), targetLeft));
      block.style.width = `${targetWidth}px`;
      block.style.left = `${targetLeft}px`;
    }

    // Atualizar etiqueta de versículo
    const vBadge = block.querySelector('.margin-note-verse-badge');
    if (vBadge && note.anchorVerse) {
      vBadge.textContent = `v.${note.anchorVerse}`;
    }

    placed.push({ block, top: targetTop, left: targetLeft, width: targetWidth });
  });

  // Ordenar de cima para baixo e evitar sobreposição quando o texto encolhe ou no telemóvel
  placed.sort((a, b) => a.top - b.top);
  for (let i = 0; i < placed.length; i++) {
    const cur = placed[i];
    for (let j = 0; j < i; j++) {
      const prev = placed[j];
      const prevBottom = prev.top + (prev.block.offsetHeight || 64) + 8;
      const horizOverlap = isPhone || (cur.left < prev.left + prev.width && cur.left + cur.width > prev.left);
      if (horizOverlap && cur.top < prevBottom) {
        cur.top = prevBottom;
      }
    }
    cur.block.style.top = `${cur.top}px`;
  }

  updateMarginColumnMinHeight();
}

function setupBibleMarginNotes() {
  const marginCol = document.getElementById('bible-margin-column');
  if (!marginCol) return;

  let justDeselectedMarginNote = false;

  // 1º clique fora de uma caixa ativa apenas fecha/desseleciona a caixa (sem criar nova)
  document.addEventListener('mousedown', (e) => {
    if (!e.target.closest('.margin-note-block') && !e.target.closest('#bible-margin-stamps-popover')) {
      const hadSelected = document.querySelector('.margin-note-block.is-selected') !== null;
      const hadFocusedEditor = document.activeElement && document.activeElement.closest('.margin-note-block') !== null;
      if (hadSelected || hadFocusedEditor) {
        justDeselectedMarginNote = true;
        document.querySelectorAll('.margin-note-block.is-selected').forEach(b => b.classList.remove('is-selected'));
        if (hadFocusedEditor && typeof document.activeElement.blur === 'function') {
          document.activeElement.blur();
        }
      } else {
        justDeselectedMarginNote = false;
      }
    }
  });

  marginCol.addEventListener('click', (e) => {
    // Não criar nova nota se clicou dentro de uma caixa de nota existente
    if (e.target.closest('.margin-note-block')) return;
    // Se acabou de clicar fora para fechar/desselecionar a caixa anterior, não abre nova caixa
    if (justDeselectedMarginNote) {
      justDeselectedMarginNote = false;
      return;
    }
    const rect = marginCol.getBoundingClientRect();
    const maxLeft = Math.max(12, marginCol.clientWidth - 240);
    const leftOffset = Math.max(12, Math.min(maxLeft, Math.round(e.clientX - rect.left - 16)));
    const topOffset = Math.max(52, Math.round(e.clientY - rect.top - 16));
    addMarginNote(leftOffset, topOffset);
  });

  // Reposicionar automaticamente quando o ecrã muda de tamanho, roda (iPad) ou texto bíblico muda de altura
  let resizeTimer = null;
  const scheduleReposition = () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => repositionMarginNotes(), 60);
  };
  window.addEventListener('resize', scheduleReposition);

  const versesDisplay = document.getElementById('bible-verses-display');
  if (versesDisplay && typeof ResizeObserver !== 'undefined') {
    const ro = new ResizeObserver(scheduleReposition);
    ro.observe(versesDisplay);
  }
}

function updateMarginColumnMinHeight() {
  const marginCol = document.getElementById('bible-margin-column');
  if (!marginCol) return;
  let maxBottom = 580;
  marginCol.querySelectorAll('.margin-note-block.is-positioned').forEach(el => {
    const bottom = (parseInt(el.style.top, 10) || 0) + el.offsetHeight + 32;
    if (bottom > maxBottom) maxBottom = bottom;
  });
  marginCol.style.minHeight = `${maxBottom}px`;
}

function renderMarginNotes() {
  const marginCol = document.getElementById('bible-margin-column');
  if (!marginCol) return;

  const key = `${ASCD.currentBibleBook}_${ASCD.currentBibleChapter}`;
  const notes = ASCD.bibleMarginNotes[key] || [];

  // Limpar notas anteriores (manter o hint)
  marginCol.querySelectorAll('.margin-note-block').forEach(el => el.remove());

  const hint = document.getElementById('bible-margin-hint');
  if (hint) hint.style.display = notes.length === 0 ? 'flex' : 'none';

  notes.forEach((note, idx) => {
    const block = createMarginNoteBlock(note, idx);
    marginCol.appendChild(block);
  });

  requestAnimationFrame(() => repositionMarginNotes());
}

function addMarginNote(leftOffset = 14, topOffset = 54) {
  const key = `${ASCD.currentBibleBook}_${ASCD.currentBibleChapter}`;
  if (!ASCD.bibleMarginNotes[key]) ASCD.bibleMarginNotes[key] = [];

  const marginCol = document.getElementById('bible-margin-column');
  const colW = marginCol ? Math.max(1, marginCol.clientWidth) : 360;
  const anchor = computeVerseAnchorForTop(topOffset);
  const defaultWidth = Math.max(280, Math.min(340, colW - 20));
  const clampedLeft = Math.max(8, Math.min(leftOffset, Math.max(8, colW - defaultWidth - 10)));

  const note = {
    id: `mn-${Date.now()}`,
    html: '',
    left: clampedLeft,
    leftRatio: Number((clampedLeft / colW).toFixed(3)),
    top: topOffset,
    anchorVerse: anchor.anchorVerse,
    anchorOffsetRatio: anchor.anchorOffsetRatio,
    width: defaultWidth,
    fontFamily: "'Caveat', cursive",
    fontSize: '24px',
    createdAt: new Date().toISOString()
  };
  ASCD.bibleMarginNotes[key].push(note);

  const hint = document.getElementById('bible-margin-hint');
  if (hint) hint.style.display = 'none';

  document.querySelectorAll('.margin-note-block.is-selected').forEach(b => b.classList.remove('is-selected'));

  const block = createMarginNoteBlock(note, ASCD.bibleMarginNotes[key].length - 1);
  block.classList.add('is-selected');
  if (marginCol) marginCol.appendChild(block);

  updateMarginColumnMinHeight();

  // Focar o editor
  const editor = block.querySelector('.margin-note-editor');
  if (editor) {
    editor.focus();
  }
}

function createMarginNoteBlock(note, index = 0) {
  const block = document.createElement('div');
  block.className = 'margin-note-block is-positioned';
  block.dataset.noteId = note.id;

  const leftPos = typeof note.left === 'number' ? note.left : 14;
  const topPos = typeof note.top === 'number' ? note.top : (54 + index * 150);
  const widthVal = typeof note.width === 'number' ? note.width : 290;
  block.style.left = `${leftPos}px`;
  block.style.top = `${topPos}px`;
  block.style.width = `${widthVal}px`;

  const currentSize = note.fontSize || '24px';
  const currentFont = note.fontFamily || "'Caveat', cursive";
  const verseBadgeText = note.anchorVerse ? `v.${note.anchorVerse}` : '';

  block.innerHTML = `
    <div class="margin-note-drag-handle" title="Arrastar caixa de texto para outro local">
      <span>⋮⋮ Mover caixa</span>
      <span class="margin-note-verse-badge" style="margin:0;">${verseBadgeText}</span>
    </div>
    <div class="margin-note-toolbar">
      <select class="margin-note-font-select margin-note-size-select" title="Tipo de fonte" style="max-width:92px;">
        <option value="'Caveat', cursive" ${currentFont.includes('Caveat') ? 'selected' : ''}>Caveat</option>
        <option value="'Plus Jakarta Sans', sans-serif" ${currentFont.includes('Plus Jakarta') ? 'selected' : ''}>Jakarta</option>
        <option value="'Playfair Display', Georgia, serif" ${currentFont.includes('Playfair') ? 'selected' : ''}>Playfair</option>
        <option value="'Lora', Georgia, serif" ${currentFont.includes('Lora') ? 'selected' : ''}>Lora</option>
        <option value="'Fira Code', monospace" ${currentFont.includes('Fira Code') ? 'selected' : ''}>Fira</option>
      </select>
      <select class="margin-note-size-select" title="Tamanho da letra">
        <option value="11px" ${currentSize === '11px' ? 'selected' : ''}>11px</option>
        <option value="12px" ${currentSize === '12px' ? 'selected' : ''}>12px</option>
        <option value="13px" ${currentSize === '13px' ? 'selected' : ''}>13px</option>
        <option value="14px" ${currentSize === '14px' ? 'selected' : ''}>14px</option>
        <option value="16px" ${currentSize === '16px' ? 'selected' : ''}>16px</option>
        <option value="18px" ${currentSize === '18px' ? 'selected' : ''}>18px</option>
        <option value="20px" ${currentSize === '20px' ? 'selected' : ''}>20px</option>
        <option value="24px" ${currentSize === '24px' ? 'selected' : ''}>24px</option>
        <option value="28px" ${currentSize === '28px' ? 'selected' : ''}>28px</option>
        <option value="32px" ${currentSize === '32px' ? 'selected' : ''}>32px</option>
      </select>
      <button type="button" class="margin-note-btn mn-bold" title="Negrito (Bold)"><b>B</b></button>
      <button type="button" class="margin-note-btn mn-italic" title="Itálico"><i>I</i></button>
      <button type="button" class="margin-note-btn mn-underline" title="Sublinhado (Underline)"><u>U</u></button>
      <span style="width:1px; height:14px; background:var(--border-color); display:inline-block; margin:0 2px;"></span>
      <button type="button" class="margin-note-btn mn-align-left" title="Alinhar à esquerda">
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><line x1="3" y1="6" x2="21" y2="6"/><line x1="3" y1="12" x2="15" y2="12"/><line x1="3" y1="18" x2="18" y2="18"/></svg>
      </button>
      <button type="button" class="margin-note-btn mn-align-center" title="Centrar texto">
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><line x1="3" y1="6" x2="21" y2="6"/><line x1="6" y1="12" x2="18" y2="12"/><line x1="4" y1="18" x2="20" y2="18"/></svg>
      </button>
      <button type="button" class="margin-note-btn mn-align-right" title="Alinhar à direita">
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><line x1="3" y1="6" x2="21" y2="6"/><line x1="9" y1="12" x2="21" y2="12"/><line x1="6" y1="18" x2="21" y2="18"/></svg>
      </button>
      <span style="width:1px; height:14px; background:var(--border-color); display:inline-block; margin:0 2px;"></span>
      <button type="button" class="margin-note-hl-btn" data-color="#BBF7D0" title="Verde Claro" style="background:#BBF7D0;"></button>
      <button type="button" class="margin-note-hl-btn" data-color="#FEF08A" title="Amarelo Claro" style="background:#FEF08A;"></button>
      <button type="button" class="margin-note-hl-btn" data-color="#FECDD3" title="Vermelho Claro" style="background:#FECDD3;"></button>
      <button type="button" class="margin-note-hl-btn" data-color="#BAE6FD" title="Azul Claro" style="background:#BAE6FD;"></button>
      <button type="button" class="margin-note-btn mn-hl-clear" title="Remover realce" style="font-size:10px; padding:2px 3px;">✕</button>
      <span style="width:1px; height:14px; background:var(--border-color); display:inline-block; margin:0 2px;"></span>
      <button type="button" class="margin-note-btn mn-stamps-btn" title="Inserir Selos de Estudo" style="font-size:11px; padding:2px 5px;">🏷️ Selos</button>
    </div>
    <div class="margin-note-editor" contenteditable="true" style="font-size:${currentSize}; font-family:${currentFont};" placeholder="Escreva a sua nota livre aqui...">${note.html || ''}</div>
    <div class="margin-note-footer">
      <button type="button" class="margin-note-delete-btn">
        <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"/></svg>
        Apagar
      </button>
      <span class="margin-note-save-status">✓ Guardado</span>
    </div>
  `;

  const fontSelect = block.querySelector('.margin-note-font-select');
  const sizeSelect = block.querySelector('.margin-note-size-select:not(.margin-note-font-select)');
  const editor = block.querySelector('.margin-note-editor');
  const statusEl = block.querySelector('.margin-note-save-status');
  const dragHandle = block.querySelector('.margin-note-drag-handle');
  const vBadgeEl = block.querySelector('.margin-note-verse-badge');

  // Colar sempre texto limpo sem cor de background dentro da caixa de nota
  editor.addEventListener('paste', (e) => {
    e.preventDefault();
    const plain = (e.clipboardData && e.clipboardData.getData('text/plain')) || '';
    if (plain) {
      document.execCommand('insertHTML', false, escapeHtml(plain).replace(/\n/g, '<br>'));
    }
  });

  // Tipo de Fonte
  if (fontSelect) {
    fontSelect.addEventListener('change', () => {
      editor.style.fontFamily = fontSelect.value;
      saveMarginNote(note.id, editor.innerHTML, sizeSelect.value, fontSelect.value);
      if (statusEl) statusEl.textContent = '✓ Guardado';
      updateMarginColumnMinHeight();
    });
  }

  // Selecionar esta caixa ao clicar/focar
  block.addEventListener('mousedown', () => {
    document.querySelectorAll('.margin-note-block.is-selected').forEach(b => {
      if (b !== block) b.classList.remove('is-selected');
    });
    block.classList.add('is-selected');
  });

  // Arrastar caixa livremente (Mouse, Touch ou Apple Pencil via Pointer Events)
  if (dragHandle) {
    dragHandle.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      const marginCol = document.getElementById('bible-margin-column');
      if (!marginCol) return;

      block.classList.add('is-dragging');
      const startX = e.clientX;
      const startY = e.clientY;
      const origLeft = parseInt(block.style.left, 10) || 14;
      const origTop = parseInt(block.style.top, 10) || 54;

      const onMove = (ev) => {
        const dx = ev.clientX - startX;
        const dy = ev.clientY - startY;
        const maxL = Math.max(8, marginCol.clientWidth - block.offsetWidth - 6);
        const newLeft = Math.max(8, Math.min(maxL, Math.round(origLeft + dx)));
        const newTop = Math.max(52, Math.round(origTop + dy));
        block.style.left = `${newLeft}px`;
        block.style.top = `${newTop}px`;
        const liveAnchor = computeVerseAnchorForTop(newTop);
        if (vBadgeEl && liveAnchor.anchorVerse) vBadgeEl.textContent = `v.${liveAnchor.anchorVerse}`;
        updateMarginColumnMinHeight();
      };

      const onUp = () => {
        document.removeEventListener('pointermove', onMove);
        document.removeEventListener('pointerup', onUp);
        block.classList.remove('is-dragging');
        const finalLeft = parseInt(block.style.left, 10) || 14;
        const finalTop = parseInt(block.style.top, 10) || 54;
        saveMarginNotePosition(note.id, finalLeft, finalTop, block.offsetWidth);
      };

      document.addEventListener('pointermove', onMove);
      document.addEventListener('pointerup', onUp);
    });
  }

  // Guardar largura se o utilizador redimensionar a caixa
  block.addEventListener('mouseup', () => {
    const curW = block.offsetWidth;
    if (curW && Math.abs(curW - (note.width || 240)) > 4) {
      note.width = curW;
      saveMarginNotePosition(note.id, parseInt(block.style.left, 10) || 14, parseInt(block.style.top, 10) || 0, curW);
    }
  });

  // Impedir que cliques nos botões da toolbar tirem a seleção do texto
  block.querySelectorAll('.margin-note-btn, .margin-note-hl-btn').forEach(btn => {
    btn.addEventListener('mousedown', (e) => e.preventDefault());
  });

  // Tamanho
  sizeSelect.addEventListener('change', () => {
    editor.style.fontSize = sizeSelect.value;
    saveMarginNote(note.id, editor.innerHTML, sizeSelect.value);
    if (statusEl) statusEl.textContent = '✓ Guardado';
    updateMarginColumnMinHeight();
  });

  // Bold / Italic / Underline
  block.querySelector('.mn-bold').addEventListener('click', (e) => {
    e.preventDefault(); editor.focus(); document.execCommand('bold', false, null);
    saveMarginNote(note.id, editor.innerHTML, sizeSelect.value);
  });
  block.querySelector('.mn-italic').addEventListener('click', (e) => {
    e.preventDefault(); editor.focus(); document.execCommand('italic', false, null);
    saveMarginNote(note.id, editor.innerHTML, sizeSelect.value);
  });
  block.querySelector('.mn-underline').addEventListener('click', (e) => {
    e.preventDefault(); editor.focus(); document.execCommand('underline', false, null);
    saveMarginNote(note.id, editor.innerHTML, sizeSelect.value);
  });

  // Alinhamento: Esquerda, Centro e Direita
  block.querySelector('.mn-align-left').addEventListener('click', (e) => {
    e.preventDefault(); editor.focus(); document.execCommand('justifyLeft', false, null);
    saveMarginNote(note.id, editor.innerHTML, sizeSelect.value);
  });
  block.querySelector('.mn-align-center').addEventListener('click', (e) => {
    e.preventDefault(); editor.focus(); document.execCommand('justifyCenter', false, null);
    saveMarginNote(note.id, editor.innerHTML, sizeSelect.value);
  });
  block.querySelector('.mn-align-right').addEventListener('click', (e) => {
    e.preventDefault(); editor.focus(); document.execCommand('justifyRight', false, null);
    saveMarginNote(note.id, editor.innerHTML, sizeSelect.value);
  });

  // Marcadores de cor dentro da nota
  block.querySelectorAll('.margin-note-hl-btn').forEach(btn => {
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      editor.focus();
      const color = btn.dataset.color;
      let success = document.execCommand('hiliteColor', false, color);
      if (!success) document.execCommand('backColor', false, color);
      saveMarginNote(note.id, editor.innerHTML, sizeSelect.value);
    });
  });

  block.querySelector('.mn-hl-clear').addEventListener('click', (e) => {
    e.preventDefault();
    editor.focus();
    document.execCommand('hiliteColor', false, 'transparent');
    document.execCommand('backColor', false, 'transparent');
    saveMarginNote(note.id, editor.innerHTML, sizeSelect.value);
  });

  // Botão "Selos" dentro da caixa de nota da Bíblia
  const btnMnStamps = block.querySelector('.mn-stamps-btn');
  if (btnMnStamps) {
    btnMnStamps.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      openBibleMarginStampsPopover(btnMnStamps, editor, () => {
        saveMarginNote(note.id, editor.innerHTML, sizeSelect.value);
        if (statusEl) statusEl.textContent = '✓ Guardado';
        updateMarginColumnMinHeight();
      });
    });
  }

  // Auto-save ao digitar
  let saveTimer = null;
  editor.addEventListener('input', () => {
    if (statusEl) statusEl.textContent = 'A guardar...';
    updateMarginColumnMinHeight();
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      saveMarginNote(note.id, editor.innerHTML, sizeSelect.value);
      if (statusEl) statusEl.textContent = '✓ Guardado';
    }, 500);
  });

  // Apagar nota
  block.querySelector('.margin-note-delete-btn').addEventListener('click', (e) => {
    e.stopPropagation();
    deleteMarginNote(note.id);
    block.remove();
    updateMarginColumnMinHeight();
    const key = `${ASCD.currentBibleBook}_${ASCD.currentBibleChapter}`;
    const remaining = ASCD.bibleMarginNotes[key] || [];
    const hint = document.getElementById('bible-margin-hint');
    if (hint && remaining.length === 0) hint.style.display = 'flex';
  });

  return block;
}

function saveMarginNotePosition(noteId, left, top, width) {
  const key = `${ASCD.currentBibleBook}_${ASCD.currentBibleChapter}`;
  if (!ASCD.bibleMarginNotes[key]) return;
  const idx = ASCD.bibleMarginNotes[key].findIndex(n => n.id === noteId);
  if (idx !== -1) {
    const marginCol = document.getElementById('bible-margin-column');
    const colW = marginCol ? Math.max(1, marginCol.clientWidth) : 360;
    const anchor = computeVerseAnchorForTop(top);
    ASCD.bibleMarginNotes[key][idx].left = left;
    ASCD.bibleMarginNotes[key][idx].leftRatio = Number((left / colW).toFixed(3));
    ASCD.bibleMarginNotes[key][idx].top = top;
    ASCD.bibleMarginNotes[key][idx].anchorVerse = anchor.anchorVerse;
    ASCD.bibleMarginNotes[key][idx].anchorOffsetRatio = anchor.anchorOffsetRatio;
    if (width) ASCD.bibleMarginNotes[key][idx].width = width;
    ASCD.bibleMarginNotes[key][idx].updatedAt = new Date().toISOString();
  }
  saveBibleMarginNotes();
}

function saveMarginNote(noteId, html, fontSize = null, fontFamily = null) {
  const key = `${ASCD.currentBibleBook}_${ASCD.currentBibleChapter}`;
  if (!ASCD.bibleMarginNotes[key]) ASCD.bibleMarginNotes[key] = [];
  const idx = ASCD.bibleMarginNotes[key].findIndex(n => n.id === noteId);
  if (idx !== -1) {
    ASCD.bibleMarginNotes[key][idx].html = html;
    if (fontSize) ASCD.bibleMarginNotes[key][idx].fontSize = fontSize;
    if (fontFamily) ASCD.bibleMarginNotes[key][idx].fontFamily = fontFamily;
    ASCD.bibleMarginNotes[key][idx].updatedAt = new Date().toISOString();
  }
  saveBibleMarginNotes();
}

function deleteMarginNote(noteId) {
  const key = `${ASCD.currentBibleBook}_${ASCD.currentBibleChapter}`;
  if (!ASCD.bibleMarginNotes[key]) return;
  ASCD.bibleMarginNotes[key] = ASCD.bibleMarginNotes[key].filter(n => n.id !== noteId);
  saveBibleMarginNotes();
}

/**
 * ==========================================================================
 * NAVEGAÇÃO ENTRE ABAS
 * ==========================================================================
 */
function setupNavigation() {
  const navButtons = document.querySelectorAll('.nav-btn');
  navButtons.forEach(btn => {
    btn.addEventListener('click', () => {
      const tab = btn.getAttribute('data-tab');
      if (tab) showTab(tab);
    });
  });

  const btnToggleSplit = document.getElementById('btn-toggle-split');
  if (btnToggleSplit) {
    btnToggleSplit.addEventListener('click', toggleSplitScreen);
  }

  const btnExportDb = document.getElementById('btn-export-database-sheets');
  if (btnExportDb) {
    btnExportDb.addEventListener('click', openSheetsSyncModal);
  }

  // Botão de Recolher/Expandir Barra Lateral (Mais espaço no iPad)
  const btnToggleSidebar = document.getElementById('btn-toggle-sidebar');
  if (btnToggleSidebar) {
    btnToggleSidebar.addEventListener('click', () => {
      const layout = document.querySelector('.app-layout');
      if (!layout) return;
      const isCollapsed = layout.classList.toggle('sidebar-collapsed');
      btnToggleSidebar.classList.toggle('is-collapsed', isCollapsed);
      btnToggleSidebar.title = isCollapsed ? 'Mostrar Barra Lateral' : 'Ocultar Barra Lateral (Mais espaço no iPad)';
      showToast(isCollapsed ? 'Barra lateral recolhida (Ecrã expandido)' : 'Barra lateral visível');

    });
  }

  // Botão de Guia de Otimização no iPad
  const btnIpadGuide = document.getElementById('btn-ipad-guide');
  if (btnIpadGuide) {
    btnIpadGuide.addEventListener('click', () => {
      const modal = document.getElementById('ipad-guide-modal');
      if (modal) modal.classList.add('open');
    });
  }

  // Botão de Forçar Atualização / Limpar Cache
  const btnForceUpdate = document.getElementById('btn-force-update-app');
  if (btnForceUpdate) {
    btnForceUpdate.addEventListener('click', async () => {
      showToast('🔄 A limpar cache e a atualizar para a versão mais recente...');
      try {
        if ('caches' in window) {
          const names = await caches.keys();
          await Promise.all(names.map(name => caches.delete(name)));
        }
        if ('serviceWorker' in navigator) {
          const registrations = await navigator.serviceWorker.getRegistrations();
          await Promise.all(registrations.map(r => r.unregister()));
        }
      } catch (err) {}
      setTimeout(() => {
        window.location.reload(true);
      }, 500);
    });
  }

  // Botão Flutuante Global de Sair do Ecrã Inteiro
  const btnGlobalExitFs = document.getElementById('global-exit-fullscreen-btn');
  if (btnGlobalExitFs) {
    const handleGlobalExit = (e) => {
      if (e) {
        e.preventDefault();
        e.stopPropagation();
      }
      exitAllFullscreens();
      showToast('Modo normal restaurado.');
    };
    btnGlobalExitFs.addEventListener('click', handleGlobalExit);
    btnGlobalExitFs.addEventListener('touchend', handleGlobalExit, { passive: false });
    btnGlobalExitFs.addEventListener('pointerup', handleGlobalExit);
  }
}

function showTab(tabId) {
  // Salvar os dados da aba atual antes de mudar para não perder o que foi escrito!
  if (ASCD.activeTab === 'journal') {
    saveCurrentJournalEntry(false);
  } else if (ASCD.activeTab === 'biblia') {
    saveCurrentBiblePageStudy(false);
  }

  // Sair de qualquer modo de ecrã inteiro ao mudar de aba
  if (document.body.classList.contains('ascd-in-fullscreen') || document.querySelector('.text-section-fullscreen, .bible-fullscreen-active, .devo-fullscreen-active')) {
    exitAllFullscreens();
  }

  ASCD.activeTab = tabId;

  // Se mudar para outra aba que não seja a Bíblia e a tela dividida estiver aberta, fecha a tela dividida
  if (tabId !== 'biblia' && ASCD.isSplitView) {
    toggleSplitScreen();
  }

  document.querySelectorAll('.nav-btn').forEach(btn => {
    btn.classList.toggle('active', btn.getAttribute('data-tab') === tabId);
  });

  document.querySelectorAll('.app-section').forEach(sec => {
    sec.classList.remove('active');
  });

  const targetSec = document.getElementById(`sec-${tabId}`);
  if (targetSec) {
    targetSec.classList.add('active');
  }

  // Ações ao abrir abas específicas
  if (tabId === 'journal') {
    renderCalendar();
    loadJournalEntryForDate(ASCD.currentJournalDate);
    renderJournalHistoryList();
  } else if (tabId === 'devocional') {
    renderCurrentDevotional();
  } else if (tabId === 'sermoes') {
    renderSermonsList();
  } else if (tabId === 'notas') {
    renderNotesList();
  }

  // Fechar menu mobile se aberto
  const sidebar = document.querySelector('.app-sidebar');
  if (sidebar && sidebar.classList.contains('mobile-open')) {
    sidebar.classList.remove('mobile-open');
  }
}

/**
 * ==========================================================================
 * BARRAS DE FORMATAÇÃO DE TEXTO (NOTAS, SERMÕES, DIÁRIO, LATERAL BÍBLICA E SPLIT)
 * Inclui: Fontes, Tamanhos, Negrito (B), Itálico (I), Sublinhado (U) e
 * 4 Cores de Marca-Texto Claros (Verde, Amarelo, Vermelho e Azul Claros)
 * ==========================================================================
 */
function setupTextToolbars() {
  // 1. Caderno de Notas
  setupEditorToolbar({
    prefix: 'fmt',
    editorId: 'edit-note-content',
    hlPrefix: 'hl'
  });

  // 2. Anotações de Sermões
  setupEditorToolbar({
    prefix: 'sfmt',
    editorId: 'edit-sermon-content',
    hlPrefix: 'shl'
  });

  // 3. Journaling Diário
  setupEditorToolbar({
    prefix: 'jfmt',
    editorId: 'journal-prayer-editor',
    hlPrefix: 'jhl'
  });

  // 4. Modo Dividido (Split View)
  setupEditorToolbar({
    prefix: 'split-fmt',
    editorId: 'split-text-editor',
    hlPrefix: 'split-hl'
  });

  // 5. Notas Livres na Lateral da Bíblia
  setupEditorToolbar({
    prefix: 'bside',
    editorId: 'bible-side-text-editor',
    hlPrefix: 'bside-hl'
  });
}

function setupEditorToolbar({ prefix, editorId, hlPrefix }) {
  const editor = document.getElementById(editorId);
  if (!editor) return;

  // 1. Família da Fonte
  const fontSelect = document.getElementById(`${prefix}-font-family`);
  if (fontSelect) {
    fontSelect.addEventListener('change', (e) => {
      applyFontFamily(editor, e.target.value);
    });
  }

  // 2. Tamanho da Fonte
  const sizeSelect = document.getElementById(`${prefix}-font-size`);
  if (sizeSelect) {
    sizeSelect.addEventListener('change', (e) => {
      applyFontSize(editor, e.target.value);
    });
  }

  // 3. Negrito (Bold)
  const btnBold = document.getElementById(`${prefix}-btn-bold`);
  if (btnBold) {
    btnBold.addEventListener('click', (e) => {
      e.preventDefault();
      editor.focus();
      document.execCommand('bold', false, null);
      updateToolbarActiveState(prefix);
    });
  }

  // 4. Itálico (Italic)
  const btnItalic = document.getElementById(`${prefix}-btn-italic`);
  if (btnItalic) {
    btnItalic.addEventListener('click', (e) => {
      e.preventDefault();
      editor.focus();
      document.execCommand('italic', false, null);
      updateToolbarActiveState(prefix);
    });
  }

  // 5. Sublinhar (Underline)
  const btnUnderline = document.getElementById(`${prefix}-btn-underline`);
  if (btnUnderline) {
    btnUnderline.addEventListener('click', (e) => {
      e.preventDefault();
      editor.focus();
      document.execCommand('underline', false, null);
      updateToolbarActiveState(prefix);
    });
  }

  // 6. As 4 Cores de Marca-Texto Claros (Pastel): Verde, Amarelo, Vermelho e Azul
  const btnHlGreen = document.getElementById(`${hlPrefix}-color-green`);
  const btnHlYellow = document.getElementById(`${hlPrefix}-color-yellow`);
  const btnHlRed = document.getElementById(`${hlPrefix}-color-red`);
  const btnHlBlue = document.getElementById(`${hlPrefix}-color-blue`);
  const btnHlClear = document.getElementById(`${hlPrefix}-color-clear`);

  if (btnHlGreen) {
    btnHlGreen.addEventListener('click', (e) => {
      e.preventDefault();
      applyTextHighlight(editor, '#BBF7D0');
      showToast('🖍️ Marca-texto Verde Claro aplicado');
    });
  }

  if (btnHlYellow) {
    btnHlYellow.addEventListener('click', (e) => {
      e.preventDefault();
      applyTextHighlight(editor, '#FEF08A');
      showToast('🖍️ Marca-texto Amarelo Claro aplicado');
    });
  }

  if (btnHlRed) {
    btnHlRed.addEventListener('click', (e) => {
      e.preventDefault();
      applyTextHighlight(editor, '#FECDD3');
      showToast('🖍️ Marca-texto Vermelho Claro aplicado');
    });
  }

  if (btnHlBlue) {
    btnHlBlue.addEventListener('click', (e) => {
      e.preventDefault();
      applyTextHighlight(editor, '#BAE6FD');
      showToast('🖍️ Marca-texto Azul Claro aplicado');
    });
  }

  if (btnHlClear) {
    btnHlClear.addEventListener('click', (e) => {
      e.preventDefault();
      applyTextHighlight(editor, 'transparent');
      showToast('Marcação removida');
    });
  }

  // 7. Botão de Ecrã Inteiro / Foco no Editor de Texto
  const btnFullscreen = document.getElementById(`${prefix}-btn-fullscreen`);
  if (btnFullscreen) {
    btnFullscreen.addEventListener('click', (e) => {
      e.preventDefault();
      const wrapper = editor.closest('.note-section-block, .journal-section-block') || editor.parentElement;
      if (wrapper) {
        toggleTextFullscreen(wrapper, btnFullscreen);
      }
    });
  }

  // Atualizar botões ativos ao digitar ou mover o cursor
  editor.addEventListener('keyup', () => updateToolbarActiveState(prefix));
  editor.addEventListener('mouseup', () => updateToolbarActiveState(prefix));

  // Limpar formatação de texto colado de fontes externas (Word, browser, email, etc.)
  // Mantém negrito, itálico, sublinhado e cores de destaque, mas remove font-family e font-size externos
  editor.addEventListener('paste', (e) => {
    e.preventDefault();
    let html = '';
    if (e.clipboardData && e.clipboardData.getData('text/html')) {
      html = e.clipboardData.getData('text/html');
    } else if (e.clipboardData && e.clipboardData.getData('text/plain')) {
      html = escapeHtml(e.clipboardData.getData('text/plain')).replace(/\n/g, '<br>');
    }
    // Limpar estilos de fonte externos, preservar negrito/itálico/sublinhado/marcações de cor
    html = cleanPastedHtml(html);
    document.execCommand('insertHTML', false, html);
    updateToolbarActiveState(prefix);
  });
}

/**
 * Limpa HTML colado de fontes externas (Word, browser, email).
 * Remove font-family, font-size, color, margin, padding externos.
 * Preserva: negrito, itálico, sublinhado, cores de fundo (marcações da app).
 */
function cleanPastedHtml(html) {
  // Remover tags de Word/Office e comentários
  html = html.replace(/<!--[\s\S]*?-->/g, '');
  html = html.replace(/<o:p[\s\S]*?<\/o:p>/gi, '');
  html = html.replace(/<\/?o:[^>]*>/gi, '');
  html = html.replace(/<\/?w:[^>]*>/gi, '');
  html = html.replace(/<\/?m:[^>]*>/gi, '');

  // Criar elemento temporário para processar o DOM
  const temp = document.createElement('div');
  temp.innerHTML = html;

  // Percorrer todos os elementos e limpar estilos externos
  temp.querySelectorAll('*').forEach(el => {
    // Preservar apenas estilos relevantes da app
    const bg = el.style.backgroundColor;
    const fw = el.style.fontWeight;
    const fs = el.style.fontStyle;
    const td = el.style.textDecoration;
    const ff = el.style.fontFamily;   // vem da app se definido pelo utilizador
    const fz = el.style.fontSize;     // vem da app se definido pelo utilizador

    // Limpar todos os atributos de estilo problemáticos externos
    el.removeAttribute('style');
    el.removeAttribute('class');
    el.removeAttribute('lang');
    el.removeAttribute('xml:lang');

    // Nunca copiar cor de fundo (background-color) de texto colado
    if (fw === 'bold' || fw === '700' || fw === '600') el.style.fontWeight = 'bold';
    if (fs === 'italic') el.style.fontStyle = 'italic';
    if (td && td.includes('underline')) el.style.textDecoration = 'underline';
  });

  // Remover tags vazias e wrappers desnecessários do Word
  const cleanHtml = temp.innerHTML
    .replace(/<span[^>]*>\s*<\/span>/gi, '')
    .replace(/<p[^>]*>\s*<\/p>/gi, '')
    .replace(/<div[^>]*>\s*<\/div>/gi, '');

  return cleanHtml;
}

function updateToolbarActiveState(prefix) {
  const btnBold = document.getElementById(`${prefix}-btn-bold`);
  const btnItalic = document.getElementById(`${prefix}-btn-italic`);
  const btnUnderline = document.getElementById(`${prefix}-btn-underline`);

  try {
    if (btnBold) btnBold.classList.toggle('active', document.queryCommandState('bold'));
    if (btnItalic) btnItalic.classList.toggle('active', document.queryCommandState('italic'));
    if (btnUnderline) btnUnderline.classList.toggle('active', document.queryCommandState('underline'));
  } catch (_) {}
}

function applyFontFamily(editor, fontFamily) {
  editor.focus();
  const sel = window.getSelection();

  if (sel.rangeCount > 0 && !sel.isCollapsed && editor.contains(sel.getRangeAt(0).commonAncestorContainer)) {
    // Tem texto seleccionado: aplica só à selecção
    const range = sel.getRangeAt(0);
    const span = document.createElement('span');
    span.style.fontFamily = fontFamily;
    try {
      span.appendChild(range.extractContents());
      range.insertNode(span);
      sel.selectAllChildren(span);
    } catch (_) {
      document.execCommand('fontName', false, fontFamily);
    }
  } else {
    // Nada seleccionado: aplica ao editor todo (incluindo texto colado)
    editor.style.fontFamily = fontFamily;
    // Também aplica a todos os spans/elementos filhos que tenham font-family definido externamente
    editor.querySelectorAll('[style*="font-family"]').forEach(el => {
      el.style.fontFamily = fontFamily;
    });
  }
}

function applyFontSize(editor, size) {
  editor.focus();
  const sel = window.getSelection();

  if (sel.rangeCount > 0 && !sel.isCollapsed && editor.contains(sel.getRangeAt(0).commonAncestorContainer)) {
    // Tem texto seleccionado: aplica só à selecção
    const range = sel.getRangeAt(0);
    const span = document.createElement('span');
    span.style.fontSize = size;
    try {
      span.appendChild(range.extractContents());
      range.insertNode(span);
      sel.selectAllChildren(span);
    } catch (_) {
      document.execCommand('fontSize', false, '4');
    }
  } else {
    // Nada seleccionado: aplica ao editor todo (incluindo texto colado)
    editor.style.fontSize = size;
    // Também aplica a todos os spans/elementos filhos que tenham font-size definido externamente
    editor.querySelectorAll('[style*="font-size"]').forEach(el => {
      el.style.fontSize = size;
    });
  }
}

function applyTextHighlight(editor, color) {
  editor.focus();
  const sel = window.getSelection();
  if (!sel.rangeCount) return;

  const range = sel.getRangeAt(0);
  if (!editor.contains(range.commonAncestorContainer)) {
    return;
  }

  if (color === 'transparent' || !color) {
    document.execCommand('hiliteColor', false, 'transparent');
    document.execCommand('backColor', false, 'transparent');
  } else {
    let success = document.execCommand('hiliteColor', false, color);
    if (!success) {
      success = document.execCommand('backColor', false, color);
    }

    if (!success && !sel.isCollapsed) {
      const span = document.createElement('span');
      span.style.backgroundColor = color;
      span.style.padding = '2px 4px';
      span.style.borderRadius = '3px';
      try {
        span.appendChild(range.extractContents());
        range.insertNode(span);
      } catch (_) {}
    }
  }
}

/**
 * ==========================================================================
 * LEITOR BÍBLICO E INTEGRAÇÃO COM NOTAS
 * ==========================================================================
 */
function setupBibleReader() {
  // 1. Dropdown de Versões Bíblicas (BPT, NTLH, AA)
  const versionSelect = document.getElementById('bible-version-select');
  if (versionSelect) {
    versionSelect.innerHTML = BIBLE_VERSIONS.map(v => `
      <option value="${v.id}" ${v.id === ASCD.currentBibleVersion ? 'selected' : ''}>${v.shortName} - ${v.name}</option>
    `).join('');

    versionSelect.addEventListener('change', (e) => {
      ASCD.currentBibleVersion = e.target.value;
      try {
        localStorage.setItem('ascd_bible_version', ASCD.currentBibleVersion);
      } catch (err) {}
      loadBibleChapter(ASCD.currentBibleBook, ASCD.currentBibleChapter);
      const vObj = BIBLE_VERSIONS.find(v => v.id === ASCD.currentBibleVersion);
      if (vObj) {
        showToast(`📖 Tradução alterada para: ${vObj.shortName} (${vObj.name})`);
      }
    });
  }

  // 2. Dropdown de Livros Bíblicos (66 Livros organizados por Testamento)
  const bookSelect = document.getElementById('bible-book-select');
  if (bookSelect) {
    const atBooks = BIBLE_BOOKS.filter(b => b.test === 'AT');
    const ntBooks = BIBLE_BOOKS.filter(b => b.test === 'NT');

    bookSelect.innerHTML = `
      <optgroup label="— Antigo Testamento (39 Livros) —">
        ${atBooks.map(b => `<option value="${b.id}" ${b.id === ASCD.currentBibleBook ? 'selected' : ''}>${b.name}</option>`).join('')}
      </optgroup>
      <optgroup label="— Novo Testamento (27 Livros) —">
        ${ntBooks.map(b => `<option value="${b.id}" ${b.id === ASCD.currentBibleBook ? 'selected' : ''}>${b.name}</option>`).join('')}
      </optgroup>
    `;

    bookSelect.addEventListener('change', (e) => {
      const newBook = e.target.value;
      loadBibleChapter(newBook, 1);
    });
  }

  // 3. Dropdown de Capítulos
  const chapterSelect = document.getElementById('bible-chapter-select');
  if (chapterSelect) {
    chapterSelect.addEventListener('change', (e) => {
      const newChap = parseInt(e.target.value, 10) || 1;
      loadBibleChapter(ASCD.currentBibleBook, newChap);
    });
  }

  // 4. Botões de Navegação Anterior / Próximo (Topo e Fundo)
  const prevBtnTop = document.getElementById('btn-prev-chapter');
  if (prevBtnTop) prevBtnTop.addEventListener('click', navigateToPreviousChapter);

  const nextBtnTop = document.getElementById('btn-next-chapter');
  if (nextBtnTop) nextBtnTop.addEventListener('click', navigateToNextChapter);

  const prevBtnBottom = document.getElementById('btn-bottom-prev-chap');
  if (prevBtnBottom) {
    prevBtnBottom.addEventListener('click', () => {
      navigateToPreviousChapter();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });
  }

  const nextBtnBottom = document.getElementById('btn-bottom-next-chap');
  if (nextBtnBottom) {
    nextBtnBottom.addEventListener('click', () => {
      navigateToNextChapter();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });
  }

  // 5. Inicializar Leitor com valores correntes
  loadBibleChapter(ASCD.currentBibleBook, ASCD.currentBibleChapter);

  // 6. Campo de Pesquisa Bíblica
  const searchInput = document.getElementById('bible-search-input');
  if (searchInput) {
    searchInput.addEventListener('input', (e) => {
      const q = e.target.value.trim().toLowerCase();
      if (q.length > 2) {
        performBibleSearch(q);
      } else if (q.length === 0) {
        loadBibleChapter(ASCD.currentBibleBook, ASCD.currentBibleChapter);
      }
    });
  }

  // 7. Botão de Alternar Notas Livres na Lateral do Texto Bíblico
  const btnBibleToggleNotes = document.getElementById('bible-btn-toggle-notes');
  if (btnBibleToggleNotes) {
    btnBibleToggleNotes.addEventListener('click', () => {
      toggleBibleSideNotes();
    });
  }

  const btnCloseSideNotes = document.getElementById('btn-toggle-bible-side-notes');
  if (btnCloseSideNotes) {
    btnCloseSideNotes.addEventListener('click', () => {
      toggleBibleSideNotes(false);
    });
  }

  // Auto-salvamento com debounce ao digitar no editor de notas laterais da Bíblia
  const sideEditor = document.getElementById('bible-side-text-editor');
  if (sideEditor) {
    let sideAutoSaveTimer = null;
    sideEditor.addEventListener('input', () => {
      const statusEl = document.getElementById('bible-side-notes-status');
      if (statusEl) statusEl.textContent = 'A guardar...';
      clearTimeout(sideAutoSaveTimer);
      sideAutoSaveTimer = setTimeout(() => {
        saveCurrentBiblePageStudy(false);
      }, 500);
    });
  }

  // Restaurar preferência de exibição das notas laterais (visível por padrão)
  try {
    const savedSidePref = localStorage.getItem('ascd_bible_side_notes_visible');
    if (savedSidePref === '0') {
      toggleBibleSideNotes(false);
    }
  } catch (_) {}

  // 8. Botão de Ecrã Inteiro no Leitor Bíblico
  const btnBibleFs = document.getElementById('bible-btn-fullscreen');
  if (btnBibleFs) {
    btnBibleFs.addEventListener('click', (e) => {
      e.preventDefault();
      toggleBibleFullscreen();
    });
  }

  // 9. Controlo de Tamanho do Texto da Bíblia (A− / A+)
  let bibleFontSize = 17;
  try {
    const savedFs = parseInt(localStorage.getItem('ascd_bible_font_size'), 10);
    if (savedFs >= 13 && savedFs <= 34) bibleFontSize = savedFs;
  } catch (_) {}

  const applyBibleFontSize = (size) => {
    bibleFontSize = Math.min(34, Math.max(13, size));
    document.documentElement.style.setProperty('--bible-font-size', `${bibleFontSize}px`);
    const lbl = document.getElementById('bible-font-size-label');
    if (lbl) lbl.textContent = `${bibleFontSize}px`;
    try { localStorage.setItem('ascd_bible_font_size', String(bibleFontSize)); } catch (_) {}
    requestAnimationFrame(() => {
      if (typeof repositionMarginNotes === 'function') repositionMarginNotes();
    });
  };

  applyBibleFontSize(bibleFontSize);

  const btnFontDec = document.getElementById('bible-font-dec');
  const btnFontInc = document.getElementById('bible-font-inc');
  if (btnFontDec) btnFontDec.addEventListener('click', () => applyBibleFontSize(bibleFontSize - 2));
  if (btnFontInc) btnFontInc.addEventListener('click', () => applyBibleFontSize(bibleFontSize + 2));
}

function toggleBibleSideNotes(forceState = null) {
  const container = document.querySelector('.bible-reader-container');
  const sideCol = document.getElementById('bible-side-notes-column');
  const btnToggle = document.getElementById('bible-btn-toggle-notes');
  if (!sideCol) return;

  const isCurrentlyHidden = sideCol.classList.contains('is-hidden');
  const shouldShow = (forceState !== null) ? forceState : isCurrentlyHidden;

  if (shouldShow) {
    sideCol.classList.remove('is-hidden');
    if (container) container.classList.add('has-side-notes');
    if (btnToggle) btnToggle.classList.add('is-active');
    try { localStorage.setItem('ascd_bible_side_notes_visible', '1'); } catch (_) {}
  } else {
    saveCurrentBiblePageStudy(false);
    sideCol.classList.add('is-hidden');
    if (container) container.classList.remove('has-side-notes');
    if (btnToggle) btnToggle.classList.remove('is-active');
    try { localStorage.setItem('ascd_bible_side_notes_visible', '0'); } catch (_) {}
  }
}

function updateChapterDropdown(bookId, selectedChap = 1) {
  const chapterSelect = document.getElementById('bible-chapter-select');
  const book = BIBLE_BOOKS.find(b => b.id === bookId) || BIBLE_BOOKS[0];
  if (!chapterSelect || !book) return;

  const validChap = Math.min(Math.max(1, selectedChap), book.chapters);

  if (chapterSelect.dataset.bookId !== bookId || chapterSelect.options.length !== book.chapters) {
    let html = '';
    for (let i = 1; i <= book.chapters; i++) {
      html += `<option value="${i}">Capítulo ${i}</option>`;
    }
    chapterSelect.innerHTML = html;
    chapterSelect.dataset.bookId = bookId;
  }
  chapterSelect.value = validChap;
}

function updateBibleNavigationButtons(book, chap) {
  const prevBtnTop = document.getElementById('btn-prev-chapter');
  const nextBtnTop = document.getElementById('btn-next-chapter');
  const prevBtnBottom = document.getElementById('btn-bottom-prev-chap');
  const nextBtnBottom = document.getElementById('btn-bottom-next-chap');
  const indicator = document.getElementById('bible-bottom-chap-indicator');

  if (indicator) {
    indicator.textContent = `${book.name} — Capítulo ${chap} de ${book.chapters}`;
  }

  const bookIndex = BIBLE_BOOKS.findIndex(b => b.id === book.id);
  const isFirst = (bookIndex === 0 && chap === 1);
  const isLast = (bookIndex === BIBLE_BOOKS.length - 1 && chap === book.chapters);

  [prevBtnTop, prevBtnBottom].forEach(btn => {
    if (btn) btn.disabled = isFirst;
  });
  [nextBtnTop, nextBtnBottom].forEach(btn => {
    if (btn) btn.disabled = isLast;
  });
}

function navigateToPreviousChapter() {
  const currentBook = BIBLE_BOOKS.find(b => b.id === ASCD.currentBibleBook) || BIBLE_BOOKS[0];
  const currentChap = ASCD.currentBibleChapter;

  if (currentChap > 1) {
    loadBibleChapter(currentBook.id, currentChap - 1);
  } else {
    const bookIdx = BIBLE_BOOKS.findIndex(b => b.id === currentBook.id);
    if (bookIdx > 0) {
      const prevBook = BIBLE_BOOKS[bookIdx - 1];
      loadBibleChapter(prevBook.id, prevBook.chapters);
    }
  }
}

function navigateToNextChapter() {
  const currentBook = BIBLE_BOOKS.find(b => b.id === ASCD.currentBibleBook) || BIBLE_BOOKS[0];
  const currentChap = ASCD.currentBibleChapter;

  if (currentChap < currentBook.chapters) {
    loadBibleChapter(currentBook.id, currentChap + 1);
  } else {
    const bookIdx = BIBLE_BOOKS.findIndex(b => b.id === currentBook.id);
    if (bookIdx < BIBLE_BOOKS.length - 1) {
      const nextBook = BIBLE_BOOKS[bookIdx + 1];
      loadBibleChapter(nextBook.id, 1);
    }
  }
}

async function loadBibleChapter(bookId, chapterNum) {
  // Se o modo dividido estiver ativo, salva automaticamente as anotações do capítulo anterior
  if (ASCD.isSplitView) {
    saveCurrentBiblePageStudy(false);
  }

  const book = BIBLE_BOOKS.find(b => b.id === bookId) || BIBLE_BOOKS[0];
  const validChap = Math.min(Math.max(1, chapterNum), book.chapters);

  ASCD.currentBibleBook = book.id;
  ASCD.currentBibleChapter = validChap;

  // Guardar última passagem lida para reabrir sempre no mesmo local
  try {
    localStorage.setItem('ascd_last_bible_book', book.id);
    localStorage.setItem('ascd_last_bible_chapter', String(validChap));
  } catch (_) {}

  // 1. Sincronizar os seletores do DOM
  const bookSelect = document.getElementById('bible-book-select');
  if (bookSelect && bookSelect.value !== book.id) {
    bookSelect.value = book.id;
  }

  updateChapterDropdown(book.id, validChap);

  const versionSelect = document.getElementById('bible-version-select');
  if (versionSelect && versionSelect.value !== ASCD.currentBibleVersion) {
    versionSelect.value = ASCD.currentBibleVersion;
  }

  // 2. Atualizar cabeçalhos e botões
  const headerTitle = document.getElementById('bible-header-title');
  const headerSub = document.getElementById('bible-header-sub');
  const versionBadge = document.getElementById('bible-header-version-badge');
  const versionFullname = document.getElementById('bible-header-version-fullname');
  const vObj = BIBLE_VERSIONS.find(v => v.id === ASCD.currentBibleVersion) || BIBLE_VERSIONS[0];

  if (headerTitle) headerTitle.textContent = `${book.name} ${validChap}`;
  if (headerSub) headerSub.textContent = getChapterTitle(book, validChap);
  if (versionBadge) versionBadge.textContent = vObj.shortName || ASCD.currentBibleVersion.toUpperCase();
  if (versionFullname) versionFullname.textContent = `${vObj.name || 'Tradução Bíblica'} • Domínio Público`;

  updateBibleNavigationButtons(book, validChap);
  updateBiblePageSavedBadge();

  // 3. Atualizar título do Modo Dividido se ativo
  const splitStudyTitle = document.getElementById('split-study-title');
  if (splitStudyTitle) {
    splitStudyTitle.textContent = `Estudo: ${book.name} ${validChap} (${vObj.shortName || ''})`;
  }
  loadBiblePageNoteIntoSplit();
  renderMarginNotes();

  // 4. Mostrar estado de carregamento se não estiver em cache
  const container = document.getElementById('bible-verses-display');
  const syncData = getBibleChapterData(book.id, validChap, ASCD.currentBibleVersion);

  if (syncData && syncData.verses && syncData.verses.length > 5) {
    renderVersesList(container, syncData);
  } else if (container) {
    container.innerHTML = `
      <div class="bible-loading-state">
        <div class="bible-spinner"></div>
        <div style="font-size:16px; font-weight:700; color:var(--text-primary); margin-bottom:6px;">Carregando ${book.name} ${validChap}...</div>
        <div style="font-size:13px; color:var(--text-muted);">A obter o capítulo completo com todos os versículos (${vObj.shortName})</div>
      </div>
    `;
  }

  // 5. Carregamento assíncrono com garantia de todos os versículos
  const data = await getBibleChapterDataAsync(book.id, validChap, ASCD.currentBibleVersion);

  // Se o usuário mudou de capítulo antes de responder, descarta
  if (ASCD.currentBibleBook !== book.id || ASCD.currentBibleChapter !== validChap) {
    return;
  }

  if (headerSub) {
    headerSub.textContent = data.title || getChapterTitle(book, validChap);
  }

  if (container) {
    if (data.isOfflineNotice) {
      container.innerHTML = `
        <div style="background:var(--bg-surface-elevated); border:1px solid var(--border-color); border-radius:var(--radius-md); padding:28px 24px; text-align:center; margin:20px 0;">
          <div style="font-size:32px; margin-bottom:12px;">📡</div>
          <h4 style="margin:0 0 8px 0; color:var(--text-primary);">Capítulo Completo Disponível Online</h4>
          <p style="font-size:14px; color:var(--text-secondary); max-width:540px; margin:0 auto 18px auto; line-height:1.6;">${data.verses[0].text}</p>
          <button type="button" class="btn btn-primary" onclick="loadBibleChapter('${book.id}', ${validChap})">
            🔄 Tentar Novamente
          </button>
        </div>
      `;
    } else {
      renderVersesList(container, data);
      renderMarginNotes();
    }
  }
}

function renderVersesList(container, data) {
  if (!container || !data || !data.verses) return;
  const ver = ASCD.currentBibleVersion || 'bpt';
  const legacyKey = `${ASCD.currentBibleBook}_${ASCD.currentBibleChapter}`;
  const hlKey = `${ASCD.currentBibleBook}_${ASCD.currentBibleChapter}_${ver}`;
  const verseColors = (ASCD.bibleVerseColors && ASCD.bibleVerseColors[legacyKey]) ? ASCD.bibleVerseColors[legacyKey] : {};
  const textHighlights = (ASCD.bibleTextHighlights && ASCD.bibleTextHighlights[hlKey]) ? ASCD.bibleTextHighlights[hlKey] : {};

  container.innerHTML = data.verses.map(v => {
    const hl = verseColors[v.num];
    const hlStyle = hl ? `background:${hl}; padding:3px 6px; border-radius:4px;` : '';
    const hlAttr = hl ? ` data-hl="${hl}" style="background:${hl}; border-radius:4px;"` : '';
    const renderedText = textHighlights[v.num] || v.text;
    return `
    <div class="verse-row" data-verse="${v.num}"${hlAttr}>
      <span class="verse-num">${v.num}</span>
      <span class="verse-text" style="${hlStyle}">${renderedText}</span>
    </div>
  `}).join('');
}

function updateBiblePageSavedBadge() {
  const badgeContainer = document.getElementById('bible-chapter-badge-container');
  if (!badgeContainer) return;

  const key = `${ASCD.currentBibleBook}_${ASCD.currentBibleChapter}`;
  const saved = ASCD.biblePageNotes[key];

  if (saved && saved.content) {
    badgeContainer.innerHTML = `
      <div style="display:inline-flex; align-items:center; gap:8px; background:rgba(16, 185, 129, 0.12); border:1px solid #10B981; border-radius:999px; padding:3px 12px; box-shadow: 0 1px 3px rgba(0,0,0,0.05);">
        <button type="button" class="split-study-badge" onclick="openSplitStudyFromBadge()" title="Esta página bíblica possui anotação salva. Clique para abrir!" style="background:transparent; border:none; padding:0; display:inline-flex; align-items:center; gap:6px; color:#065F46; font-weight:600; font-size:12px; cursor:pointer;">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 20h9"/><path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"/></svg>
          <span>Anotação desta página guardada</span>
        </button>
        <span style="color:#A7F3D0; font-size:12px;">•</span>
        <button type="button" onclick="deleteCurrentBiblePageStudy(event)" title="Apagar definitivamente a anotação desta página" style="background:transparent; border:none; padding:2px 4px; display:inline-flex; align-items:center; gap:4px; color:#DC2626; font-weight:700; font-size:12px; cursor:pointer; border-radius:4px;">
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"/><line x1="10" y1="11" x2="10" y2="17"/><line x1="14" y1="11" x2="14" y2="17"/></svg>
          <span>Apagar</span>
        </button>
      </div>
    `;
  } else {
    badgeContainer.innerHTML = '';
  }
}

function openSplitStudyFromBadge() {
  if (!ASCD.isSplitView) {
    toggleSplitScreen();
  }
}

function copyVerse(book, chap, num, text) {
  const formatted = `"${text}" — ${book} ${chap}:${num}`;
  navigator.clipboard.writeText(formatted).then(() => {
    showToast(`✓ Versículo copiado para a área de transferência!`);
  }).catch(() => {
    showToast(`✓ ${book} ${chap}:${num}`);
  });
}

function createNoteFromVerse(book, chap, num, text) {
  openNoteEditorModal(null, {
    title: `Estudo: ${book} ${chap}:${num}`,
    category: 'Estudo Bíblico',
    content: `<blockquote><strong>${book} ${chap}:${num}</strong><br/>"${text}"</blockquote><p>Observações e reflexões espirituais deste versículo:</p>`
  });
  showToast(`📝 Nota de estudo criada para ${book} ${chap}:${num}`);
}

function performBibleSearch(term) {
  const container = document.getElementById('bible-verses-display');
  const headerTitle = document.getElementById('bible-header-title');
  const headerSub = document.getElementById('bible-header-sub');
  if (!container) return;

  const results = [];
  const currentVer = ASCD.currentBibleVersion || 'bpt';

  Object.keys(BIBLE_TEXTS).forEach(key => {
    const raw = BIBLE_TEXTS[key];
    const verses = (raw.versions && raw.versions[currentVer]) || (raw.versions && raw.versions.bpt) || (raw.versions && raw.versions.ntlh) || (raw.versions && raw.versions.aa) || raw.verses || [];
    verses.forEach(v => {
      if (v.text.toLowerCase().includes(term)) {
        results.push({
          book: raw.book,
          chapter: raw.chapter,
          num: v.num,
          text: v.text
        });
      }
    });
  });

  const vObj = BIBLE_VERSIONS.find(v => v.id === currentVer) || { shortName: 'Bíblia' };

  if (headerTitle) headerTitle.textContent = `Resultados para "${term}"`;
  if (headerSub) headerSub.textContent = `${results.length} versículo(s) encontrado(s) na versão ${vObj.shortName}`;

  if (results.length === 0) {
    container.innerHTML = `<div style="padding:24px; text-align:center; color:var(--text-muted);">Nenhum versículo encontrado na versão atual. Tente buscar por palavras como "Senhor", "paz", "pastor", "amor", "Deus", "graça".</div>`;
    return;
  }

  container.innerHTML = results.map(r => `
    <div class="verse-row">
      <span class="verse-ref-tag" style="font-weight:700; color:var(--accent-gold); margin-right:8px; cursor:pointer;" onclick="goToVerseLocation('${r.book}', ${r.chapter})">${r.book} ${r.chapter}:${r.num}</span>
      <span class="verse-text">${highlightSearchTerm(r.text, term)}</span>
      <div class="verse-actions">
        <button class="verse-action-btn" title="Copiar" onclick="copyVerse('${r.book}', ${r.chapter}, ${r.num}, '${escapeForJs(r.text)}')">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>
        </button>
        <button class="verse-action-btn" title="Criar Nota de Estudo" onclick="createNoteFromVerse('${r.book}', ${r.chapter}, ${r.num}, '${escapeForJs(r.text)}')">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 20h9"/><path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"/></svg>
        </button>
      </div>
    </div>
  `).join('');
}

function goToVerseLocation(bookName, chap) {
  const b = BIBLE_BOOKS.find(item => item.name.toLowerCase() === bookName.toLowerCase() || item.id === bookName.toLowerCase());
  if (b) {
    loadBibleChapter(b.id, chap);
    const searchInput = document.getElementById('bible-search-input');
    if (searchInput) searchInput.value = '';
    showToast(`📖 Aberto em ${b.name} ${chap}`);
  }
}

function highlightSearchTerm(text, term) {
  const regex = new RegExp(`(${term})`, 'gi');
  return text.replace(regex, '<mark style="background:#FEF08A; padding:1px 3px; border-radius:3px;">$1</mark>');
}

/**
 * ==========================================================================
 * CADERNO DE ESTUDOS BÍBLICOS (NOTAS GERAIS) COM MULTI-SELEÇÃO
 * ==========================================================================
 */
function setupHybridNotes() {
  renderNotesList();

  const btnNewNote = document.getElementById('btn-new-text-note');
  if (btnNewNote) {
    btnNewNote.addEventListener('click', () => openNoteEditorModal());
  }

  const searchInput = document.getElementById('notes-search-input');
  if (searchInput) {
    searchInput.addEventListener('input', (e) => {
      renderNotesList(e.target.value.toLowerCase());
    });
  }

  // Alternar modo de seleção de notas
  const btnToggleSelect = document.getElementById('btn-toggle-select-notes');
  if (btnToggleSelect) {
    btnToggleSelect.addEventListener('click', () => {
      ASCD.notesSelectMode = !ASCD.notesSelectMode;
      ASCD.selectedNotes.clear();
      updateNotesBatchBar();
      renderNotesList();
      btnToggleSelect.textContent = ASCD.notesSelectMode ? '✕ Cancelar Seleção' : '☑️ Selecionar Várias';
    });
  }

  // Selecionar Todas as notas
  document.getElementById('btn-select-all-notes')?.addEventListener('change', (e) => {
    if (e.target.checked) {
      ASCD.notes.forEach(n => ASCD.selectedNotes.add(n.id));
    } else {
      ASCD.selectedNotes.clear();
    }
    updateNotesBatchBar();
    renderNotesList();
  });

  // Ações em lote para notas
  document.getElementById('btn-batch-notes-doc')?.addEventListener('click', () => {
    const items = getSelectedNotesItems();
    if (items.length) exportBatchToDoc(items, 'Estudos Bíblicos', 'ASCD_Estudos_Biblicos_Selecionados');
  });

  document.getElementById('btn-batch-notes-excel')?.addEventListener('click', () => {
    const items = getSelectedNotesItems();
    if (items.length) exportToExcel(items, 'ASCD_Estudos_Biblicos_Selecionados');
  });

  document.getElementById('btn-batch-notes-pdf')?.addEventListener('click', () => {
    const items = getSelectedNotesItems();
    if (items.length) exportBatchToPdf(items, 'Estudos Bíblicos Selecionados');
  });

  document.getElementById('btn-batch-notes-del')?.addEventListener('click', () => {
    deleteSelectedNotes();
  });

  const btnSaveModal = document.getElementById('btn-save-note-modal');
  if (btnSaveModal) {
    btnSaveModal.addEventListener('click', saveNoteFromModal);
  }

  const btnCloseModal = document.getElementById('btn-close-note-modal');
  if (btnCloseModal) {
    btnCloseModal.addEventListener('click', () => {
      exitAllFullscreens();
      document.getElementById('note-editor-modal')?.classList.remove('open');
    });
  }

  // Exportações individuais do modal de notas
  document.getElementById('btn-export-note-doc')?.addEventListener('click', () => {
    const item = getActiveNoteObjectForExport();
    if (item) exportToDoc(item, 'Nota');
  });

  document.getElementById('btn-export-note-excel')?.addEventListener('click', () => {
    const item = getActiveNoteObjectForExport();
    if (item) exportToExcel([item], `ASCD_Nota_${cleanFilename(item.title)}`);
  });

  document.getElementById('btn-export-note-pdf')?.addEventListener('click', () => {
    const item = getActiveNoteObjectForExport();
    if (item) exportToPdf(item, 'Nota de Estudo Bíblico');
  });

  document.getElementById('btn-export-all-notes-excel')?.addEventListener('click', () => {
    exportToExcel(ASCD.notes.map(n => ({ ...n, type: 'Estudo Bíblico' })), 'ASCD_Todas_Notas_Estudo');
  });
}

function getSelectedNotesItems() {
  return ASCD.notes
    .filter(n => ASCD.selectedNotes.has(n.id))
    .map(n => ({ ...n, type: 'Estudo Bíblico' }));
}

function updateNotesBatchBar() {
  const bar = document.getElementById('notes-batch-bar');
  const counter = document.getElementById('notes-selected-counter');
  const count = ASCD.selectedNotes.size;

  if (bar) {
    bar.classList.toggle('active', ASCD.notesSelectMode || count > 0);
  }
  if (counter) {
    counter.textContent = `${count} selecionada(s)`;
  }
}

function deleteSelectedNotes() {
  const count = ASCD.selectedNotes.size;
  if (!count) return;
  if (confirm(`Deseja realmente excluir as ${count} anotações selecionadas?`)) {
    ASCD.selectedNotes.forEach(id => trackDeletedId(id));
    ASCD.notes = ASCD.notes.filter(n => !ASCD.selectedNotes.has(n.id));
    ASCD.selectedNotes.clear();
    saveNotes();
    updateNotesBatchBar();
    renderNotesList();
    showToast(`${count} anotação(ões) excluída(s)`);
  }
}

function getActiveNoteObjectForExport() {
  const title = document.getElementById('edit-note-title')?.value.trim() || 'Anotação sem título';
  const category = document.getElementById('edit-note-category')?.value || 'Estudo Bíblico';
  const content = document.getElementById('edit-note-content')?.innerHTML || '';

  return {
    id: ASCD.activeNoteId || 'nota-export',
    type: 'Estudo Bíblico',
    title,
    category,
    date: new Date().toLocaleDateString('pt-BR'),
    content
  };
}

function renderNotesList(filterQuery = '') {
  const container = document.getElementById('notes-cards-grid');
  if (!container) return;

  const filtered = ASCD.notes.filter(n => {
    return n.title.toLowerCase().includes(filterQuery) ||
           (n.content && n.content.toLowerCase().includes(filterQuery)) ||
           (n.category && n.category.toLowerCase().includes(filterQuery));
  });

  if (filtered.length === 0) {
    container.innerHTML = `
      <div class="empty-state-box" style="grid-column: 1 / -1; padding: 40px; text-align: center; background: var(--bg-surface); border: 1px dashed var(--border-color); border-radius: var(--radius-lg);">
        <svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/></svg>
        <h3 style="margin-top: 12px;">Nenhuma anotação encontrada</h3>
        <p style="color: var(--text-muted); font-size: 14px;">Crie uma nova nota de estudo com digitação rica e formatação completa!</p>
        <button class="btn btn-primary" onclick="openNoteEditorModal()" style="margin-top: 16px;">+ Nova Anotação</button>
      </div>
    `;
    return;
  }

  container.innerHTML = filtered.map(n => {
    const isSelected = ASCD.selectedNotes.has(n.id);
    const plainText = n.content ? stripHtml(n.content).trim() : '';
    const snippet = plainText ? (plainText.length > 140 ? escapeHtml(plainText.substring(0, 140)) + '...' : escapeHtml(plainText)) : '';
    return `
      <div class="note-card ${isSelected ? 'selected' : ''}" onclick="handleNoteCardClick('${n.id}')">
        <div class="note-card-header">
          <div style="display:flex; align-items:center; gap:8px; min-width:0;">
            <input type="checkbox" class="card-select-checkbox" ${isSelected ? 'checked' : ''} onclick="event.stopPropagation(); toggleSelectNote('${n.id}')" title="Selecionar" />
            <span class="note-category-tag">${escapeHtml(n.category || 'Estudo')}</span>
          </div>
        </div>
        
        <h3 class="note-card-title">${escapeHtml(n.title)}</h3>

        ${snippet ? `
          <div class="note-card-preview">${snippet}</div>
        ` : ''}

        <div class="card-actions-row">
          <span class="note-date">${n.date}</span>
          
          <div class="card-export-mini-group" onclick="event.stopPropagation()">
            <button class="btn-mini-export" title="Exportar para Apple Pages (.docx)" onclick="exportNoteById('${n.id}', 'doc')">Pages</button>
            <button class="btn-mini-export" title="Exportar para PDF" onclick="exportNoteById('${n.id}', 'pdf')">PDF</button>
            <button class="btn-icon-subtle" onclick="deleteNote(event, '${n.id}')" title="Excluir Nota" style="margin-left: 4px;">
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"/></svg>
            </button>
          </div>
        </div>
      </div>
    `;
  }).join('');
}

function handleNoteCardClick(id) {
  if (ASCD.notesSelectMode) {
    toggleSelectNote(id);
  } else {
    openNoteEditorModal(id);
  }
}

function toggleSelectNote(id) {
  if (ASCD.selectedNotes.has(id)) {
    ASCD.selectedNotes.delete(id);
  } else {
    ASCD.selectedNotes.add(id);
  }
  updateNotesBatchBar();
  renderNotesList();
}

function openNoteEditorModal(noteId = null, prefillData = null) {
  ASCD.activeNoteId = noteId;
  const modal = document.getElementById('note-editor-modal');
  if (!modal) return;

  let note = null;
  if (noteId) {
    note = ASCD.notes.find(n => n.id === noteId);
  }

  const titleInput = document.getElementById('edit-note-title');
  const catSelect = document.getElementById('edit-note-category');
  const textEditor = document.getElementById('edit-note-content');

  if (note) {
    if (titleInput) titleInput.value = note.title || '';
    if (catSelect) catSelect.value = note.category || 'Estudo Bíblico';
    if (textEditor) textEditor.innerHTML = note.content || '';
    ASCD.activeNoteAttachments = Array.isArray(note.attachments) ? [...note.attachments] : [];
  } else {
    ASCD.activeNoteId = null;
    if (titleInput) titleInput.value = prefillData ? prefillData.title : '';
    if (catSelect) catSelect.value = prefillData ? prefillData.category : 'Estudo Bíblico';
    if (textEditor) textEditor.innerHTML = prefillData ? prefillData.content : '';
    ASCD.activeNoteAttachments = [];
  }

  renderNoteAttachments();
  modal.classList.add('open');
}

function setNoteModalMode() {}

function saveNoteFromModal() {
  const title = document.getElementById('edit-note-title')?.value.trim() || 'Anotação sem título';
  const category = document.getElementById('edit-note-category')?.value || 'Estudo Bíblico';
  const content = document.getElementById('edit-note-content')?.innerHTML || '';
  const attachments = Array.isArray(ASCD.activeNoteAttachments) ? [...ASCD.activeNoteAttachments] : [];

  if (ASCD.activeNoteId) {
    const idx = ASCD.notes.findIndex(n => n.id === ASCD.activeNoteId);
    if (idx !== -1) {
      ASCD.notes[idx].title = title;
      ASCD.notes[idx].category = category;
      ASCD.notes[idx].content = content;
      ASCD.notes[idx].attachments = attachments;
      ASCD.notes[idx].updatedAt = new Date().toISOString();
    }
  } else {
    const newNote = {
      id: 'note-' + Date.now(),
      title,
      category,
      date: new Date().toLocaleDateString('pt-BR'),
      content,
      attachments,
      updatedAt: new Date().toISOString()
    };
    ASCD.notes.unshift(newNote);
  }

  saveNotes();
  renderNotesList();
  document.getElementById('note-editor-modal')?.classList.remove('open');
  showToast('💾 Anotação salva com sucesso!');
}

function deleteNote(event, noteId) {
  event.stopPropagation();
  if (confirm('Tem certeza que deseja apagar esta anotação?')) {
    trackDeletedId(noteId);
    ASCD.notes = ASCD.notes.filter(n => n.id !== noteId);
    ASCD.selectedNotes.delete(noteId);
    saveNotes();
    updateNotesBatchBar();
    renderNotesList();
    showToast('Anotação removida');
  }
}

function exportNoteById(noteId, format) {
  const note = ASCD.notes.find(n => n.id === noteId);
  if (!note) return;
  const item = { ...note, type: 'Estudo Bíblico' };
  if (format === 'doc') exportToDoc(item, 'Nota');
  if (format === 'excel') exportToExcel([item], `ASCD_Nota_${cleanFilename(item.title)}`);
  if (format === 'pdf') exportToPdf(item, 'Nota de Estudo Bíblico');
}

/**
 * ==========================================================================
 * ANOTAÇÕES DE SERMÕES & PREGAÇÕES COM MULTI-SELEÇÃO E EXPORTAÇÃO EM LOTE
 * ==========================================================================
 */
function setupSermons() {
  renderSermonsList();

  const btnNewSermon = document.getElementById('btn-new-sermon');
  if (btnNewSermon) {
    btnNewSermon.addEventListener('click', () => openSermonModal());
  }

  const searchInput = document.getElementById('sermons-search-input');
  if (searchInput) {
    searchInput.addEventListener('input', (e) => {
      renderSermonsList(e.target.value.toLowerCase());
    });
  }

  // Alternar modo de seleção de sermões
  const btnToggleSelect = document.getElementById('btn-toggle-select-sermons');
  if (btnToggleSelect) {
    btnToggleSelect.addEventListener('click', () => {
      ASCD.sermonsSelectMode = !ASCD.sermonsSelectMode;
      ASCD.selectedSermons.clear();
      updateSermonsBatchBar();
      renderSermonsList();
      btnToggleSelect.textContent = ASCD.sermonsSelectMode ? '✕ Cancelar Seleção' : '☑️ Selecionar Vários';
    });
  }

  // Selecionar Todos os sermões
  document.getElementById('btn-select-all-sermons')?.addEventListener('change', (e) => {
    if (e.target.checked) {
      ASCD.sermons.forEach(s => ASCD.selectedSermons.add(s.id));
    } else {
      ASCD.selectedSermons.clear();
    }
    updateSermonsBatchBar();
    renderSermonsList();
  });

  // Ações em lote para sermões selecionados
  document.getElementById('btn-batch-sermons-doc')?.addEventListener('click', () => {
    const items = getSelectedSermonsItems();
    if (items.length) exportBatchToDoc(items, 'Sermões', 'ASCD_Sermoes_Selecionados');
  });

  document.getElementById('btn-batch-sermons-excel')?.addEventListener('click', () => {
    const items = getSelectedSermonsItems();
    if (items.length) exportToExcel(items, 'ASCD_Sermoes_Selecionados');
  });

  document.getElementById('btn-batch-sermons-pdf')?.addEventListener('click', () => {
    const items = getSelectedSermonsItems();
    if (items.length) exportBatchToPdf(items, 'Sermões Selecionados');
  });

  document.getElementById('btn-batch-sermons-del')?.addEventListener('click', () => {
    deleteSelectedSermons();
  });

  const btnSaveModal = document.getElementById('btn-save-sermon-modal');
  if (btnSaveModal) {
    btnSaveModal.addEventListener('click', saveSermonFromModal);
  }

  const btnCloseModal = document.getElementById('btn-close-sermon-modal');
  if (btnCloseModal) {
    btnCloseModal.addEventListener('click', () => {
      exitAllFullscreens();
      document.getElementById('sermon-editor-modal')?.classList.remove('open');
    });
  }

  // Exportações individuais do modal de sermões
  document.getElementById('btn-export-sermon-doc')?.addEventListener('click', () => {
    const item = getActiveSermonObjectForExport();
    if (item) exportToDoc(item, 'Sermao');
  });

  document.getElementById('btn-export-sermon-excel')?.addEventListener('click', () => {
    const item = getActiveSermonObjectForExport();
    if (item) exportToExcel([item], `ASCD_Sermao_${cleanFilename(item.title)}`);
  });

  document.getElementById('btn-export-sermon-pdf')?.addEventListener('click', () => {
    const item = getActiveSermonObjectForExport();
    if (item) exportToPdf(item, 'Anotação de Sermão');
  });

  document.getElementById('btn-export-all-sermons-excel')?.addEventListener('click', () => {
    exportToExcel(ASCD.sermons.map(s => ({ ...s, type: 'Sermão' })), 'ASCD_Todos_Sermoes');
  });
}

function getSelectedSermonsItems() {
  return ASCD.sermons
    .filter(s => ASCD.selectedSermons.has(s.id))
    .map(s => ({ ...s, type: 'Sermão' }));
}

function updateSermonsBatchBar() {
  const bar = document.getElementById('sermons-batch-bar');
  const counter = document.getElementById('sermons-selected-counter');
  const count = ASCD.selectedSermons.size;

  if (bar) {
    bar.classList.toggle('active', ASCD.sermonsSelectMode || count > 0);
  }
  if (counter) {
    counter.textContent = `${count} selecionado(s)`;
  }
}

function deleteSelectedSermons() {
  const count = ASCD.selectedSermons.size;
  if (!count) return;
  if (confirm(`Deseja realmente excluir os ${count} sermões selecionados?`)) {
    ASCD.selectedSermons.forEach(id => trackDeletedId(id));
    ASCD.sermons = ASCD.sermons.filter(s => !ASCD.selectedSermons.has(s.id));
    ASCD.selectedSermons.clear();
    saveSermons();
    updateSermonsBatchBar();
    renderSermonsList();
    showToast(`${count} sermão(ões) excluído(s)`);
  }
}

function getActiveSermonObjectForExport() {
  const title = document.getElementById('edit-sermon-title')?.value.trim() || 'Sermão sem título';
  const preacher = document.getElementById('edit-sermon-preacher')?.value.trim() || 'Pregador não informado';
  const passage = document.getElementById('edit-sermon-passage')?.value.trim() || 'Geral';
  const date = document.getElementById('edit-sermon-date')?.value || new Date().toISOString().split('T')[0];
  const content = document.getElementById('edit-sermon-content')?.innerHTML || '';

  return {
    id: ASCD.activeSermonId || 'sermon-export',
    type: 'Sermão',
    title,
    preacher,
    passage,
    date,
    content
  };
}

function renderSermonsList(filterQuery = '') {
  const container = document.getElementById('sermons-cards-grid');
  if (!container) return;

  const filtered = ASCD.sermons.filter(s => {
    return s.title.toLowerCase().includes(filterQuery) ||
           (s.preacher && s.preacher.toLowerCase().includes(filterQuery)) ||
           (s.passage && s.passage.toLowerCase().includes(filterQuery)) ||
           (s.content && s.content.toLowerCase().includes(filterQuery));
  });

  if (filtered.length === 0) {
    container.innerHTML = `
      <div class="empty-state-box" style="grid-column: 1 / -1; padding: 40px; text-align: center; background: var(--bg-surface); border: 1px dashed var(--border-color); border-radius: var(--radius-lg);">
        <svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M12 2v20M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6"/></svg>
        <h3 style="margin-top: 12px;">Nenhum sermão registrado</h3>
        <p style="color: var(--text-muted); font-size: 14px;">Guarde as pregações de seus cultos com dados do pregador, versículos e anotações completas!</p>
        <button class="btn btn-primary" onclick="openSermonModal()" style="margin-top: 16px;">+ Novo Sermão</button>
      </div>
    `;
    return;
  }

  container.innerHTML = filtered.map(s => {
    const isSelected = ASCD.selectedSermons.has(s.id);
    const plainText = s.content ? stripHtml(s.content).trim() : '';
    const snippet = plainText ? (plainText.length > 140 ? escapeHtml(plainText.substring(0, 140)) + '...' : escapeHtml(plainText)) : '';
    return `
      <div class="note-card ${isSelected ? 'selected' : ''}" onclick="handleSermonCardClick('${s.id}')">
        <div class="note-card-header">
          <div style="display:flex; align-items:center; gap:8px; min-width:0;">
            <input type="checkbox" class="card-select-checkbox" ${isSelected ? 'checked' : ''} onclick="event.stopPropagation(); toggleSelectSermon('${s.id}')" title="Selecionar" />
            <span class="note-category-tag">🎤 Sermão</span>
          </div>
        </div>
        
        <h3 class="note-card-title">${escapeHtml(s.title)}</h3>

        <div class="sermon-meta-row">
          ${s.preacher ? `<span class="sermon-meta-item">👤 <strong>${escapeHtml(s.preacher)}</strong></span>` : ''}
          ${s.passage ? `<span class="sermon-meta-item">📖 <strong>${escapeHtml(s.passage)}</strong></span>` : ''}
        </div>

        ${snippet ? `
          <div class="note-card-preview">${snippet}</div>
        ` : ''}

        <div class="card-actions-row">
          <span class="note-date">${formatDateShort(s.date)}</span>
          
          <div class="card-export-mini-group" onclick="event.stopPropagation()">
            <button class="btn-mini-export" title="Exportar para Apple Pages (.docx)" onclick="exportSermonById('${s.id}', 'doc')">Pages</button>
            <button class="btn-mini-export" title="Exportar para PDF" onclick="exportSermonById('${s.id}', 'pdf')">PDF</button>
            <button class="btn-icon-subtle" onclick="deleteSermon(event, '${s.id}')" title="Excluir Sermão" style="margin-left: 4px;">
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"/></svg>
            </button>
          </div>
        </div>
      </div>
    `;
  }).join('');
}

function handleSermonCardClick(id) {
  if (ASCD.sermonsSelectMode) {
    toggleSelectSermon(id);
  } else {
    openSermonModal(id);
  }
}

function toggleSelectSermon(id) {
  if (ASCD.selectedSermons.has(id)) {
    ASCD.selectedSermons.delete(id);
  } else {
    ASCD.selectedSermons.add(id);
  }
  updateSermonsBatchBar();
  renderSermonsList();
}

function openSermonModal(sermonId = null) {
  ASCD.activeSermonId = sermonId;
  const modal = document.getElementById('sermon-editor-modal');
  if (!modal) return;

  let sermon = null;
  if (sermonId) {
    sermon = ASCD.sermons.find(s => s.id === sermonId);
  }

  const titleInput = document.getElementById('edit-sermon-title');
  const preacherInput = document.getElementById('edit-sermon-preacher');
  const passageInput = document.getElementById('edit-sermon-passage');
  const dateInput = document.getElementById('edit-sermon-date');
  const textEditor = document.getElementById('edit-sermon-content');

  if (sermon) {
    if (titleInput) titleInput.value = sermon.title || '';
    if (preacherInput) preacherInput.value = sermon.preacher || '';
    if (passageInput) passageInput.value = sermon.passage || '';
    if (dateInput) dateInput.value = sermon.date || '';
    if (textEditor) textEditor.innerHTML = sermon.content || '';
    ASCD.activeSermonAttachments = Array.isArray(sermon.attachments) ? [...sermon.attachments] : [];
  } else {
    ASCD.activeSermonId = null;
    if (titleInput) titleInput.value = '';
    if (preacherInput) preacherInput.value = '';
    if (passageInput) passageInput.value = '';
    if (dateInput) dateInput.value = getTodayDateStr();
    if (textEditor) textEditor.innerHTML = '';
    ASCD.activeSermonAttachments = [];
  }
  renderSermonAttachments();

  modal.classList.add('open');
}

function setSermonModalMode() {}

function saveSermonFromModal() {
  const title = document.getElementById('edit-sermon-title')?.value.trim() || 'Sermão sem título';
  const preacher = document.getElementById('edit-sermon-preacher')?.value.trim() || '';
  const passage = document.getElementById('edit-sermon-passage')?.value.trim() || '';
  const date = document.getElementById('edit-sermon-date')?.value || getTodayDateStr();
  const content = document.getElementById('edit-sermon-content')?.innerHTML || '';
  const attachments = Array.isArray(ASCD.activeSermonAttachments) ? [...ASCD.activeSermonAttachments] : [];

  if (ASCD.activeSermonId) {
    const idx = ASCD.sermons.findIndex(s => s.id === ASCD.activeSermonId);
    if (idx !== -1) {
      ASCD.sermons[idx].title = title;
      ASCD.sermons[idx].preacher = preacher;
      ASCD.sermons[idx].passage = passage;
      ASCD.sermons[idx].date = date;
      ASCD.sermons[idx].content = content;
      ASCD.sermons[idx].attachments = attachments;
      ASCD.sermons[idx].updatedAt = new Date().toISOString();
    }
  } else {
    const newSermon = {
      id: 'sermon-' + Date.now(),
      title,
      preacher,
      passage,
      date,
      content,
      attachments,
      updatedAt: new Date().toISOString()
    };
    ASCD.sermons.unshift(newSermon);
  }

  saveSermons();
  renderSermonsList();
  document.getElementById('sermon-editor-modal')?.classList.remove('open');
  showToast('💾 Sermão gravado com sucesso!');
}

function deleteSermon(event, sermonId) {
  event.stopPropagation();
  if (confirm('Tem certeza que deseja apagar esta anotação de sermão?')) {
    trackDeletedId(sermonId);
    ASCD.sermons = ASCD.sermons.filter(s => s.id !== sermonId);
    ASCD.selectedSermons.delete(sermonId);
    saveSermons();
    updateSermonsBatchBar();
    renderSermonsList();
    showToast('Sermão excluído');
  }
}

function exportSermonById(sermonId, format) {
  const sermon = ASCD.sermons.find(s => s.id === sermonId);
  if (!sermon) return;
  const item = { ...sermon, type: 'Sermão' };
  if (format === 'doc') exportToDoc(item, 'Sermao');
  if (format === 'excel') exportToExcel([item], `ASCD_Sermao_${cleanFilename(item.title)}`);
  if (format === 'pdf') exportToPdf(item, 'Anotação de Sermão');
}

/**
 * ==========================================================================
 * JOURNALING DIÁRIO COM CALENDÁRIO, ORAÇÃO E TAREFAS ("O QUE FAZER NESSE DIA")
 * ==========================================================================
 */
function setupJournal() {
  const todayStr = getTodayDateStr();
  ASCD.currentJournalDate = todayStr;
  const d = new Date();
  ASCD.calendarYear = d.getFullYear();
  ASCD.calendarMonth = d.getMonth();

  // Navegação do Calendário
  document.getElementById('cal-prev-month')?.addEventListener('click', () => {
    ASCD.calendarMonth--;
    if (ASCD.calendarMonth < 0) {
      ASCD.calendarMonth = 11;
      ASCD.calendarYear--;
    }
    renderCalendar();
  });

  document.getElementById('cal-next-month')?.addEventListener('click', () => {
    ASCD.calendarMonth++;
    if (ASCD.calendarMonth > 11) {
      ASCD.calendarMonth = 0;
      ASCD.calendarYear++;
    }
    renderCalendar();
  });

  document.getElementById('cal-btn-today')?.addEventListener('click', () => {
    const now = new Date();
    ASCD.calendarYear = now.getFullYear();
    ASCD.calendarMonth = now.getMonth();
    selectJournalDate(getTodayDateStr());
    renderCalendar();
  });

  // Navegação de Dias Anteriores / Seguintes no Journal
  document.getElementById('journal-prev-day')?.addEventListener('click', () => {
    changeJournalDay(-1);
  });

  // Selos de Estudo no Diário (botão dropdown "Selos" ao lado dos marcadores)
  const btnToggleStamps = document.getElementById('btn-toggle-journal-stamps');
  const stampsPopover = document.getElementById('journal-stamps-popover');

  if (stampsPopover) {
    stampsPopover.innerHTML = buildStudyStampsHtml();
  }

  if (btnToggleStamps && stampsPopover) {
    btnToggleStamps.addEventListener('mousedown', (e) => e.preventDefault());
    btnToggleStamps.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      stampsPopover.classList.toggle('open');
    });

    document.addEventListener('mousedown', (e) => {
      if (!e.target.closest('#journal-stamps-dropdown-wrap')) {
        stampsPopover.classList.remove('open');
      }
    });
  }

  document.querySelectorAll('#journal-stamps-popover .journal-stamp-btn').forEach(btn => {
    btn.addEventListener('mousedown', (e) => e.preventDefault());
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      const editor = document.getElementById('journal-prayer-editor');
      if (!editor) return;
      insertStudyStampIntoEditor(editor, {
        icon: btn.dataset.icon || '',
        label: btn.dataset.label || '',
        bg: btn.dataset.bg || '#FEF08A',
        color: btn.dataset.color || '#1F2937',
        border: btn.dataset.border || 'transparent'
      });
      if (stampsPopover) stampsPopover.classList.remove('open');
      saveCurrentJournalEntry(false);
    });
  });

  document.getElementById('journal-next-day')?.addEventListener('click', () => {
    changeJournalDay(1);
  });

  // Adicionar tarefa em "O que fazer nesse dia"
  const btnAddTask = document.getElementById('btn-add-journal-task');
  const taskInput = document.getElementById('journal-task-input');
  if (btnAddTask && taskInput) {
    btnAddTask.addEventListener('click', () => addJournalTask());
    taskInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        addJournalTask();
      }
    });
  }

  // Salvar registro manual
  document.getElementById('btn-save-journal-entry')?.addEventListener('click', () => {
    saveCurrentJournalEntry();
    showToast('💾 Registro diário salvo no seu dispositivo!');
  });

  // Auto-salvamento em tempo real no Journal enquanto digita
  ASCD._journalDebounceTimer = null;
  const triggerJournalAutoSave = () => {
    if (ASCD._journalDebounceTimer) {
      clearTimeout(ASCD._journalDebounceTimer);
    }
    ASCD._journalDebounceTimer = setTimeout(() => {
      saveCurrentJournalEntry(false);
    }, 400);
  };

  ['journal-title-input', 'journal-verse-input'].forEach(id => {
    document.getElementById(id)?.addEventListener('input', triggerJournalAutoSave);
  });
  ['journal-prayer-editor', 'journal-text-editor'].forEach(id => {
    document.getElementById(id)?.addEventListener('input', triggerJournalAutoSave);
  });

  // Exportações do Journal
  document.getElementById('btn-export-journal-doc')?.addEventListener('click', () => {
    saveCurrentJournalEntry(false);
    const entry = ASCD.journalEntries[ASCD.currentJournalDate];
    if (entry) exportToDoc({ ...entry, type: 'Journal Diário' }, 'Journal');
  });

  document.getElementById('btn-export-journal-excel')?.addEventListener('click', () => {
    saveCurrentJournalEntry(false);
    const entry = ASCD.journalEntries[ASCD.currentJournalDate];
    if (entry) exportToExcel([{ ...entry, type: 'Journal Diário' }], `ASCD_Journal_${ASCD.currentJournalDate}`);
  });

  document.getElementById('btn-export-journal-pdf')?.addEventListener('click', () => {
    saveCurrentJournalEntry(false);
    const entry = ASCD.journalEntries[ASCD.currentJournalDate];
    if (entry) exportToPdf({ ...entry, type: 'Journal Diário' }, 'Diário Espiritual & Journaling');
  });

  document.getElementById('btn-export-all-journal-excel')?.addEventListener('click', () => {
    const list = Object.values(ASCD.journalEntries).map(j => ({ ...j, type: 'Journal Diário' }));
    exportToExcel(list, 'ASCD_Todo_Historico_Journal');
  });

  document.getElementById('btn-export-all-journal-pdf')?.addEventListener('click', () => {
    const list = Object.keys(ASCD.journalEntries).sort().reverse().map(d => ({
      ...ASCD.journalEntries[d],
      date: d,
      type: 'Journal Diário'
    }));
    if (list.length) {
      exportBatchToPdf(list, 'Todo o Histórico do Diário');
    } else {
      showToast('Nenhum registro no Diário para exportar.');
    }
  });

  // Alternar modo de seleção de dias de journaling
  const btnToggleSelectJ = document.getElementById('btn-toggle-select-journal');
  if (btnToggleSelectJ) {
    btnToggleSelectJ.addEventListener('click', () => {
      ASCD.journalSelectMode = !ASCD.journalSelectMode;
      ASCD.selectedJournalDates.clear();
      updateJournalBatchBar();
      renderJournalHistoryList();
      btnToggleSelectJ.textContent = ASCD.journalSelectMode ? '✕ Cancelar' : '☑️ Selecionar';
    });
  }

  // Selecionar todos os dias de journaling
  document.getElementById('btn-select-all-journal')?.addEventListener('change', (e) => {
    if (e.target.checked) {
      Object.keys(ASCD.journalEntries).forEach(d => ASCD.selectedJournalDates.add(d));
    } else {
      ASCD.selectedJournalDates.clear();
    }
    updateJournalBatchBar();
    renderJournalHistoryList();
  });

  // Exportar dias selecionados para PDF
  document.getElementById('btn-batch-journal-pdf')?.addEventListener('click', () => {
    const items = getSelectedJournalItems();
    if (items.length) {
      exportBatchToPdf(items, 'Diário Espiritual - Dias Selecionados');
    } else {
      showToast('Nenhum dia selecionado para exportar em PDF.');
    }
  });

  // Exportar dias selecionados para Excel
  document.getElementById('btn-batch-journal-excel')?.addEventListener('click', () => {
    const items = getSelectedJournalItems();
    if (items.length) {
      exportToExcel(items, 'ASCD_Journal_Selecionados');
    } else {
      showToast('Nenhum dia selecionado para exportar em Excel.');
    }
  });

  // Excluir dias selecionados em lote
  document.getElementById('btn-batch-journal-del')?.addEventListener('click', () => {
    deleteSelectedJournalDays();
  });

  // Botões de apagar o dia atual (no cabeçalho do diário e no rodapé do calendário)
  document.getElementById('btn-delete-current-journal-day')?.addEventListener('click', () => {
    deleteCurrentJournalDay();
  });
  document.getElementById('cal-btn-delete-day')?.addEventListener('click', () => {
    deleteCurrentJournalDay();
  });
}

function renderCalendar() {
  const titleEl = document.getElementById('cal-month-title');
  const daysGrid = document.getElementById('calendar-days-grid');
  if (!daysGrid) return;

  const monthNames = [
    'Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho',
    'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'
  ];

  if (titleEl) {
    titleEl.textContent = `${monthNames[ASCD.calendarMonth]} ${ASCD.calendarYear}`;
  }

  const firstDayIndex = new Date(ASCD.calendarYear, ASCD.calendarMonth, 1).getDay(); // 0 = Dom
  const daysInMonth = new Date(ASCD.calendarYear, ASCD.calendarMonth + 1, 0).getDate();
  const prevMonthDays = new Date(ASCD.calendarYear, ASCD.calendarMonth, 0).getDate();

  const todayStr = getTodayDateStr();
  let html = '';

  // Dias do mês anterior para completar o grid
  for (let i = firstDayIndex - 1; i >= 0; i--) {
    const prevDayNum = prevMonthDays - i;
    html += `<div class="cal-day-cell other-month">${prevDayNum}</div>`;
  }

  // Dias do mês atual
  for (let day = 1; day <= daysInMonth; day++) {
    const dayStr = `${ASCD.calendarYear}-${String(ASCD.calendarMonth + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    const isToday = dayStr === todayStr;
    const isSelected = dayStr === ASCD.currentJournalDate;
    const entry = ASCD.journalEntries[dayStr];
    const hasEntry = Boolean(entry && (entry.content || entry.prayer || (entry.tasks && entry.tasks.length)));

    let classes = 'cal-day-cell';
    if (isToday) classes += ' today';
    if (isSelected) classes += ' selected';
    if (hasEntry) classes += ' has-entry';

    html += `<div class="${classes}" onclick="selectJournalDate('${dayStr}')">${day}</div>`;
  }

  // Preencher resto da última semana
  const totalSlots = firstDayIndex + daysInMonth;
  const remaining = (7 - (totalSlots % 7)) % 7;
  for (let j = 1; j <= remaining; j++) {
    html += `<div class="cal-day-cell other-month">${j}</div>`;
  }

  daysGrid.innerHTML = html;
}

function selectJournalDate(dateStr) {
  if (ASCD.journalSelectMode) {
    toggleSelectJournalDate(dateStr);
    return;
  }
  // Salvar registro anterior antes de trocar de dia
  saveCurrentJournalEntry(false);

  ASCD.currentJournalDate = dateStr;
  renderCalendar();
  loadJournalEntryForDate(dateStr);
  renderJournalHistoryList();
}

function changeJournalDay(delta) {
  saveCurrentJournalEntry(false);
  const parts = ASCD.currentJournalDate.split('-');
  const d = new Date(parseInt(parts[0], 10), parseInt(parts[1], 10) - 1, parseInt(parts[2], 10));
  d.setDate(d.getDate() + delta);

  ASCD.calendarYear = d.getFullYear();
  ASCD.calendarMonth = d.getMonth();
  const newDateStr = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  selectJournalDate(newDateStr);
}

function loadJournalEntryForDate(dateStr) {
  const displayDateEl = document.getElementById('journal-display-date');
  if (displayDateEl) {
    displayDateEl.textContent = formatDateDisplay(dateStr);
  }

  const titleInput = document.getElementById('journal-title-input');
  const verseInput = document.getElementById('journal-verse-input');
  const prayerEditor = document.getElementById('journal-prayer-editor');
  const textEditor = document.getElementById('journal-text-editor');
  const saveStatus = document.getElementById('journal-save-status');

  const entry = ASCD.journalEntries[dateStr];

  if (entry) {
    if (titleInput) titleInput.value = entry.title || '';
    if (verseInput) verseInput.value = entry.verse || '';
    if (prayerEditor) prayerEditor.innerHTML = entry.prayer || '';
    if (textEditor) textEditor.innerHTML = entry.content || '';
    renderJournalTasks(entry.tasks || []);
    renderJournalAttachments(entry.attachments || []);
    if (saveStatus) saveStatus.textContent = '✓ Registro salvo no dispositivo';
  } else {
    if (titleInput) titleInput.value = '';
    if (verseInput) verseInput.value = '';
    if (prayerEditor) prayerEditor.innerHTML = '';
    if (textEditor) textEditor.innerHTML = '';
    renderJournalTasks([]);
    renderJournalAttachments([]);
    if (saveStatus) saveStatus.textContent = '';
  }
}

function renderJournalTasks(tasks = null) {
  const listEl = document.getElementById('journal-tasks-list');
  const progressEl = document.getElementById('journal-tasks-progress');
  if (!listEl) return;

  const currentEntry = ASCD.journalEntries[ASCD.currentJournalDate];
  const taskList = tasks || (currentEntry ? currentEntry.tasks : []) || [];

  if (taskList.length === 0) {
    listEl.innerHTML = `<div style="font-size:12px; color:var(--text-muted); padding:6px 0;">Nenhuma tarefa adicionada ainda.</div>`;
    if (progressEl) progressEl.textContent = '0 tarefas';
    return;
  }

  const completedCount = taskList.filter(t => t.done).length;
  if (progressEl) {
    progressEl.textContent = `${completedCount} de ${taskList.length} concluída(s)`;
  }

  listEl.innerHTML = taskList.map(task => `
    <div class="journal-task-item">
      <div class="journal-task-left">
        <input type="checkbox" class="journal-task-checkbox" ${task.done ? 'checked' : ''} onchange="toggleJournalTask('${task.id}', this.checked)" />
        <span class="journal-task-text ${task.done ? 'completed' : ''}">${escapeHtml(task.text)}</span>
      </div>
      <button type="button" class="btn-icon-subtle" onclick="deleteJournalTask('${task.id}')" title="Excluir tarefa">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
      </button>
    </div>
  `).join('');
}

function addJournalTask() {
  const input = document.getElementById('journal-task-input');
  if (!input) return;
  const text = input.value.trim();
  if (!text) return;

  const dateStr = ASCD.currentJournalDate;
  if (!ASCD.journalEntries[dateStr]) {
    ASCD.journalEntries[dateStr] = {
      date: dateStr,
      title: '',
      verse: '',
      prayer: '',
      tasks: [],
      content: '',
      updatedAt: new Date().toISOString()
    };
  }

  if (!ASCD.journalEntries[dateStr].tasks) {
    ASCD.journalEntries[dateStr].tasks = [];
  }

  ASCD.journalEntries[dateStr].tasks.push({
    id: 'task-' + Date.now(),
    text,
    done: false
  });

  input.value = '';
  saveJournalEntries();
  renderJournalTasks();
  renderCalendar();
}

function toggleJournalTask(taskId, isDone) {
  const dateStr = ASCD.currentJournalDate;
  const entry = ASCD.journalEntries[dateStr];
  if (!entry || !entry.tasks) return;

  const task = entry.tasks.find(t => t.id === taskId);
  if (task) {
    task.done = isDone;
    saveJournalEntries();
    renderJournalTasks();
  }
}

function deleteJournalTask(taskId) {
  const dateStr = ASCD.currentJournalDate;
  const entry = ASCD.journalEntries[dateStr];
  if (!entry || !entry.tasks) return;

  entry.tasks = entry.tasks.filter(t => t.id !== taskId);
  saveJournalEntries();
  renderJournalTasks();
}

function setJournalMode(mode) {
  ASCD.journalCurrentMode = mode || 'text';
  const textWrap = document.getElementById('journal-text-wrapper');
  if (textWrap) textWrap.style.display = 'block';
}

function saveCurrentJournalEntry(notify = true) {
  const dateStr = ASCD.currentJournalDate;
  if (!dateStr) return;

  const title = document.getElementById('journal-title-input')?.value.trim() || '';
  const verse = document.getElementById('journal-verse-input')?.value.trim() || '';
  const prayer = document.getElementById('journal-prayer-editor')?.innerHTML || '';
  const content = document.getElementById('journal-text-editor')?.innerHTML || '';

  const existingTasks = (ASCD.journalEntries[dateStr] && ASCD.journalEntries[dateStr].tasks) ? ASCD.journalEntries[dateStr].tasks : [];
  const existingAttachments = (ASCD.journalEntries[dateStr] && Array.isArray(ASCD.journalEntries[dateStr].attachments)) ? ASCD.journalEntries[dateStr].attachments : [];

  const prayerClean = prayer.replace(/<[^>]*>/g, '').trim();
  const contentClean = content.replace(/<[^>]*>/g, '').trim();
  const hasAnyData = title || verse || prayerClean || contentClean || existingTasks.length > 0 || existingAttachments.length > 0;

  // Se nada foi preenchido e não havia dados, ignorar
  if (!hasAnyData) {
    return;
  }

  const old = ASCD.journalEntries[dateStr];
  const finalTitle = title;

  let isChanged = false;
  if (!old) {
    isChanged = true;
  } else {
    if (finalTitle !== (old.title || '')) isChanged = true;
    if (verse !== (old.verse || '')) isChanged = true;
    if (prayerClean !== (old.prayer ? old.prayer.replace(/<[^>]*>/g, '').trim() : '')) isChanged = true;
    if (contentClean !== (old.content ? old.content.replace(/<[^>]*>/g, '').trim() : '')) isChanged = true;
  }

  // Se nada foi alterado e é salvamento de fundo/mudança de aba, NÃO alterar updatedAt nem disparar auto-sync desnecessário
  if (!isChanged && !notify) {
    return;
  }

  const newUpdatedAt = isChanged ? new Date().toISOString() : (old && old.updatedAt ? old.updatedAt : new Date().toISOString());

  ASCD.journalEntries[dateStr] = {
    date: dateStr,
    title: finalTitle,
    verse,
    prayer,
    tasks: existingTasks,
    attachments: existingAttachments,
    content,
    updatedAt: newUpdatedAt
  };

  saveJournalEntries();
  renderCalendar();
  renderJournalHistoryList();

  const statusEl = document.getElementById('journal-save-status');
  if (statusEl) {
    statusEl.textContent = '✓ Registro salvo no dispositivo às ' + new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  }

  if (notify) {
    showToast('✓ Diário salvo com sucesso!');
  }
}

function toggleSelectJournalDate(dateStr) {
  if (ASCD.selectedJournalDates.has(dateStr)) {
    ASCD.selectedJournalDates.delete(dateStr);
  } else {
    ASCD.selectedJournalDates.add(dateStr);
  }
  updateJournalBatchBar();
  renderJournalHistoryList();
}

function getSelectedJournalItems() {
  const dates = Array.from(ASCD.selectedJournalDates).sort().reverse();
  return dates
    .filter(d => ASCD.journalEntries[d])
    .map(d => ({
      ...ASCD.journalEntries[d],
      date: d,
      type: 'Journal Diário'
    }));
}

function updateJournalBatchBar() {
  const bar = document.getElementById('journal-batch-bar');
  const counter = document.getElementById('journal-selected-counter');
  const count = ASCD.selectedJournalDates.size;
  const selectAll = document.getElementById('btn-select-all-journal');

  if (bar) {
    bar.style.display = (ASCD.journalSelectMode || count > 0) ? 'block' : 'none';
  }
  if (counter) {
    counter.textContent = `${count} selecionado(s)`;
  }
  if (selectAll) {
    const total = Object.keys(ASCD.journalEntries).length;
    selectAll.checked = total > 0 && count === total;
  }
}

function renderJournalHistoryList() {
  const container = document.getElementById('journal-history-list');
  if (!container) return;

  const dates = Object.keys(ASCD.journalEntries).sort().reverse();

  if (dates.length === 0) {
    container.innerHTML = `<div style="font-size:12px; color:var(--text-muted); text-align:center; padding:12px;">Nenhum registro ainda.</div>`;
    const bar = document.getElementById('journal-batch-bar');
    if (bar) bar.style.display = 'none';
    return;
  }

  container.innerHTML = dates.map(dateStr => {
    const entry = ASCD.journalEntries[dateStr];
    const isCur = dateStr === ASCD.currentJournalDate;
    const isSel = ASCD.selectedJournalDates.has(dateStr);

    if (ASCD.journalSelectMode) {
      return `
        <div class="journal-history-item ${isCur ? 'active' : ''} ${isSel ? 'selected' : ''}" onclick="toggleSelectJournalDate('${dateStr}')">
          <input type="checkbox" class="card-select-checkbox" ${isSel ? 'checked' : ''} onclick="event.stopPropagation(); toggleSelectJournalDate('${dateStr}')" style="width:16px; height:16px; margin-right:6px; flex-shrink:0;">
          <div class="journal-history-info">
            <span class="journal-history-date">${formatDateShort(dateStr)}</span>
            <span class="journal-history-title">${escapeHtml(entry.title || 'Sem título')}</span>
          </div>
        </div>
      `;
    }

    return `
      <div class="journal-history-item ${isCur ? 'active' : ''}" onclick="selectJournalDate('${dateStr}')">
        <div class="journal-history-info">
          <span class="journal-history-date">${formatDateShort(dateStr)}</span>
          <span class="journal-history-title">${escapeHtml(entry.title || 'Sem título')}</span>
        </div>
        <button type="button" class="btn-delete-history-item" title="Apagar registro do dia ${formatDateShort(dateStr)}" onclick="deleteSingleJournalDay('${dateStr}', event)">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"/><line x1="10" y1="11" x2="10" y2="17"/><line x1="14" y1="11" x2="14" y2="17"/></svg>
        </button>
      </div>
    `;
  }).join('');
}

function clearJournalInputs() {
  if (ASCD._journalDebounceTimer) {
    clearTimeout(ASCD._journalDebounceTimer);
    ASCD._journalDebounceTimer = null;
  }

  const titleInput = document.getElementById('journal-title-input');
  const verseInput = document.getElementById('journal-verse-input');
  const prayerEditor = document.getElementById('journal-prayer-editor');
  const textEditor = document.getElementById('journal-text-editor');
  const saveStatus = document.getElementById('journal-save-status');

  if (titleInput) titleInput.value = '';
  if (verseInput) verseInput.value = '';
  if (prayerEditor) prayerEditor.innerHTML = '';
  if (textEditor) textEditor.innerHTML = '';
  renderJournalTasks([]);

  if (saveStatus) saveStatus.textContent = 'O registro deste dia foi limpo/apagado.';
}

function deleteSingleJournalDay(dateStr, e) {
  if (e) e.stopPropagation();
  const dateFormatted = formatDateShort(dateStr);
  if (confirm(`Deseja realmente apagar o registro do diário do dia ${dateFormatted}? Esta ação limpará o dia e removerá da sincronização.`)) {
    if (ASCD._journalDebounceTimer) {
      clearTimeout(ASCD._journalDebounceTimer);
      ASCD._journalDebounceTimer = null;
    }

    trackDeletedId('JOURNAL-' + dateStr);
    delete ASCD.journalEntries[dateStr];
    ASCD.selectedJournalDates.delete(dateStr);
    saveJournalEntries();

    if (ASCD.currentJournalDate === dateStr) {
      clearJournalInputs();
    }

    renderCalendar();
    renderJournalHistoryList();
    updateJournalBatchBar();
    triggerAutoSyncToCloud(true);
    showToast(`🗑️ Registro de ${dateFormatted} apagado com sucesso!`);
  }
}

function deleteSelectedJournalDays() {
  const count = ASCD.selectedJournalDates.size;
  if (!count) {
    showToast('Nenhum dia selecionado para excluir.');
    return;
  }
  const msg = count === 1 
    ? `Deseja realmente apagar o registro do dia selecionado?`
    : `Deseja realmente apagar os registros dos ${count} dias selecionados? Esta ação não pode ser desfeita.`;

  if (confirm(msg)) {
    if (ASCD._journalDebounceTimer) {
      clearTimeout(ASCD._journalDebounceTimer);
      ASCD._journalDebounceTimer = null;
    }

    let currentCleared = false;
    ASCD.selectedJournalDates.forEach(dateStr => {
      trackDeletedId('JOURNAL-' + dateStr);
      delete ASCD.journalEntries[dateStr];
      if (ASCD.currentJournalDate === dateStr) {
        currentCleared = true;
      }
    });

    ASCD.selectedJournalDates.clear();
    ASCD.journalSelectMode = false;
    saveJournalEntries();

    if (currentCleared) {
      clearJournalInputs();
    }

    const btnToggle = document.getElementById('btn-toggle-select-journal');
    if (btnToggle) btnToggle.textContent = '☑️ Selecionar';

    updateJournalBatchBar();
    renderCalendar();
    renderJournalHistoryList();
    triggerAutoSyncToCloud(true);
    showToast(`🗑️ ${count} dia(s) de registro apagado(s) com sucesso!`);
  }
}

function deleteCurrentJournalDay() {
  const dateStr = ASCD.currentJournalDate;
  if (!dateStr) return;

  const dateFormatted = formatDateShort(dateStr);
  const entry = ASCD.journalEntries[dateStr];
  const titleVal = document.getElementById('journal-title-input')?.value.trim() || '';
  const verseVal = document.getElementById('journal-verse-input')?.value.trim() || '';
  const prayerVal = (document.getElementById('journal-prayer-editor')?.innerHTML || '').replace(/<[^>]*>/g, '').trim();
  const textVal = (document.getElementById('journal-text-editor')?.innerHTML || '').replace(/<[^>]*>/g, '').trim();

  const hasContent = Boolean(entry || titleVal || verseVal || prayerVal || textVal);

  if (!hasContent) {
    showToast(`O dia ${dateFormatted} já se encontra vazio.`);
    return;
  }

  if (confirm(`Deseja realmente apagar todo o registro do diário do dia ${dateFormatted}? Esta ação limpará o dia e removerá da sincronização.`)) {
    if (ASCD._journalDebounceTimer) {
      clearTimeout(ASCD._journalDebounceTimer);
      ASCD._journalDebounceTimer = null;
    }

    trackDeletedId('JOURNAL-' + dateStr);
    delete ASCD.journalEntries[dateStr];
    ASCD.selectedJournalDates.delete(dateStr);
    saveJournalEntries();

    clearJournalInputs();

    renderCalendar();
    renderJournalHistoryList();
    updateJournalBatchBar();

    triggerAutoSyncToCloud(true);

    showToast(`🗑️ Registro de ${dateFormatted} apagado com sucesso!`);
  }
}

/**
 * ==========================================================================
 * MODO DIVIDIDO (SPLIT VIEW) COM EDITOR DE TEXTO & SALVAMENTO DE PÁGINA
 * ==========================================================================
 */
function setupSplitScreen() {
  // Salvar anotação desta página bíblica (botão manual)
  document.getElementById('btn-save-split-study')?.addEventListener('click', () => saveCurrentBiblePageStudy(true));

  // Auto-salvamento em tempo real no Modo Dividido da Bíblia enquanto digita
  let splitDebounceTimer = null;
  const splitTextEditor = document.getElementById('split-text-editor');
  if (splitTextEditor) {
    splitTextEditor.addEventListener('input', () => {
      clearTimeout(splitDebounceTimer);
      splitDebounceTimer = setTimeout(() => {
        saveCurrentBiblePageStudy(false);
      }, 400);
    });
  }

  // Apagar anotação desta página bíblica
  document.getElementById('btn-delete-split-study')?.addEventListener('click', deleteCurrentBiblePageStudy);

  // Fechar tela dividida pelo botão interno do painel
  document.getElementById('btn-close-split-panel')?.addEventListener('click', toggleSplitScreen);
}

function setSplitMode(mode) {
  ASCD.splitCurrentMode = mode || 'text';
  const textWrap = document.getElementById('split-text-wrapper');
  if (textWrap) textWrap.style.display = 'block';
}

function toggleTextFullscreen(wrapper, btnElement) {
  if (!wrapper) return;

  const isFullscreen = wrapper.classList.contains('text-section-fullscreen');
  if (isFullscreen) {
    exitAllFullscreens();
    showToast('Modo normal restaurado.');
    return;
  }

  wrapper.classList.add('text-section-fullscreen');
  const modalDialog = wrapper.closest('.modal-dialog');
  const modalBody = wrapper.closest('.modal-body');
  const splitWorkspace = wrapper.closest('.split-workspace-panel');
  
  if (modalDialog) modalDialog.classList.add('has-fullscreen-child');
  if (modalBody) modalBody.classList.add('has-fullscreen-child');
  if (splitWorkspace) splitWorkspace.classList.add('has-fullscreen-child');

  document.body.classList.add('ascd-in-fullscreen');

  if (btnElement) {
    btnElement.classList.add('is-active');
    const enterIcon = btnElement.querySelector('.fs-icon-enter');
    const exitIcon = btnElement.querySelector('.fs-icon-exit');
    const label = btnElement.querySelector('.fs-label');
    if (enterIcon) enterIcon.style.display = 'none';
    if (exitIcon) exitIcon.style.display = 'inline-block';
    if (label) label.textContent = 'Sair';
    btnElement.title = 'Sair do Ecrã Inteiro (Pressione ESC ou clique em Sair)';
  }

  try {
    if (document.documentElement.requestFullscreen && !document.fullscreenElement) {
      document.documentElement.requestFullscreen().catch(() => {});
    } else if (document.documentElement.webkitRequestFullscreen && !document.webkitFullscreenElement) {
      document.documentElement.webkitRequestFullscreen().catch(() => {});
    }
  } catch (err) {}

  showToast('⛶ Modo Ecrã Inteiro ativado. Pressione ESC ou clique em Sair para voltar.');
}

function toggleBibleFullscreen() {
  const mainWrapper = document.querySelector('.app-main-wrapper');
  if (!mainWrapper) return;

  const isFs = mainWrapper.classList.contains('bible-fullscreen-active');
  if (isFs) {
    exitAllFullscreens();
    showToast('Modo normal restaurado.');
    return;
  }

  mainWrapper.classList.add('bible-fullscreen-active');
  const secBiblia = document.getElementById('sec-biblia');
  if (secBiblia) secBiblia.classList.add('bible-section-fullscreen');
  document.body.classList.add('ascd-in-fullscreen');

  const btn = document.getElementById('bible-btn-fullscreen');
  if (btn) {
    btn.classList.add('is-active');
    const enterIcon = btn.querySelector('.fs-icon-enter');
    const exitIcon = btn.querySelector('.fs-icon-exit');
    const label = btn.querySelector('.fs-label');
    if (enterIcon) enterIcon.style.display = 'none';
    if (exitIcon) exitIcon.style.display = 'inline-block';
    if (label) label.textContent = 'Sair';
    btn.title = 'Sair do Ecrã Inteiro (Pressione ESC ou clique em Sair)';
  }

  try {
    if (document.documentElement.requestFullscreen && !document.fullscreenElement) {
      document.documentElement.requestFullscreen().catch(() => {});
    } else if (document.documentElement.webkitRequestFullscreen && !document.webkitFullscreenElement) {
      document.documentElement.webkitRequestFullscreen().catch(() => {});
    }
  } catch (err) {}

  showToast('⛶ Leitor Bíblico em Ecrã Inteiro. Pressione ESC ou clique em Sair para voltar.');
}

function exitAllFullscreens() {
  // 1. Desativar fullscreen em editores de texto
  document.querySelectorAll('.text-section-fullscreen').forEach(wrapper => {
    wrapper.classList.remove('text-section-fullscreen');
    const btn = wrapper.querySelector('.btn-text-fullscreen');
    if (btn) {
      btn.classList.remove('is-active');
      const enterIcon = btn.querySelector('.fs-icon-enter');
      const exitIcon = btn.querySelector('.fs-icon-exit');
      const label = btn.querySelector('.fs-label');
      if (enterIcon) enterIcon.style.display = 'inline-block';
      if (exitIcon) exitIcon.style.display = 'none';
      if (label) label.textContent = 'Ecrã Inteiro';
      btn.title = 'Ecrã Inteiro / Foco de Escrita';
    }
  });

  ['jfmt', 'sfmt', 'fmt', 'split-fmt'].forEach(prefix => {
    const btn = document.getElementById(`${prefix}-btn-fullscreen`);
    if (btn) {
      btn.classList.remove('is-active');
      const enterIcon = btn.querySelector('.fs-icon-enter');
      const exitIcon = btn.querySelector('.fs-icon-exit');
      const label = btn.querySelector('.fs-label');
      if (enterIcon) enterIcon.style.display = 'inline-block';
      if (exitIcon) exitIcon.style.display = 'none';
      if (label) label.textContent = 'Ecrã Inteiro';
      btn.title = 'Ecrã Inteiro / Foco de Escrita';
    }
  });

  // 2. Desativar fullscreen no Leitor Bíblico e Workspace
  const mainWrapper = document.querySelector('.app-main-wrapper');
  if (mainWrapper) mainWrapper.classList.remove('bible-fullscreen-active');

  const secBiblia = document.getElementById('sec-biblia');
  if (secBiblia) secBiblia.classList.remove('bible-section-fullscreen');

  const bibleFsBtn = document.getElementById('bible-btn-fullscreen');
  if (bibleFsBtn) {
    bibleFsBtn.classList.remove('is-active');
    const enterIcon = bibleFsBtn.querySelector('.fs-icon-enter');
    const exitIcon = bibleFsBtn.querySelector('.fs-icon-exit');
    const label = bibleFsBtn.querySelector('.fs-label');
    if (enterIcon) enterIcon.style.display = 'inline-block';
    if (exitIcon) exitIcon.style.display = 'none';
    if (label) label.textContent = 'Ecrã Inteiro';
    bibleFsBtn.title = 'Ecrã Inteiro / Tela Cheia (Leitor Bíblico)';
  }

  // 3. Desativar fullscreen no Devocional Pão Diário
  const secDevo = document.getElementById('sec-devocional');
  if (secDevo) secDevo.classList.remove('devo-fullscreen-active');

  const btnDevoFs = document.getElementById('btn-devo-fullscreen');
  if (btnDevoFs) {
    btnDevoFs.classList.remove('is-active');
    const enterIcon = btnDevoFs.querySelector('.fs-icon-enter');
    const exitIcon = btnDevoFs.querySelector('.fs-icon-exit');
    const label = btnDevoFs.querySelector('.fs-label');
    if (enterIcon) enterIcon.style.display = 'inline-block';
    if (exitIcon) exitIcon.style.display = 'none';
    if (label) label.textContent = 'Ecrã Inteiro';
    btnDevoFs.title = 'Modo Foco / Ecrã Inteiro no iPad';
  }

  // 4. Limpar classes auxiliares e body
  document.querySelectorAll('.has-fullscreen-child').forEach(el => el.classList.remove('has-fullscreen-child'));
  document.body.classList.remove('ascd-in-fullscreen');

  // 5. Fechar Fullscreen API nativo do navegador / Safari se ativo
  try {
    if (document.fullscreenElement && document.exitFullscreen) {
      document.exitFullscreen().catch(() => {});
    } else if (document.webkitFullscreenElement && document.webkitExitFullscreen) {
      document.webkitExitFullscreen().catch(() => {});
    }
  } catch (err) {}
}

// Atalhos de teclado compatíveis com iPad (Magic Keyboard / Smart Keyboard) e Desktop
document.addEventListener('keydown', (e) => {
  // 1. ESC para sair de ecrã inteiro
  if (e.key === 'Escape') {
    const hasAnyFs = document.body.classList.contains('ascd-in-fullscreen') || 
      document.querySelector('.text-section-fullscreen, .bible-fullscreen-active, .bible-section-fullscreen, .devo-fullscreen-active') ||
      document.fullscreenElement ||
      document.webkitFullscreenElement;
    if (hasAnyFs) {
      exitAllFullscreens();
      showToast('Modo normal restaurado.');
    }
  }

  const isCmdOrCtrl = e.metaKey || e.ctrlKey;

  // 2. Cmd+S / Ctrl+S para salvar estudo no modo dividido
  if (isCmdOrCtrl && e.key.toLowerCase() === 's') {
    e.preventDefault();
    if (ASCD.isSplitView) {
      saveCurrentBiblePageStudy();
    }
  }
});

// Listener de saída do fullscreen nativo do navegador
document.addEventListener('fullscreenchange', () => {
  if (!document.fullscreenElement) {
    exitAllFullscreens();
  }
});
document.addEventListener('webkitfullscreenchange', () => {
  if (!document.webkitFullscreenElement) {
    exitAllFullscreens();
  }
});

function loadBiblePageNoteIntoSplit() {
  const bookName = BIBLE_BOOKS.find(b => b.id === ASCD.currentBibleBook)?.name || 'Livro';
  const chap = ASCD.currentBibleChapter;
  const key = `${ASCD.currentBibleBook}_${chap}`;
  const saved = ASCD.biblePageNotes[key];

  const textEditor = document.getElementById('split-text-editor');
  const sideEditor = document.getElementById('bible-side-text-editor');
  const sideTitle = document.getElementById('bible-side-notes-title');
  const sideStatus = document.getElementById('bible-side-notes-status');
  const deleteBtn = document.getElementById('btn-delete-split-study');

  if (sideTitle) {
    sideTitle.textContent = `Notas: ${bookName} ${chap}`;
  }

  const content = (saved && saved.content) ? saved.content : '';

  if (textEditor) textEditor.innerHTML = content;
  if (sideEditor) sideEditor.innerHTML = content;

  if (deleteBtn) {
    deleteBtn.style.display = content.trim() ? 'inline-flex' : 'none';
  }
  if (sideStatus) {
    sideStatus.textContent = content.trim() ? '✓ Guardado' : '';
  }
}

function saveCurrentBiblePageStudy(notify = true) {
  const bookName = BIBLE_BOOKS.find(b => b.id === ASCD.currentBibleBook)?.name || 'Livro';
  const chap = ASCD.currentBibleChapter;
  const key = `${ASCD.currentBibleBook}_${chap}`;

  const sideEditor = document.getElementById('bible-side-text-editor');
  const splitEditor = document.getElementById('split-text-editor');
  const sideStatus = document.getElementById('bible-side-notes-status');

  let textContent = '';
  if (document.activeElement === sideEditor && sideEditor) {
    textContent = sideEditor.innerHTML;
    if (splitEditor && splitEditor.innerHTML !== textContent) splitEditor.innerHTML = textContent;
  } else if (document.activeElement === splitEditor && splitEditor) {
    textContent = splitEditor.innerHTML;
    if (sideEditor && sideEditor.innerHTML !== textContent) sideEditor.innerHTML = textContent;
  } else {
    textContent = (sideEditor?.innerHTML) || (splitEditor?.innerHTML) || '';
    if (sideEditor && splitEditor) {
      if (sideEditor.innerHTML && !splitEditor.innerHTML) splitEditor.innerHTML = sideEditor.innerHTML;
      else if (splitEditor.innerHTML && !sideEditor.innerHTML) sideEditor.innerHTML = splitEditor.innerHTML;
    }
  }

  const cleanText = textContent.replace(/<br\s*\/?>/gi, '').trim();

  // Se nada foi escrito e não havia nada guardado para este capítulo, ignora
  if (!cleanText && !ASCD.biblePageNotes[key]) {
    if (sideStatus) sideStatus.textContent = '';
    return;
  }

  const old = ASCD.biblePageNotes[key];
  let isChanged = false;
  if (!old) {
    isChanged = true;
  } else {
    if (cleanText !== (old.content ? old.content.replace(/<br\s*\/?>/gi, '').trim() : '')) isChanged = true;
  }

  if (!isChanged && !notify) {
    if (sideStatus) sideStatus.textContent = '✓ Guardado';
    return;
  }

  const newUpdatedAt = isChanged ? new Date().toISOString() : (old && old.updatedAt ? old.updatedAt : new Date().toISOString());

  const verObj = BIBLE_VERSIONS.find(v => v.id === ASCD.currentBibleVersion) || { shortName: 'BPT' };

  // 1. Guardar na coleção de anotações de páginas bíblicas
  ASCD.biblePageNotes[key] = {
    bookId: ASCD.currentBibleBook,
    chapterNum: chap,
    version: ASCD.currentBibleVersion,
    title: `Estudo: ${bookName} ${chap} (${verObj.shortName})`,
    content: textContent,
    updatedAt: newUpdatedAt
  };
  saveBiblePageNotes();

  // 2. Guardar ou atualizar também no Caderno de Estudos Bíblicos para acesso fácil
  const studyNoteId = `bible-study-${key}`;
  const existingIdx = ASCD.notes.findIndex(n => n.id === studyNoteId);
  const notePayload = {
    id: studyNoteId,
    title: `Estudo Bíblico: ${bookName} ${chap} (${verObj.shortName})`,
    category: 'Estudo Bíblico',
    date: new Date().toLocaleDateString('pt-BR'),
    content: textContent,
    updatedAt: newUpdatedAt
  };

  if (existingIdx !== -1) {
    ASCD.notes[existingIdx] = notePayload;
  } else {
    ASCD.notes.unshift(notePayload);
  }
  saveNotes();

  updateBiblePageSavedBadge();
  const deleteBtn = document.getElementById('btn-delete-split-study');
  if (deleteBtn) deleteBtn.style.display = 'inline-flex';
  if (sideStatus) sideStatus.textContent = '✓ Guardado';
  if (notify) {
    showToast(`💾 Estudo de ${bookName} ${chap} guardado com sucesso!`);
  }
}

function deleteCurrentBiblePageStudy(e) {
  if (e) {
    e.stopPropagation();
    e.preventDefault();
  }

  const bookName = BIBLE_BOOKS.find(b => b.id === ASCD.currentBibleBook)?.name || 'Livro';
  const chap = ASCD.currentBibleChapter;
  const key = `${ASCD.currentBibleBook}_${chap}`;

  if (!confirm(`Deseja realmente apagar a anotação guardada de ${bookName} ${chap}?`)) {
    return;
  }

  // 1. Remover da coleção de anotações de páginas bíblicas
  trackDeletedId('BIBLIA-' + key);
  trackDeletedId(`bible-study-${key}`);
  if (ASCD.biblePageNotes[key]) {
    delete ASCD.biblePageNotes[key];
    saveBiblePageNotes();
  }

  // 2. Remover também do Caderno de Estudos Bíblicos se foi espelhado lá
  const studyNoteId = `bible-study-${key}`;
  const noteIdx = ASCD.notes.findIndex(n => n.id === studyNoteId);
  if (noteIdx !== -1) {
    ASCD.notes.splice(noteIdx, 1);
    saveNotes();
    renderNotesList();
  }

  // 3. Limpar editores de texto (Modo Dividido e Notas Laterais)
  const textEditor = document.getElementById('split-text-editor');
  if (textEditor) textEditor.innerHTML = '';
  const sideEditor = document.getElementById('bible-side-text-editor');
  if (sideEditor) sideEditor.innerHTML = '';
  const sideStatus = document.getElementById('bible-side-notes-status');
  if (sideStatus) sideStatus.textContent = '';

  // 4. Atualizar badge e esconder botão de apagar no painel
  updateBiblePageSavedBadge();
  const deleteBtn = document.getElementById('btn-delete-split-study');
  if (deleteBtn) deleteBtn.style.display = 'none';

  showToast(`🗑️ Anotação de ${bookName} ${chap} apagada com sucesso!`);
}

function toggleSplitScreen() {
  const appContainer = document.querySelector('.app-main-wrapper');
  const btnToggle = document.getElementById('btn-toggle-split');
  
  ASCD.isSplitView = !ASCD.isSplitView;

  const bibleBtnNotes = document.getElementById('bible-btn-toggle-notes');

  if (ASCD.isSplitView) {
    appContainer.classList.add('split-view-active');
    if (btnToggle) {
      btnToggle.innerHTML = `
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M18 6L6 18M6 6l12 12"/></svg>
        <span>Fechar Tela Dividida</span>
      `;
      btnToggle.classList.add('btn-active-state');
    }
    if (bibleBtnNotes) {
      bibleBtnNotes.classList.add('is-active');
      bibleBtnNotes.classList.add('active');
    }

    if (ASCD.activeTab !== 'biblia') {
      showTab('biblia');
    }

    loadBiblePageNoteIntoSplit();
  renderMarginNotes();
  } else {
    saveCurrentBiblePageStudy(false);
    appContainer.classList.remove('split-view-active');
    if (btnToggle) {
      btnToggle.innerHTML = `
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="18" height="18" rx="2" ry="2"/><line x1="12" y1="3" x2="12" y2="21"/></svg>
        <span>Modo Dividido</span>
      `;
      btnToggle.classList.remove('btn-active-state');
    }
    if (bibleBtnNotes) {
      bibleBtnNotes.classList.remove('is-active');
      bibleBtnNotes.classList.remove('active');
    }
  }
}

/**
 * ==========================================================================
 * EXPORTAÇÃO COMPLETA: DOC (.doc), EXCEL (.csv) e PDF (.pdf)
 * Sem textos de "EXPORTAÇÃO OFICIAL" ou "Gerado por..."
 * Suporte a itens individuais e exportação em lote de múltiplos registros.
 * ==========================================================================
 */

/**
 * Paleta de cores para exportação (PDF e DOC) sincronizada com o tema ativo da aplicação.
 * Mantém SEMPRE fundo branco (#FFFFFF) no papel e no texto.
 */
function getExportThemePalette() {
  const theme = document.documentElement.getAttribute('data-theme') || ASCD.theme || 'youversion';
  const palettes = {
    youversion: { accent: '#8C231D', accentDark: '#6E1A15', tintBg: '#FAF3F2', border: '#E4CAC8' },
    notas:      { accent: '#C98A00', accentDark: '#8F6200', tintBg: '#FEF9E7', border: '#F0DC9B' },
    claro:      { accent: '#0071E3', accentDark: '#004BB5', tintBg: '#EFF6FF', border: '#BFDBFE' },
    marinho:    { accent: '#1E3A5F', accentDark: '#132743', tintBg: '#EEF2F7', border: '#C5D3E3' }
  };
  return palettes[theme] || palettes.youversion;
}

/**
 * Limpa fundos escuros/indesejados do HTML exportado mantendo o texto sobre fundo branco,
 * preservando apenas os 4 realces de marcador (verde, amarelo, vermelho, azul claros).
 */
function cleanHtmlForWhiteBgExport(html) {
  if (!html) return '';
  const tmp = document.createElement('div');
  tmp.innerHTML = html;
  const allowedHighlights = [
    'rgb(187, 247, 208)', '#bbf7d0',
    'rgb(254, 240, 138)', '#fef08a',
    'rgb(254, 205, 211)', '#fecdd3',
    'rgb(186, 230, 253)', '#bae6fd'
  ];
  tmp.querySelectorAll('*').forEach((el) => {
    const bg = (el.style && el.style.backgroundColor || '').trim().toLowerCase();
    if (bg && !allowedHighlights.includes(bg) && !el.classList.contains('study-stamp-pill')) {
      el.style.backgroundColor = 'transparent';
    }
    if (el.style && el.style.background && !el.classList.contains('study-stamp-pill')) {
      const bgShort = el.style.background.trim().toLowerCase();
      if (!allowedHighlights.some(c => bgShort.includes(c))) {
        el.style.background = 'transparent';
      }
    }
    const col = (el.style && el.style.color || '').trim().toLowerCase();
    if (col === 'rgb(241, 245, 249)' || col === '#f1f5f9' || col === 'rgb(255, 255, 255)' || col === '#ffffff' || col === 'white') {
      el.style.color = '#1C1C1E';
    }
  });
  return tmp.innerHTML;
}

/**
 * Monta metadados limpos sem repetir Tipo/Categoria.
 */
function buildCleanExportMetaLines(item, fallbackType = '') {
  const dateStr = item.date ? formatDateShort(item.date) : new Date().toLocaleDateString('pt-PT');
  const lines = [];
  const label = item.category || item.type || fallbackType;
  if (label) {
    lines.push(`<span><strong>${escapeHtml(label)}</strong></span> &nbsp;•&nbsp; <span><strong>Data:</strong> ${escapeHtml(dateStr)}</span>`);
  } else {
    lines.push(`<span><strong>Data:</strong> ${escapeHtml(dateStr)}</span>`);
  }
  if (item.preacher) lines.push(`<div><strong>Pregador / Orador:</strong> ${escapeHtml(item.preacher)}</div>`);
  if (item.passage) lines.push(`<div><strong>Passagem Bíblica:</strong> ${escapeHtml(item.passage)}</div>`);
  if (item.verse) lines.push(`<div><strong>Passagem / Tema:</strong> ${escapeHtml(item.verse)}</div>`);
  return lines.join('');
}

/**
 * Exportar um único registro para documento Word (.doc)
 */
function exportToDoc(item, typeName = 'Registro') {
  exportBatchToDoc([item], typeName, `ASCD_${typeName}_${cleanFilename(item.title || 'Registro')}`);
}

/**
 * Exportar múltiplos registros selecionados para Apple Pages (.docx real OOXML)
 * Usa transferência direta no iPad (em vez do menu de partilha restrito do Safari)
 * para guardar em Transferências/Ficheiros e abrir diretamente no Apple Pages!
 */
function exportBatchToDoc(items, typeName = 'Registros', filename = 'ASCD_Export') {
  if (!items || items.length === 0) {
    showToast('Nenhum registro selecionado para exportar');
    return;
  }

  const pal = getExportThemePalette();

  if (typeof ASCD_DocxExport !== 'undefined' && typeof ASCD_DocxExport.generateDocxBlob === 'function') {
    try {
      const blob = ASCD_DocxExport.generateDocxBlob(items, {
        palette: pal,
        typeName: typeName,
        formatDate: formatDateShort
      });
      // preferDirectDownload = true: no iPad descarrega diretamente para Transferências/Ficheiros
      // onde o iPadOS mostra o botão "Abrir no Pages" (o menu navigator.share da Apple oculta o Pages)
      triggerDownload(blob, `${cleanFilename(filename)}.docx`, true);
      showToast('📄 Ficheiro transferido! Toque no ficheiro em Transferências/Ficheiros para abrir no Apple Pages.');
      return;
    } catch (err) {
      console.error('Erro ao gerar documento para Apple Pages:', err);
      showToast('⚠️ Erro ao gerar documento para Pages: ' + err.message);
      return;
    }
  }

  showToast('⚠️ Módulo de exportação indisponível. Atualize a página.');
}

/**
 * Exportar para planilha Excel (.csv) com delimitador ';' e BOM UTF-8
 */
function exportToExcel(items, filename = 'ASCD_Export') {
  if (!items || items.length === 0) {
    showToast('Nenhum dado selecionado para exportar');
    return;
  }

  const headers = ['Tipo', 'Data', 'Título', 'Pregador / Autor', 'Passagem / Versículo', 'Categoria', 'Oração / Intercessão', 'Tarefas do Dia', 'Conteúdo (Texto)'];

  const rows = items.map(item => {
    const type = item.type || (item.preacher ? 'Sermão' : (item.verse ? 'Journal Diário' : 'Estudo Bíblico'));
    const date = item.date ? formatDateShort(item.date) : '';
    const title = (item.title || '').replace(/"/g, '""');
    const preacher = (item.preacher || '').replace(/"/g, '""');
    const passage = (item.passage || item.verse || '').replace(/"/g, '""');
    const category = (item.category || '').replace(/"/g, '""');
    const prayer = stripHtml(item.prayer || '').replace(/\r?\n/g, ' ').replace(/"/g, '""');
    
    let tasksStr = '';
    if (item.tasks && item.tasks.length) {
      tasksStr = item.tasks.map(t => `[${t.done ? 'X' : ' '}] ${t.text}`).join(' | ').replace(/"/g, '""');
    }

    const cleanContent = stripHtml(item.content || '').replace(/\r?\n/g, ' ').replace(/"/g, '""');

    return `"${type}";"${date}";"${title}";"${preacher}";"${passage}";"${category}";"${prayer}";"${tasksStr}";"${cleanContent}"`;
  });

  const csvContent = [headers.join(';'), ...rows].join('\r\n');
  const blob = new Blob(['\ufeff', csvContent], { type: 'text/csv;charset=utf-8;' });
  triggerDownload(blob, `${cleanFilename(filename)}.csv`);
  showToast(`📊 Planilha Excel (.csv) com ${items.length} registro(s) exportada!`);
}

/**
 * Obter todos os registros estruturados do ASCD
 * (Sermões, Journal Diário, Caderno de Estudos e Anotações de Páginas Bíblicas)
 */
function getFullDatabaseRecords() {
  const allRecords = [];

  // 1. Sermões
  ASCD.sermons.forEach((s, idx) => {
    allRecords.push({
      id: s.id || `SERMAO-${idx + 1}`,
      tipo: 'Sermão & Pregação',
      data: s.date ? formatDateShort(s.date) : '',
      titulo: s.title || '',
      passagem: s.passage || '',
      pregador: s.preacher || '',
      preacher: s.preacher || '',
      categoria: 'Sermão',
      oracao: '',
      tarefas: '',
      conteudo: stripHtml(s.content || ''),
      dataRegistro: s.date || ''
    });
  });

  // 2. Journal Diário (com Oração e Tarefas)
  Object.keys(ASCD.journalEntries).sort().reverse().forEach(dateStr => {
    const j = ASCD.journalEntries[dateStr];
    let tasksStr = '';
    if (j.tasks && j.tasks.length) {
      tasksStr = j.tasks.map(t => `[${t.done ? 'X' : ' '}] ${t.text}`).join(' | ');
    }

    allRecords.push({
      id: `JOURNAL-${dateStr}`,
      tipo: 'Journal Diário',
      data: formatDateShort(dateStr),
      titulo: j.title || `Diário de ${formatDateShort(dateStr)}`,
      passagem: j.verse || '',
      pregador: '',
      preacher: '',
      categoria: 'Diário Espiritual',
      oracao: stripHtml(j.prayer || ''),
      tarefas: tasksStr,
      conteudo: stripHtml(j.content || ''),
      dataRegistro: j.updatedAt || dateStr
    });
  });

  // 3. Caderno de Estudos Bíblicos
  ASCD.notes.forEach((n, idx) => {
    allRecords.push({
      id: n.id || `ESTUDO-${idx + 1}`,
      tipo: 'Estudo Bíblico',
      data: n.date ? formatDateShort(n.date) : '',
      titulo: n.title || '',
      passagem: '',
      pregador: '',
      preacher: '',
      categoria: n.category || 'Estudo Bíblico',
      oracao: '',
      tarefas: '',
      conteudo: stripHtml(n.content || ''),
      dataRegistro: n.date || ''
    });
  });

  // 4. Anotações de Páginas Bíblicas (Modo Dividido)
  Object.keys(ASCD.biblePageNotes).forEach(key => {
    const p = ASCD.biblePageNotes[key];
    const bookName = (typeof BIBLE_BOOKS !== 'undefined' ? BIBLE_BOOKS.find(b => b.id === p.bookId)?.name : null) || p.bookId;
    allRecords.push({
      id: `BIBLIA-${key}`,
      tipo: 'Anotação Página Bíblica',
      data: p.updatedAt ? formatDateShort(p.updatedAt.split('T')[0]) : '',
      titulo: p.title || `Estudo: ${bookName} ${p.chapterNum}`,
      passagem: `${bookName} ${p.chapterNum}`,
      pregador: '',
      preacher: '',
      categoria: 'Texto Bíblico & Anotação',
      oracao: '',
      tarefas: '',
      conteudo: stripHtml(p.content || ''),
      dataRegistro: p.updatedAt || ''
    });
  });

  return allRecords;
}

/**
 * Exportar Base de Dados Completa (Sermões, Journal, Oração, Tarefas, Estudos)
 * em formato otimizado para importar no Google Sheets / Google Drive
 */
function exportFullDatabaseForGoogleSheets() {
  const allRecords = getFullDatabaseRecords();

  if (allRecords.length === 0) {
    showToast('Ainda não existem registros para exportar');
    return;
  }

  // Cabeçalhos compatíveis com Google Sheets
  const headers = [
    'ID',
    'Tipo_Registro',
    'Data',
    'Titulo_Tema',
    'Passagem_Biblica',
    'Pregador_Autor',
    'Categoria',
    'Oracao_Intercessao',
    'Tarefas_Do_Dia',
    'Conteudo_Texto',
    'Data_Registro'
  ];

  const rows = allRecords.map(r => {
    const escapeCsv = (val) => `"${String(val || '').replace(/"/g, '""').replace(/\r?\n/g, ' ')}"`;
    return [
      escapeCsv(r.id),
      escapeCsv(r.tipo),
      escapeCsv(r.data),
      escapeCsv(r.titulo),
      escapeCsv(r.passagem),
      escapeCsv(r.pregador || r.preacher),
      escapeCsv(r.categoria),
      escapeCsv(r.oracao),
      escapeCsv(r.tarefas),
      escapeCsv(r.conteudo),
      escapeCsv(r.dataRegistro)
    ].join(',');
  });

  const csvContent = [headers.join(','), ...rows].join('\r\n');
  const blob = new Blob(['\ufeff', csvContent], { type: 'text/csv;charset=utf-8;' });
  triggerDownload(blob, 'ASCD_Base_de_Dados_Google_Sheets.csv');
  showToast(`📊 Base de dados completa com ${allRecords.length} registro(s) exportada para o Google Sheets / Google Drive!`);
}

/**
 * Abrir Modal de Sincronização com o Google Sheets
 */
let _switchSheetsModalTab = null;

function openSheetsSyncModal(initialTab) {
  const modal = document.getElementById('sheets-sync-modal');
  if (!modal) return;

  const urlInput = document.getElementById('input-sheets-webhook-url');
  if (urlInput) {
    const savedUrl = localStorage.getItem('ascd_sheets_webhook_url') || '';
    urlInput.value = savedUrl;
  }

  const codeDisplay = document.getElementById('apps-script-code-display');
  if (codeDisplay && !codeDisplay.textContent.trim()) {
    codeDisplay.textContent = getAppsScriptCodeText();
  }

  const statusEl = document.getElementById('sheets-sync-status');
  if (statusEl) {
    statusEl.textContent = '';
  }

  if (initialTab && typeof _switchSheetsModalTab === 'function') {
    _switchSheetsModalTab(initialTab);
  }

  modal.classList.add('open');
}

/**
 * Configurar eventos do Modal de Sincronização, Backup & Bíblia Offline
 */
function setupSheetsSyncModal() {
  const tabDirect = document.getElementById('tab-btn-sync-direct');
  const tabBackup = document.getElementById('tab-btn-sync-backup');
  const tabOffline = document.getElementById('tab-btn-sync-offline');
  const tabSecurity = document.getElementById('tab-btn-sync-security');
  const tabCsv = document.getElementById('tab-btn-sync-csv');

  const panelDirect = document.getElementById('sync-panel-direct');
  const panelBackup = document.getElementById('sync-panel-backup');
  const panelOffline = document.getElementById('sync-panel-offline');
  const panelSecurity = document.getElementById('sync-panel-security');
  const panelCsv = document.getElementById('sync-panel-csv');

  const tabMap = {
    direct:   { btn: tabDirect,   panel: panelDirect },
    backup:   { btn: tabBackup,   panel: panelBackup },
    offline:  { btn: tabOffline,  panel: panelOffline },
    security: { btn: tabSecurity, panel: panelSecurity },
    csv:      { btn: tabCsv,      panel: panelCsv }
  };

  function switchModalTab(key) {
    Object.values(tabMap).forEach(({ btn, panel }) => {
      if (btn) {
        btn.classList.remove('btn-primary');
        btn.classList.add('btn-secondary');
      }
      if (panel) {
        panel.style.display = 'none';
        panel.classList.remove('active');
      }
    });

    const target = tabMap[key] || tabMap.direct;
    if (target.btn) {
      target.btn.classList.add('btn-primary');
      target.btn.classList.remove('btn-secondary');
    }
    if (target.panel) {
      target.panel.style.display = 'block';
      target.panel.classList.add('active');
    }
    if (key === 'offline') {
      renderOfflineBibleManager();
    }
  }

  _switchSheetsModalTab = switchModalTab;

  if (tabDirect) tabDirect.addEventListener('click', () => switchModalTab('direct'));
  if (tabBackup) tabBackup.addEventListener('click', () => switchModalTab('backup'));
  if (tabOffline) tabOffline.addEventListener('click', () => switchModalTab('offline'));
  if (tabSecurity) tabSecurity.addEventListener('click', () => switchModalTab('security'));
  if (tabCsv) tabCsv.addEventListener('click', () => switchModalTab('csv'));

  // Botões de acesso direto (Topbar e Leitor Bíblico)
  const btnTopbarBackup = document.getElementById('btn-topbar-backup-offline');
  if (btnTopbarBackup) {
    btnTopbarBackup.addEventListener('click', () => openSheetsSyncModal('backup'));
  }

  const btnOpenBibleOffline = document.getElementById('btn-open-bible-offline');
  if (btnOpenBibleOffline) {
    btnOpenBibleOffline.addEventListener('click', () => openSheetsSyncModal('offline'));
  }

  const btnDownloadAllOffline = document.getElementById('btn-download-all-bibles-offline');
  if (btnDownloadAllOffline) {
    btnDownloadAllOffline.addEventListener('click', () => downloadAllBibleVersionsOffline());
  }

  // Gestão de Alteração de Palavra-passe
  const currentPwdInput = document.getElementById('input-current-app-pwd');
  const newPwdInput = document.getElementById('input-new-app-pwd');
  const confirmPwdInput = document.getElementById('input-confirm-app-pwd');
  const btnSavePwd = document.getElementById('btn-save-new-app-pwd');
  const btnResetPwd = document.getElementById('btn-reset-default-pwd');
  const pwdStatusEl = document.getElementById('security-pwd-status');

  if (btnSavePwd) {
    btnSavePwd.addEventListener('click', () => {
      const curVal = (currentPwdInput?.value || '').trim();
      const newVal = (newPwdInput?.value || '').trim();
      const confVal = (confirmPwdInput?.value || '').trim();
      const actualPwd = localStorage.getItem('ascd_custom_password') || DEFAULT_AUTH_PASSWORD;

      if (!curVal || !newVal || !confVal) {
        if (pwdStatusEl) {
          pwdStatusEl.style.color = '#DC2626';
          pwdStatusEl.textContent = 'Por favor, preencha todos os campos.';
        }
        return;
      }

      if (curVal !== actualPwd) {
        if (pwdStatusEl) {
          pwdStatusEl.style.color = '#DC2626';
          pwdStatusEl.textContent = 'A palavra-passe atual está incorreta.';
        }
        return;
      }

      if (newVal.length < 4) {
        if (pwdStatusEl) {
          pwdStatusEl.style.color = '#DC2626';
          pwdStatusEl.textContent = 'A nova palavra-passe deve ter pelo menos 4 caracteres.';
        }
        return;
      }

      if (newVal !== confVal) {
        if (pwdStatusEl) {
          pwdStatusEl.style.color = '#DC2626';
          pwdStatusEl.textContent = 'A nova palavra-passe e a confirmação não coincidem.';
        }
        return;
      }

      localStorage.setItem('ascd_custom_password', newVal);
      if (currentPwdInput) currentPwdInput.value = '';
      if (newPwdInput) newPwdInput.value = '';
      if (confirmPwdInput) confirmPwdInput.value = '';

      if (pwdStatusEl) {
        pwdStatusEl.style.color = '#059669';
        pwdStatusEl.textContent = '✅ Palavra-passe alterada com sucesso!';
      }
      showToast('✓ Palavra-passe atualizada com sucesso!');
    });
  }

  if (btnResetPwd) {
    btnResetPwd.addEventListener('click', () => {
      if (confirm('Deseja restaurar a palavra-passe padrão ("ascd2026")?')) {
        localStorage.removeItem('ascd_custom_password');
        if (currentPwdInput) currentPwdInput.value = '';
        if (newPwdInput) newPwdInput.value = '';
        if (confirmPwdInput) confirmPwdInput.value = '';
        if (pwdStatusEl) {
          pwdStatusEl.style.color = '#059669';
          pwdStatusEl.textContent = '✅ Palavra-passe restaurada para a predefinida (ascd2026).';
        }
        showToast('Palavra-passe restaurada para ascd2026');
      }
    });
  }

  // Botão Único: Sincronizar Tudo Agora (Puxa novidades + Envia alterações)
  const btnSyncAll = document.getElementById('btn-sync-all-now');
  if (btnSyncAll) {
    btnSyncAll.addEventListener('click', async () => {
      btnSyncAll.disabled = true;
      const statusEl = document.getElementById('sheets-sync-status');
      if (statusEl) {
        statusEl.style.color = 'var(--text-secondary)';
        statusEl.textContent = '⏳ A sincronizar com a Nuvem Firebase...';
      }
      try {
        await syncAllNow(true);
        if (statusEl) {
          statusEl.style.color = '#059669';
          statusEl.textContent = '✅ Sincronização concluída com sucesso!';
        }
      } catch (err) {
        if (statusEl) {
          statusEl.style.color = '#DC2626';
          statusEl.textContent = 'Erro ao sincronizar: ' + err.message;
        }
      } finally {
        btnSyncAll.disabled = false;
      }
    });
  }

  // Botão Testar Conexão com a Nuvem
  const btnTestConn = document.getElementById('btn-test-sheets-connection');
  if (btnTestConn) {
    btnTestConn.addEventListener('click', testGoogleSheetsConnection);
  }

  // Botão Descarregar CSV dentro do modal
  const btnDownloadCsv = document.getElementById('btn-download-sheets-csv');
  if (btnDownloadCsv) {
    btnDownloadCsv.addEventListener('click', exportFullDatabaseForGoogleSheets);
  }

  // Botão Copiar Código Apps Script
  const btnCopyCode = document.getElementById('btn-copy-apps-script');
  if (btnCopyCode) {
    btnCopyCode.addEventListener('click', () => {
      const code = getAppsScriptCodeText();
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(code).then(() => {
          const origText = btnCopyCode.innerHTML;
          btnCopyCode.innerHTML = '✅ Código Copiado!';
          showToast('📋 Código do Apps Script copiado para a área de transferência!');
          setTimeout(() => {
            btnCopyCode.innerHTML = origText;
          }, 2500);
        }).catch(() => {
          fallbackCopyText(code, btnCopyCode);
        });
      } else {
        fallbackCopyText(code, btnCopyCode);
      }
    });
  }

  function fallbackCopyText(text, btn) {
    const codeDisplay = document.getElementById('apps-script-code-display');
    if (codeDisplay) {
      const range = document.createRange();
      range.selectNodeContents(codeDisplay);
      const sel = window.getSelection();
      sel.removeAllRanges();
      sel.addRange(range);
      showToast('Código selecionado! Pressione Ctrl+C para copiar.');
    }
  }

  // Fechar modal ao clicar no botão X ou fora
  const btnClose = document.getElementById('btn-close-sheets-modal');
  if (btnClose) {
    btnClose.addEventListener('click', () => {
      const modal = document.getElementById('sheets-sync-modal');
      if (modal) modal.classList.remove('open');
    });
  }

  const modal = document.getElementById('sheets-sync-modal');
  if (modal) {
    modal.addEventListener('click', (e) => {
      if (e.target === modal) {
        modal.classList.remove('open');
      }
    });
  }

  // ─── BACKUP ENTRE DISPOSITIVOS ───────────────────────────────────────
  const btnExportBackup = document.getElementById('btn-export-backup');
  if (btnExportBackup) {
    btnExportBackup.addEventListener('click', exportFullBackup);
  }

  const inputImportBackup = document.getElementById('input-import-backup');
  if (inputImportBackup) {
    inputImportBackup.addEventListener('change', (e) => {
      const file = e.target.files[0];
      if (file) importFullBackup(file);
      e.target.value = '';
    });
  }
}

// ═══════════════════════════════════════════════════════════════
// BACKUP COMPLETO — EXPORTAR / IMPORTAR ENTRE DISPOSITIVOS (v2.0)
// ═══════════════════════════════════════════════════════════════

function exportFullBackup() {
  const backup = {
    version: '2.0',
    app: 'ASCD Notas',
    exportedAt: new Date().toISOString(),
    device: /iPad|Macintosh/i.test(navigator.userAgent) ? 'iPad/Mac' : (/Android/i.test(navigator.userAgent) ? 'Android' : 'Computador'),
    data: {
      notes: ASCD.notes || [],
      sermons: ASCD.sermons || [],
      journalEntries: ASCD.journalEntries || {},
      biblePageNotes: ASCD.biblePageNotes || {},
      bibleTextHighlights: ASCD.bibleTextHighlights || {},
      bibleVerseColors: ASCD.bibleVerseColors || {},
      bibleMarginNotes: ASCD.bibleMarginNotes || {},
      devotionalFavorites: ASCD.devotionalFavorites || [],
      deletedIds: ASCD.deletedIds || [],
      settings: {
        bibleVersion: ASCD.currentBibleVersion || 'nvi',
        theme: localStorage.getItem('ascd_theme') || ASCD.theme || 'youversion',
        devotionalFontSize: ASCD.devotionalFontSize || 100,
        bibleFontSize: parseInt(localStorage.getItem('ascd_bible_font_size'), 10) || 17,
        lastBibleBook: ASCD.currentBibleBook || 'sl',
        lastBibleChapter: ASCD.currentBibleChapter || 23
      }
    }
  };

  const json = JSON.stringify(backup, null, 2);
  const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);

  const dateStr = new Date().toISOString().slice(0, 10);
  const a = document.createElement('a');
  a.href = url;
  a.download = `ASCD_Backup_${dateStr}.json`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 3000);

  // Mostrar resumo detalhado do backup
  const info = document.getElementById('export-backup-info');
  if (info) {
    const nNotes = (ASCD.notes || []).length;
    const nSermons = (ASCD.sermons || []).length;
    const nJournal = Object.keys(ASCD.journalEntries || {}).length;
    const nMargin = Object.values(ASCD.bibleMarginNotes || {}).reduce((acc, arr) => acc + (Array.isArray(arr) ? arr.length : 0), 0);
    const nHighlights = Object.keys(ASCD.bibleTextHighlights || {}).length + Object.keys(ASCD.bibleVerseColors || {}).length;
    const sizeStr = json.length > 1024 * 1024
      ? `${(json.length / (1024 * 1024)).toFixed(2)} MB`
      : `${(json.length / 1024).toFixed(1)} KB`;
    info.innerHTML = `✅ Guardado (${sizeStr}): ${nJournal} diário • ${nNotes} estudos • ${nSermons} sermões • ${nMargin} notas bíblicas • ${nHighlights} marcações`;
  }
  showToast('📦 Ficheiro de backup guardado com sucesso!');
}

function importFullBackup(file) {
  const status = document.getElementById('import-backup-status');
  if (status) status.textContent = '⏳ A ler ficheiro de backup...';

  const reader = new FileReader();
  reader.onload = (e) => {
    try {
      const backup = JSON.parse(e.target.result);

      // Validar estrutura mínima
      if (!backup || !backup.data || typeof backup.data !== 'object') {
        throw new Error('Ficheiro de backup inválido ou corrompido.');
      }

      const d = backup.data;

      const nNotes = Array.isArray(d.notes) ? d.notes.length : 0;
      const nSermons = Array.isArray(d.sermons) ? d.sermons.length : 0;
      const nJournal = d.journalEntries ? Object.keys(d.journalEntries).length : 0;
      const nMargin = d.bibleMarginNotes
        ? Object.values(d.bibleMarginNotes).reduce((acc, arr) => acc + (Array.isArray(arr) ? arr.length : 0), 0)
        : 0;
      const total = nNotes + nSermons + nJournal + nMargin + (d.biblePageNotes ? Object.keys(d.biblePageNotes).length : 0);
      const exportDate = backup.exportedAt ? new Date(backup.exportedAt).toLocaleString('pt-PT') : 'data desconhecida';

      if (!confirm(
        `Importar backup de ${exportDate}?\n\n` +
        `• Diário: ${nJournal} dias\n` +
        `• Caderno de Estudos: ${nNotes} notas\n` +
        `• Sermões: ${nSermons}\n` +
        `• Notas na Margem da Bíblia: ${nMargin}\n\n` +
        `Os dados actuais deste dispositivo serão substituídos. Continuar?`
      )) {
        if (status) status.textContent = '⚠️ Importação cancelada.';
        return;
      }

      // Restaurar TODOS os dados
      if (Array.isArray(d.notes)) ASCD.notes = d.notes;
      if (Array.isArray(d.sermons)) ASCD.sermons = d.sermons;
      if (d.journalEntries && typeof d.journalEntries === 'object') ASCD.journalEntries = d.journalEntries;
      if (d.biblePageNotes && typeof d.biblePageNotes === 'object') ASCD.biblePageNotes = d.biblePageNotes;
      if (d.bibleTextHighlights && typeof d.bibleTextHighlights === 'object') ASCD.bibleTextHighlights = d.bibleTextHighlights;
      if (d.bibleVerseColors && typeof d.bibleVerseColors === 'object') ASCD.bibleVerseColors = d.bibleVerseColors;
      if (d.bibleMarginNotes && typeof d.bibleMarginNotes === 'object') ASCD.bibleMarginNotes = d.bibleMarginNotes;
      if (Array.isArray(d.devotionalFavorites)) ASCD.devotionalFavorites = d.devotionalFavorites;
      if (Array.isArray(d.deletedIds)) ASCD.deletedIds = d.deletedIds;

      // Guardar tudo no localStorage
      try { localStorage.setItem('ascd_notes', JSON.stringify(ASCD.notes)); } catch (_) {}
      try { localStorage.setItem('ascd_sermons', JSON.stringify(ASCD.sermons)); } catch (_) {}
      try { localStorage.setItem('ascd_journal', JSON.stringify(ASCD.journalEntries)); } catch (_) {}
      try { localStorage.setItem('ascd_bible_page_notes', JSON.stringify(ASCD.biblePageNotes)); } catch (_) {}
      try { localStorage.setItem('ascd_bible_text_highlights', JSON.stringify(ASCD.bibleTextHighlights)); } catch (_) {}
      try { localStorage.setItem('ascd_verse_colors', JSON.stringify(ASCD.bibleVerseColors)); } catch (_) {}
      try { localStorage.setItem('ascd_margin_notes', JSON.stringify(ASCD.bibleMarginNotes)); } catch (_) {}
      try { localStorage.setItem('ascd_devotional_favs', JSON.stringify(ASCD.devotionalFavorites)); } catch (_) {}
      try { localStorage.setItem('ascd_deleted_ids', JSON.stringify(ASCD.deletedIds || [])); } catch (_) {}

      // Restaurar definições se existirem
      if (d.settings && typeof d.settings === 'object') {
        if (d.settings.theme) {
          const validTheme = ['youversion', 'notas', 'claro', 'marinho'].includes(d.settings.theme) ? d.settings.theme : 'youversion';
          localStorage.setItem('ascd_theme', validTheme);
          if (typeof applyTheme === 'function') applyTheme(validTheme);
        }
        if (d.settings.bibleVersion) {
          const v = ['nvi', 'bpt', 'ntlh', 'aa'].includes(d.settings.bibleVersion) ? d.settings.bibleVersion : 'nvi';
          ASCD.currentBibleVersion = v;
          localStorage.setItem('ascd_bible_version', v);
          const verSel = document.getElementById('bible-version-select');
          if (verSel) verSel.value = v;
        }
        if (d.settings.bibleFontSize) {
          const fs = Math.min(28, Math.max(13, parseInt(d.settings.bibleFontSize, 10) || 17));
          localStorage.setItem('ascd_bible_font_size', String(fs));
        }
        if (d.settings.lastBibleBook) {
          ASCD.currentBibleBook = d.settings.lastBibleBook;
          localStorage.setItem('ascd_last_bible_book', d.settings.lastBibleBook);
        }
        if (d.settings.lastBibleChapter) {
          ASCD.currentBibleChapter = parseInt(d.settings.lastBibleChapter, 10) || 1;
          localStorage.setItem('ascd_last_bible_chapter', String(ASCD.currentBibleChapter));
        }
      }

      // Atualizar todas as vistas
      renderNotesList();
      renderSermonsList();
      renderCalendar();
      renderJournalHistoryList();
      if (typeof loadBibleChapter === 'function') {
        loadBibleChapter(ASCD.currentBibleBook, ASCD.currentBibleChapter);
      }

      // Enviar para a nuvem se autenticado
      if (typeof scheduleAutoSync === 'function') {
        scheduleAutoSync();
      }

      if (status) status.textContent = `✅ ${total} registos importados com sucesso!`;
      showToast(`✅ Backup importado! ${total} registos restaurados.`);

      setTimeout(() => {
        document.getElementById('sheets-sync-modal')?.classList.remove('open');
      }, 1800);

    } catch (err) {
      if (status) status.textContent = `❌ Erro: ${err.message}`;
      showToast('❌ Erro ao importar o backup: ' + err.message);
    }
  };
  reader.readAsText(file);
}

// ═══════════════════════════════════════════════════════════════
// GESTOR DE DOWNLOAD DE BÍBLIAS OFFLINE (IndexedDB)
// ═══════════════════════════════════════════════════════════════
const _offlineDownloadControllers = {};

async function renderOfflineBibleManager() {
  const container = document.getElementById('offline-bible-versions-list');
  if (!container || typeof BIBLE_VERSIONS === 'undefined' || typeof getAllOfflineBibleStatuses !== 'function') return;

  const statuses = await getAllOfflineBibleStatuses();
  container.innerHTML = '';

  BIBLE_VERSIONS.forEach((ver) => {
    const st = statuses[ver.id] || { downloadedBooks: 0, totalBooks: 66, isComplete: false };
    const pct = Math.round((st.downloadedBooks / st.totalBooks) * 100);
    const isDownloading = Boolean(_offlineDownloadControllers[ver.id]);

    let statusBadgeHtml = '';
    if (st.isComplete) {
      statusBadgeHtml = `<span style="display:inline-flex; align-items:center; gap:4px; padding:3px 9px; border-radius:999px; font-size:11.5px; font-weight:700; background:rgba(16,185,129,0.16); color:#059669;">✅ 100% Offline (${st.downloadedBooks}/${st.totalBooks} livros)</span>`;
    } else if (st.downloadedBooks > 0) {
      statusBadgeHtml = `<span style="display:inline-flex; align-items:center; gap:4px; padding:3px 9px; border-radius:999px; font-size:11.5px; font-weight:700; background:rgba(245,158,11,0.16); color:#B45309;">⏳ Parcial (${st.downloadedBooks}/${st.totalBooks} livros)</span>`;
    } else {
      statusBadgeHtml = `<span style="display:inline-flex; align-items:center; gap:4px; padding:3px 9px; border-radius:999px; font-size:11.5px; font-weight:600; background:rgba(100,116,139,0.14); color:var(--text-muted);">☁️ Apenas Online (0/${st.totalBooks})</span>`;
    }

    const card = document.createElement('div');
    card.id = `offline-card-${ver.id}`;
    card.style.cssText = 'background:var(--bg-surface-elevated); border:1px solid var(--border-subtle); border-radius:12px; padding:14px 16px; display:flex; flex-direction:column; gap:10px;';

    card.innerHTML = `
      <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:10px;">
        <div style="display:flex; align-items:center; gap:10px; min-width:200px;">
          <span class="bible-version-badge" style="font-size:12px; padding:4px 9px;">${ver.short}</span>
          <div>
            <div style="font-weight:700; font-size:14px; color:var(--text-primary);">${ver.name}</div>
            <div style="margin-top:3px;" id="offline-badge-${ver.id}">${statusBadgeHtml}</div>
          </div>
        </div>
        <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;" id="offline-actions-${ver.id}">
          ${isDownloading ? `
            <button type="button" class="btn btn-secondary btn-sm" onclick="cancelOfflineBibleDownload('${ver.id}')" style="color:#DC2626; border-color:rgba(220,38,38,0.35);">
              ✕ Cancelar
            </button>
          ` : `
            ${!st.isComplete ? `
              <button type="button" class="btn btn-primary btn-sm" onclick="startOfflineBibleDownload('${ver.id}')">
                ${st.downloadedBooks > 0 ? '▶️ Retomar Download' : '⬇️ Descarregar Offline'}
              </button>
            ` : ''}
            ${st.downloadedBooks > 0 ? `
              <button type="button" class="btn btn-secondary btn-sm" onclick="removeOfflineBibleVersion('${ver.id}')" title="Apagar esta versão do armazenamento offline">
                🗑️ Apagar
              </button>
            ` : ''}
          `}
        </div>
      </div>
      <div id="offline-progress-wrap-${ver.id}" style="display:${isDownloading ? 'block' : 'none'};">
        <div style="display:flex; justify-content:space-between; font-size:11.5px; color:var(--text-secondary); margin-bottom:5px;">
          <span id="offline-progress-text-${ver.id}">A preparar download...</span>
          <strong id="offline-progress-pct-${ver.id}">${pct}%</strong>
        </div>
        <div style="width:100%; height:7px; background:var(--border-subtle); border-radius:999px; overflow:hidden;">
          <div id="offline-progress-bar-${ver.id}" style="width:${pct}%; height:100%; background:var(--accent-gold); border-radius:999px; transition:width 0.2s ease;"></div>
        </div>
      </div>
    `;
    container.appendChild(card);
  });
}

async function startOfflineBibleDownload(versionId) {
  if (!navigator.onLine) {
    showToast('⚠️ Precisa de ligação à Internet para descarregar a Bíblia offline.');
    return;
  }
  if (_offlineDownloadControllers[versionId]) return;

  const verObj = (BIBLE_VERSIONS || []).find(v => v.id === versionId);
  const controller = new AbortController();
  _offlineDownloadControllers[versionId] = controller;

  await renderOfflineBibleManager();

  const wrap = document.getElementById(`offline-progress-wrap-${versionId}`);
  const txt = document.getElementById(`offline-progress-text-${versionId}`);
  const pctEl = document.getElementById(`offline-progress-pct-${versionId}`);
  const bar = document.getElementById(`offline-progress-bar-${versionId}`);
  if (wrap) wrap.style.display = 'block';

  try {
    const result = await downloadBibleVersionOffline(
      versionId,
      ({ completed, total, currentBookName }) => {
        const pct = Math.round((completed / total) * 100);
        if (txt) txt.textContent = currentBookName ? `A guardar ${currentBookName}... (${completed}/${total} livros)` : `${completed}/${total} livros`;
        if (pctEl) pctEl.textContent = `${pct}%`;
        if (bar) bar.style.width = `${pct}%`;
      },
      controller.signal
    );

    delete _offlineDownloadControllers[versionId];
    await renderOfflineBibleManager();

    if (result.aborted) {
      showToast(`⏸️ Download de ${verObj?.short || versionId} pausado (${result.completed}/${result.total} livros guardados).`);
    } else if (result.completed >= result.total) {
      showToast(`✅ Bíblia ${verObj?.short || versionId} 100% disponível Offline!`);
    } else {
      showToast(`⚠️ ${verObj?.short || versionId}: ${result.completed}/${result.total} livros guardados. Pode tocar em "Retomar" para concluir.`);
    }
  } catch (err) {
    delete _offlineDownloadControllers[versionId];
    await renderOfflineBibleManager();
    showToast('❌ Erro ao descarregar Bíblia offline: ' + err.message);
  }
}

function cancelOfflineBibleDownload(versionId) {
  const ctrl = _offlineDownloadControllers[versionId];
  if (ctrl) {
    ctrl.abort();
  }
}

async function removeOfflineBibleVersion(versionId) {
  const verObj = (BIBLE_VERSIONS || []).find(v => v.id === versionId);
  if (!confirm(`Apagar os ficheiros offline da versão ${verObj?.short || versionId} (${verObj?.name || ''}) deste dispositivo?\n\nAs suas notas e sublinhados NÃO serão apagados.`)) {
    return;
  }
  await deleteOfflineBibleVersion(versionId);
  await renderOfflineBibleManager();
  showToast(`🗑️ Cache offline de ${verObj?.short || versionId} removida.`);
}

async function downloadAllBibleVersionsOffline() {
  if (!navigator.onLine) {
    showToast('⚠️ Precisa de ligação à Internet para descarregar as Bíblias.');
    return;
  }
  const btn = document.getElementById('btn-download-all-bibles-offline');
  if (btn) {
    btn.disabled = true;
    btn.textContent = '⏳ A descarregar...';
  }
  try {
    for (const ver of BIBLE_VERSIONS) {
      const st = await getOfflineBibleStatus(ver.id);
      if (!st.isComplete) {
        await startOfflineBibleDownload(ver.id);
      }
    }
    showToast('✅ Todas as versões da Bíblia estão prontas para leitura Offline!');
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.textContent = '⬇️ Descarregar Todas';
    }
  }
}

/**
 * Inicialização e Controle do Indicador de Sincronização em Nuvem (Firebase)
 */
function initSheetsSyncIndicator() {
  const badge = document.getElementById('sheets-autosync-badge');
  if (badge) {
    badge.innerHTML = `⚡ <span style="font-weight:600;">Nuvem Ativa</span>`;
    badge.style.display = 'inline-flex';

    // Ao clicar diretamente no botão do cabeçalho, sincroniza tudo na hora!
    badge.onclick = (e) => {
      e.preventDefault();
      e.stopPropagation();
      syncAllNow(true);
    };
  }
}

/**
 * Sincronização Completa (Tudo-em-Um com Firebase Cloud Firestore):
 * 1. Puxa as novidades mais recentes da nuvem (feitas noutros iPads/computadores)
 * 2. Envia e funde os dados locais para a nuvem
 * 3. Atualiza o indicador visual no cabeçalho
 */
async function syncAllNow(showToasts = true) {
  if (!ASCD_CURRENT_USER) {
    if (showToasts) showToast('🔒 Inicie sessão para sincronizar com a Nuvem.');
    return;
  }
  if (!navigator.onLine) {
    if (showToasts) showToast('⚠️ Sem ligação à Internet no momento.');
    return;
  }

  updateSyncPillBadge('syncing');
  if (showToasts) showToast('🔄 A sincronizar com a Nuvem Firebase...');

  try {
    // 1. PULL: Puxar da Nuvem Firebase
    const pullRes = await pullFromCloud(true);
    if (pullRes === false) {
      throw new Error('Falha ao ler da Nuvem (/api/sync).');
    }

    // 2. PUSH: Gravar/Fundir na Nuvem Firebase
    const pushOk = await executeCloudSync(true);
    if (pushOk === false) {
      throw new Error('Falha ao gravar na Nuvem (/api/sync).');
    }

    const now = new Date();
    const timeStr = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
    updateSyncPillBadge('success', timeStr);

    if (showToasts) {
      showToast('✅ Nuvem atualizada! Todos os seus iPads e telemóveis estão sincronizados.');
    }
  } catch (err) {
    console.warn('Sync all error:', err);
    updateSyncPillBadge('error');
    if (showToasts) {
      showToast('⚠️ Erro ao sincronizar com a Nuvem. Verifique a ligação ou as variáveis do Netlify.');
    }
  }
}

/**
 * Auto-Sincronização com o Firebase Cloud Firestore
 * Acionado automaticamente sempre que algo é escrito ou guardado em qualquer aba
 */
function triggerAutoSyncToCloud(immediate = false) {
  if (autoSyncTimeout) {
    clearTimeout(autoSyncTimeout);
    autoSyncTimeout = null;
  }

  const delay = immediate ? 0 : 1200;
  autoSyncTimeout = setTimeout(() => {
    executeCloudSync(true);
  }, delay);
}

async function executeCloudSync(isAuto = false) {
  if (!navigator.onLine) return;
  if (!ASCD_CURRENT_USER) return; // Nunca chamar /api/sync sem utilizador autenticado
  if (isSyncingCloud) return;
  isSyncingCloud = true;

  updateSyncPillBadge('syncing');

  const records = getFullDatabaseRecords();
  const rawItems = {
    notes: (ASCD.notes || []).map(n => ({
      id: n.id,
      title: n.title,
      category: n.category,
      date: n.date,
      content: n.content,
      mode: n.mode || 'hybrid',
      paperType: n.paperType || 'pautada',
      attachments: Array.isArray(n.attachments) ? n.attachments : [],
      updatedAt: n.updatedAt || n.date || new Date().toISOString()
    })),
    sermons: (ASCD.sermons || []).map(s => ({
      id: s.id,
      title: s.title,
      passage: s.passage,
      preacher: s.preacher,
      date: s.date,
      content: s.content,
      mode: s.mode || 'hybrid',
      attachments: Array.isArray(s.attachments) ? s.attachments : [],
      updatedAt: s.updatedAt || s.date || new Date().toISOString()
    })),
    journalEntries: getCleanJournalEntriesForSync(),
    biblePageNotes: getCleanBibleNotesForSync(),
    bibleVerseColors: ASCD.bibleVerseColors || {},
    bibleTextHighlights: ASCD.bibleTextHighlights || {},
    bibleMarginNotes: ASCD.bibleMarginNotes || {}
  };

  const payload = {
    records: records,
    rawItems: rawItems,
    deletedIds: ASCD.deletedIds || [],
    timestamp: new Date().toISOString(),
    source: 'ASCD • Bíblia & Notas'
  };

  try {
    const idToken = await getAuthIdToken();
    if (!idToken) {
      updateSyncPillBadge('error');
      return;
    }

    const res = await fetch(SYNC_API_ENDPOINT, {
      method: 'PATCH',
      headers: {
        'Authorization': `Bearer ${idToken}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        payload: JSON.stringify(payload)
      })
    });

    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }

    const now = new Date();
    const timeStr = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
    updateSyncPillBadge('success', timeStr);
    if (!isAuto) {
      showToast(`✅ Sincronizado com a Nuvem com sucesso! (${records.length} registros consolidados)`);
    }
    return true;
  } catch (err) {
    console.warn('Firebase sync notice:', err);
    updateSyncPillBadge('error');
    return false;
  } finally {
    isSyncingCloud = false;
  }
}

function getCleanJournalEntriesForSync() {
  const clean = {};
  if (!ASCD.journalEntries) return clean;
  Object.keys(ASCD.journalEntries).forEach(dateStr => {
    const j = ASCD.journalEntries[dateStr];
    if (j) {
      clean[dateStr] = {
        date: j.date || dateStr,
        title: j.title || '',
        verse: j.verse || '',
        prayer: j.prayer || '',
        tasks: j.tasks || [],
        attachments: Array.isArray(j.attachments) ? j.attachments : [],
        content: j.content || '',
        mode: j.mode || 'hybrid',
        paperType: j.paperType || 'pautada',
        updatedAt: j.updatedAt || dateStr || new Date().toISOString()
      };
    }
  });
  return clean;
}

function getCleanBibleNotesForSync() {
  const clean = {};
  if (!ASCD.biblePageNotes) return clean;
  Object.keys(ASCD.biblePageNotes).forEach(key => {
    const b = ASCD.biblePageNotes[key];
    if (b) {
      clean[key] = {
        bookId: b.bookId || '',
        chapterNum: b.chapterNum || 1,
        title: b.title || '',
        content: b.content || '',
        mode: b.mode || 'text',
        updatedAt: b.updatedAt || new Date().toISOString()
      };
    }
  });
  return clean;
}

/**
 * Puxar e Fundir Dados do Firebase Cloud Firestore para o Dispositivo Local
 * Chamado automaticamente ao abrir a aplicação, focar na janela e periodicamente
 */
async function pullFromCloud(silent = false) {
  if (!navigator.onLine) return false;
  if (!ASCD_CURRENT_USER) return false; // Nunca chamar /api/sync sem utilizador autenticado
  if (isSyncingCloud) return false;
  isSyncingCloud = true;

  updateSyncPillBadge('syncing');

  try {
    const idToken = await getAuthIdToken();
    if (!idToken) {
      updateSyncPillBadge('error');
      return false;
    }

    const res = await fetch(SYNC_API_ENDPOINT, {
      method: 'GET',
      headers: {
        'Authorization': `Bearer ${idToken}`,
        'Accept': 'application/json'
      }
    });

    if (!res.ok) {
      if (res.status === 404) {
        updateSyncPillBadge('success');
        return 'empty';
      }
      throw new Error(`HTTP ${res.status}`);
    }

    const doc = await res.json();
    if (!doc || typeof doc.payload !== 'string' || !doc.payload) {
      updateSyncPillBadge('success');
      return false;
    }

    const remotePayload = JSON.parse(doc.payload);
    const d = remotePayload.rawItems || {};
    const remoteDeletedIds = remotePayload.deletedIds || [];
    let addedCount = 0;

    // Sincronizar deletedIds bidirecionalmente
    if (Array.isArray(remoteDeletedIds)) {
      if (!ASCD.deletedIds) ASCD.deletedIds = [];
      remoteDeletedIds.forEach(id => {
        if (!ASCD.deletedIds.includes(id)) ASCD.deletedIds.push(id);
      });
      // Remover itens locais marcados como apagados
      ASCD.notes = (ASCD.notes || []).filter(n => !ASCD.deletedIds.includes(n.id));
      ASCD.sermons = (ASCD.sermons || []).filter(s => !ASCD.deletedIds.includes(s.id));
      Object.keys(ASCD.journalEntries || {}).forEach(dateStr => {
        if (ASCD.deletedIds.includes('JOURNAL-' + dateStr)) {
          delete ASCD.journalEntries[dateStr];
        }
      });
      Object.keys(ASCD.biblePageNotes || {}).forEach(key => {
        if (ASCD.deletedIds.includes('BIBLIA-' + key)) {
          delete ASCD.biblePageNotes[key];
        }
      });
    }

    // 1. Fundir Caderno de Notas
    if (d.notes && Array.isArray(d.notes)) {
      d.notes.forEach(remoteNote => {
        if (!remoteNote || !remoteNote.id) return;
        if (ASCD.deletedIds && ASCD.deletedIds.includes(remoteNote.id)) return;

        const localIdx = ASCD.notes.findIndex(n => n.id === remoteNote.id);
        if (localIdx === -1) {
          ASCD.notes.unshift(remoteNote);
          addedCount++;
        } else {
          const local = ASCD.notes[localIdx];
          const remoteTime = remoteNote.updatedAt ? new Date(remoteNote.updatedAt).getTime() : 0;
          const localTime = local.updatedAt ? new Date(local.updatedAt).getTime() : 0;
          const remoteIsNewer = remoteTime >= localTime;

          if (remoteIsNewer || (!local.content && remoteNote.content)) {
            if (remoteNote.title) local.title = remoteNote.title;
            if (remoteNote.content !== undefined) local.content = remoteNote.content;
            if (remoteNote.category) local.category = remoteNote.category;
            if (remoteNote.mode) local.mode = remoteNote.mode;
            if (remoteNote.paperType) local.paperType = remoteNote.paperType;
            if (Array.isArray(remoteNote.attachments)) local.attachments = remoteNote.attachments;
            if (remoteNote.updatedAt) local.updatedAt = remoteNote.updatedAt;
            addedCount++;
          }
        }
      });
    }

    // 2. Fundir Sermões
    if (d.sermons && Array.isArray(d.sermons)) {
      d.sermons.forEach(remoteSermon => {
        if (!remoteSermon || !remoteSermon.id) return;
        if (ASCD.deletedIds && ASCD.deletedIds.includes(remoteSermon.id)) return;

        const localIdx = ASCD.sermons.findIndex(s => s.id === remoteSermon.id);
        if (localIdx === -1) {
          ASCD.sermons.unshift(remoteSermon);
          addedCount++;
        } else {
          const local = ASCD.sermons[localIdx];
          const remoteTime = remoteSermon.updatedAt ? new Date(remoteSermon.updatedAt).getTime() : 0;
          const localTime = local.updatedAt ? new Date(local.updatedAt).getTime() : 0;
          const remoteIsNewer = remoteTime >= localTime;

          if (remoteIsNewer || (!local.content && remoteSermon.content)) {
            if (remoteSermon.title) local.title = remoteSermon.title;
            if (remoteSermon.passage) local.passage = remoteSermon.passage;
            if (remoteSermon.preacher) local.preacher = remoteSermon.preacher;
            if (remoteSermon.content !== undefined) local.content = remoteSermon.content;
            if (remoteSermon.mode) local.mode = remoteSermon.mode;
            if (remoteSermon.updatedAt) local.updatedAt = remoteSermon.updatedAt;
            addedCount++;
          }
        }
      });
    }

    // 3. Fundir Diário (Journal)
    if (d.journalEntries && typeof d.journalEntries === 'object') {
      Object.keys(d.journalEntries).forEach(dateStr => {
        if (ASCD.deletedIds && ASCD.deletedIds.includes('JOURNAL-' + dateStr)) return;
        const remoteJ = d.journalEntries[dateStr];
        if (!remoteJ) return;

        // Ignorar registros de exemplo/mock para começar sempre do vazio
        if (remoteJ.title === 'Meditações Matinais e Gratidão' || (remoteJ.tasks && remoteJ.tasks.some(t => t.id === 't-1' || t.id === 't-2' || t.id === 't-3'))) {
          return;
        }

        if (!ASCD.journalEntries[dateStr]) {
          ASCD.journalEntries[dateStr] = remoteJ;
          addedCount++;
        } else {
          const localJ = ASCD.journalEntries[dateStr];
          const remoteTime = remoteJ.updatedAt ? new Date(remoteJ.updatedAt).getTime() : 0;
          const localTime = localJ.updatedAt ? new Date(localJ.updatedAt).getTime() : 0;
          const remoteIsNewer = remoteTime >= localTime;

          let changed = false;

          // Merge inteligente de tarefas por ID (nunca apaga tarefas existentes)
          const taskMap = new Map();
          (remoteJ.tasks || []).forEach(t => { if (t && t.id) taskMap.set(t.id, t); });
          (localJ.tasks || []).forEach(t => {
            if (t && t.id) {
              if (!taskMap.has(t.id) || !remoteIsNewer) {
                taskMap.set(t.id, t);
              }
            }
          });
          const mergedTasks = Array.from(taskMap.values());
          if (JSON.stringify(mergedTasks) !== JSON.stringify(localJ.tasks || [])) {
            localJ.tasks = mergedTasks;
            changed = true;
          }

          if (remoteIsNewer) {
            if (remoteJ.title && remoteJ.title !== localJ.title) { localJ.title = remoteJ.title; changed = true; }
            if (remoteJ.verse !== undefined && remoteJ.verse !== localJ.verse) { localJ.verse = remoteJ.verse; changed = true; }
            if (remoteJ.prayer !== undefined && remoteJ.prayer !== localJ.prayer) { localJ.prayer = remoteJ.prayer; changed = true; }
            if (remoteJ.content !== undefined && remoteJ.content !== localJ.content) { localJ.content = remoteJ.content; changed = true; }
            if (remoteJ.mode) localJ.mode = remoteJ.mode;
            if (remoteJ.paperType) localJ.paperType = remoteJ.paperType;
            if (Array.isArray(remoteJ.attachments)) localJ.attachments = remoteJ.attachments;
            if (remoteJ.updatedAt) localJ.updatedAt = remoteJ.updatedAt;
          } else {
            // Preencher campos que faltam no local mesmo que o local pareça mais recente
            if (!localJ.title && remoteJ.title) {
              localJ.title = remoteJ.title; changed = true;
            }
            if (!localJ.verse && remoteJ.verse) { localJ.verse = remoteJ.verse; changed = true; }
            if ((!localJ.prayer || localJ.prayer === '<br>' || localJ.prayer === '<p><br></p>') && remoteJ.prayer && remoteJ.prayer !== '<br>') {
              localJ.prayer = remoteJ.prayer; changed = true;
            }
            if ((!localJ.content || localJ.content === '<br>' || localJ.content === '<p><br></p>') && remoteJ.content && remoteJ.content !== '<br>') {
              localJ.content = remoteJ.content; changed = true;
            }
          }
          if (changed) addedCount++;
        }
      });
    }

    // 4. Fundir Notas de Páginas Bíblicas
    if (d.biblePageNotes && typeof d.biblePageNotes === 'object') {
      Object.keys(d.biblePageNotes).forEach(key => {
        if (ASCD.deletedIds && ASCD.deletedIds.includes('BIBLIA-' + key)) return;
        const remoteB = d.biblePageNotes[key];
        if (!remoteB) return;

        if (!ASCD.biblePageNotes[key]) {
          ASCD.biblePageNotes[key] = remoteB;
          addedCount++;
        } else {
          const localB = ASCD.biblePageNotes[key];
          const remoteTime = remoteB.updatedAt ? new Date(remoteB.updatedAt).getTime() : 0;
          const localTime = localB.updatedAt ? new Date(localB.updatedAt).getTime() : 0;
          if (remoteTime >= localTime || (!localB.content && remoteB.content)) {
            if (remoteB.title) localB.title = remoteB.title;
            if (remoteB.content !== undefined) localB.content = remoteB.content;
            if (remoteB.updatedAt) localB.updatedAt = remoteB.updatedAt;
            addedCount++;
          }
        }
      });
    }

    // 5. Fundir Marcadores de Cor dos Versículos Bíblicos
    if (d.bibleVerseColors && typeof d.bibleVerseColors === 'object') {
      if (!ASCD.bibleVerseColors) ASCD.bibleVerseColors = {};
      Object.keys(d.bibleVerseColors).forEach(key => {
        const remoteMap = d.bibleVerseColors[key];
        if (!remoteMap || typeof remoteMap !== 'object') return;
        if (!ASCD.bibleVerseColors[key]) {
          ASCD.bibleVerseColors[key] = remoteMap;
        } else {
          Object.assign(ASCD.bibleVerseColors[key], remoteMap);
        }
      });
    }

    // 5b. Fundir Marcadores por Palavra / Frase na Bíblia
    if (d.bibleTextHighlights && typeof d.bibleTextHighlights === 'object') {
      if (!ASCD.bibleTextHighlights) ASCD.bibleTextHighlights = {};
      Object.keys(d.bibleTextHighlights).forEach(key => {
        const remoteMap = d.bibleTextHighlights[key];
        if (!remoteMap || typeof remoteMap !== 'object') return;
        if (!ASCD.bibleTextHighlights[key]) {
          ASCD.bibleTextHighlights[key] = remoteMap;
        } else {
          Object.assign(ASCD.bibleTextHighlights[key], remoteMap);
        }
      });
    }

    // 6. Fundir Notas Livres na Margem da Bíblia
    if (d.bibleMarginNotes && typeof d.bibleMarginNotes === 'object') {
      if (!ASCD.bibleMarginNotes) ASCD.bibleMarginNotes = {};
      Object.keys(d.bibleMarginNotes).forEach(key => {
        const remoteList = d.bibleMarginNotes[key];
        if (!Array.isArray(remoteList)) return;
        if (!ASCD.bibleMarginNotes[key]) {
          ASCD.bibleMarginNotes[key] = remoteList;
        } else {
          const localMap = new Map(ASCD.bibleMarginNotes[key].map(n => [n.id, n]));
          remoteList.forEach(rn => {
            const ln = localMap.get(rn.id);
            if (!ln) {
              localMap.set(rn.id, rn);
            } else {
              const rTime = rn.updatedAt ? new Date(rn.updatedAt).getTime() : 0;
              const lTime = ln.updatedAt ? new Date(ln.updatedAt).getTime() : 0;
              if (rTime >= lTime) localMap.set(rn.id, rn);
            }
          });
          ASCD.bibleMarginNotes[key] = Array.from(localMap.values());
        }
      });
    }

    // Salvar nos dados locais do dispositivo
    try { localStorage.setItem('ascd_notes', JSON.stringify(ASCD.notes)); } catch (_) {}
    try { localStorage.setItem('ascd_sermons', JSON.stringify(ASCD.sermons)); } catch (_) {}
    try { localStorage.setItem('ascd_journal', JSON.stringify(ASCD.journalEntries)); } catch (_) {}
    try { localStorage.setItem('ascd_bible_page_notes', JSON.stringify(ASCD.biblePageNotes)); } catch (_) {}
    try { localStorage.setItem('ascd_verse_colors', JSON.stringify(ASCD.bibleVerseColors)); } catch (_) {}
    try { localStorage.setItem('ascd_bible_text_highlights', JSON.stringify(ASCD.bibleTextHighlights)); } catch (_) {}
    try { localStorage.setItem('ascd_margin_notes', JSON.stringify(ASCD.bibleMarginNotes)); } catch (_) {}
    try { localStorage.setItem('ascd_deleted_ids', JSON.stringify(ASCD.deletedIds)); } catch (_) {}

    // Atualizar as telas da app
    renderNotesList();
    renderSermonsList();
    renderCalendar();
    renderJournalHistoryList();
    if (typeof updateBiblePageSavedBadge === 'function') {
      updateBiblePageSavedBadge();
    }
    if (ASCD.activeTab === 'biblia') {
      const isEditingMargin = document.activeElement && document.activeElement.classList.contains('margin-note-editor');
      if (!isEditingMargin) {
        if (typeof renderMarginNotes === 'function') renderMarginNotes();
        if (typeof loadBibleChapter === 'function') {
          loadBibleChapter(ASCD.currentBibleBook, ASCD.currentBibleChapter);
        }
      }
    }

    // RECARREGAR O REGISTRO ATIVO NA TELA
    if (ASCD.activeTab === 'journal' && ASCD.currentJournalDate) {
      const isEditingJournal = document.activeElement && (
        document.activeElement.id === 'journal-title-input' ||
        document.activeElement.id === 'journal-verse-input' ||
        document.activeElement.id === 'journal-prayer-editor' ||
        document.activeElement.id === 'journal-text-editor'
      );
      if (!isEditingJournal) {
        loadJournalEntryForDate(ASCD.currentJournalDate);
      }
    } else if (ASCD.activeTab === 'caderno' && ASCD.activeNoteId) {
      const isEditingNote = document.activeElement && (
        document.activeElement.id === 'note-title-input' ||
        document.activeElement.id === 'note-rich-editor'
      );
      if (!isEditingNote) {
        const curNote = ASCD.notes.find(n => n.id === ASCD.activeNoteId);
        if (curNote) {
          const titleEl = document.getElementById('note-title-input');
          const editorEl = document.getElementById('note-rich-editor');
          if (titleEl) titleEl.value = curNote.title || '';
          if (editorEl) editorEl.innerHTML = curNote.content || '';
        }
      }
    } else if (ASCD.activeTab === 'sermoes' && ASCD.activeSermonId) {
      const isEditingSermon = document.activeElement && (
        document.activeElement.id === 'sermon-title-input' ||
        document.activeElement.id === 'sermon-rich-editor'
      );
      if (!isEditingSermon) {
        const curSermon = ASCD.sermons.find(s => s.id === ASCD.activeSermonId);
        if (curSermon) {
          const titleEl = document.getElementById('sermon-title-input');
          const editorEl = document.getElementById('sermon-rich-editor');
          if (titleEl) titleEl.value = curSermon.title || '';
          if (editorEl) editorEl.innerHTML = curSermon.content || '';
        }
      }
    } else if (ASCD.activeTab === 'biblia' && ASCD.isSplitView) {
      if (typeof loadBibleStudyForCurrentChapter === 'function') {
        loadBibleStudyForCurrentChapter();
      }
    }

    const now = new Date();
    const timeStr = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
    updateSyncPillBadge('success', timeStr);

    if (!silent) {
      showToast(addedCount > 0 ? `📥 ${addedCount} registro(s) integrados da Nuvem!` : `☁️ Seus dados já estão perfeitamente sincronizados com a Nuvem.`);
    }
    return true;
  } catch (err) {
    console.warn('Pull from Cloud notice:', err);
    updateSyncPillBadge('success');
    if (!silent) {
      showToast('⚠️ Não foi possível sincronizar com a Nuvem neste momento.');
    }
    return false;
  } finally {
    isSyncingCloud = false;
  }
}

function updateSyncPillBadge(status, timeStr = '') {
  const badge = document.getElementById('sheets-autosync-badge');
  const statusEl = document.getElementById('sheets-sync-status');

  if (badge) {
    if (status === 'syncing') {
      badge.innerHTML = `🔄 <span style="font-weight:600;">A sincronizar...</span>`;
      badge.style.color = '';
      badge.style.background = '';
      badge.style.borderColor = '';
    } else if (status === 'success') {
      badge.innerHTML = `⚡ <span style="font-weight:600;">Nuvem Ativa</span> ${timeStr ? `<small style="opacity:0.7; font-size:11px;">${timeStr}</small>` : ''}`;
      badge.style.color = '';
      badge.style.background = '';
      badge.style.borderColor = '';
    } else if (status === 'error') {
      badge.innerHTML = `⚠️ <span style="color:#DC2626; font-weight:600;">Erro na Nuvem</span>`;
      badge.style.color = '';
      badge.style.background = '';
      badge.style.borderColor = '#FCA5A5';
    }
  }

  if (statusEl) {
    if (status === 'syncing') {
      statusEl.style.color = 'var(--text-secondary)';
      statusEl.textContent = '⏳ A sincronizar com a Nuvem Firebase...';
    } else if (status === 'success') {
      statusEl.style.color = '#16A34A';
      statusEl.textContent = `✅ Sincronizado com a Nuvem às ${timeStr}`;
    } else if (status === 'error') {
      statusEl.style.color = '#DC2626';
      statusEl.textContent = '⚠️ Falha temporária na comunicação com a Nuvem';
    }
  }
}

/**
 * Testar Conexão com o Firebase Cloud Firestore
 */
async function testGoogleSheetsConnection() {
  const statusEl = document.getElementById('sheets-sync-status');
  if (statusEl) {
    statusEl.style.color = 'var(--text-secondary)';
    statusEl.textContent = '⏳ A testar conexão com a Nuvem Firebase...';
  }

  try {
    const res = await fetch(FIREBASE_CONFIG.syncDocUrl, { method: 'GET' });
    if (res.ok) {
      if (statusEl) {
        statusEl.style.color = '#16A34A';
        statusEl.textContent = '✅ Conexão ativa! A Nuvem Firebase está conectada e operacional.';
      }
      showToast('✅ Conexão com a Nuvem Firebase testada e aprovada!');
    } else {
      if (statusEl) {
        statusEl.style.color = '#D97706';
        statusEl.textContent = `⚠️ Conexão respondeu com código ${res.status}.`;
      }
      showToast(`⚠️ Resposta da Nuvem: ${res.status}`);
    }
  } catch (err) {
    if (statusEl) {
      statusEl.style.color = '#DC2626';
      statusEl.textContent = '⚠️ Falha na conexão com a Nuvem: ' + err.message;
    }
    showToast('⚠️ Falha ao contactar a Nuvem Firebase.');
  }
}

async function syncWithGoogleSheetsWebhook() {
  await syncAllNow(true);
}

function getAppsScriptCodeText() {
  return "";
}

/**
 * Exportar um único registro para PDF
 */
function exportToPdf(item, typeName = 'Registro') {
  exportBatchToPdf([item], item.title || typeName);
}

/**
 * Exportar múltiplos registros selecionados para PDF
 */
function exportBatchToPdf(items, title = 'Registros ASCD') {
  if (!items || items.length === 0) {
    showToast('Nenhum registro selecionado para exportar');
    return;
  }

  const pal = getExportThemePalette();

  const itemsHtml = items.map((item) => {
    const metaLines = buildCleanExportMetaLines(item, '');
    const cleanContent = cleanHtmlForWhiteBgExport(item.content || '');
    const cleanPrayer = cleanHtmlForWhiteBgExport(item.prayer || '');

    const metaHtml = `
      <div style="font-size: 13px; color: #374151; margin-bottom: 16px; line-height: 1.6; background:${pal.tintBg}; border-left:4px solid ${pal.accent}; padding:8px 12px; border-radius:4px;">
        ${metaLines}
      </div>
    `;

    let prayerHtml = '';
    if (cleanPrayer && stripHtml(cleanPrayer).trim()) {
      prayerHtml = `
        <div style="margin-top: 14px; background: #FFFFFF; border-left: 4px solid ${pal.accent}; padding: 10px 14px; border-radius: 4px;">
          <h4 style="margin:0 0 6px 0; color:${pal.accentDark}; font-size:14px;">Devocional:</h4>
          <div style="background:#FFFFFF; color:#1C1C1E;">${cleanPrayer}</div>
        </div>
      `;
    }

    let tasksHtml = '';
    if (item.tasks && item.tasks.length > 0) {
      tasksHtml = `
        <div style="margin-top: 14px; background: #FFFFFF; border-left: 4px solid ${pal.accent}; padding: 10px 14px; border-radius: 4px;">
          <h4 style="margin:0 0 6px 0; color:${pal.accentDark}; font-size:14px;">O que Fazer / Metas:</h4>
          <ul style="margin:0; padding-left:20px; font-size:13px; color:#1C1C1E;">
            ${item.tasks.map(t => `<li style="margin-bottom:3px;">${t.done ? '☑️' : '◻️'} ${escapeHtml(t.text)}</li>`).join('')}
          </ul>
        </div>
      `;
    }

    return `
      <div class="document-page" style="background:#FFFFFF !important; color:#1C1C1E !important;">
        <h2 class="title" style="color:${pal.accentDark} !important; border-bottom:2px solid ${pal.accent} !important;">${escapeHtml(item.title || 'Anotação')}</h2>
        ${metaHtml}
        ${prayerHtml}
        ${tasksHtml}
        <div class="content" style="margin-top:14px; background:#FFFFFF !important; color:#1C1C1E !important;">
          ${cleanContent || '<p><em>Sem anotação de texto.</em></p>'}
        </div>
      </div>
    `;
  }).join('');

  // Preencher modal de visualização e preparar exportação em PDF real compatível com iPadOS
  const printModal = document.getElementById('ascd-print-preview-modal');
  const printModalTitle = document.getElementById('print-modal-title');
  const printModalBody = document.getElementById('print-modal-body');
  const printContainer = document.getElementById('ascd-print-container');

  if (printModal && printModalBody) {
    if (printModalTitle) printModalTitle.textContent = `📄 ${title}`;
    printModalBody.innerHTML = itemsHtml;
    if (printContainer) printContainer.innerHTML = itemsHtml;

    // Remover qualquer banner de PDF pronto antigo
    const oldBanner = document.getElementById('ascd-pdf-ready-banner');
    if (oldBanner) oldBanner.remove();

    // Botão Principal: Guardar / Descarregar em PDF
    const btnSavePdf = document.getElementById('btn-modal-save-pdf') || document.getElementById('btn-modal-download-direct-pdf');
    if (btnSavePdf) {
      btnSavePdf.onclick = () => {
        downloadDirectPdf(itemsHtml, title);
      };
    }

    // Botão de Impressão Direta (AirPrint / Impressora)
    const btnPrint = document.getElementById('btn-modal-print') || document.getElementById('btn-modal-single-print');
    if (btnPrint) {
      btnPrint.onclick = () => {
        triggerCleanPrint(itemsHtml, title);
      };
    }

    // Suporte retrocompatível para qualquer elemento residual
    document.getElementById('btn-modal-single-print')?.addEventListener('click', () => {
      downloadDirectPdf(itemsHtml, title);
    });

    printModal.classList.add('open');
    showToast('📄 Documento pronto! Toque em "Guardar em PDF" para descarregar');
  } else {
    downloadDirectPdf(itemsHtml, title);
  }
}

/**
 * Disparar impressão nativa do sistema (AirPrint no iPad e diálogo de impressão no desktop)
 * Executado DIRECTAMENTE de forma síncrona para que o WebKit/Safari nunca bloqueie a ação do utilizador
 */
function triggerCleanPrint(itemsHtml, title) {
  // 1. Atualizar o container de impressão dedicado
  const printContainer = document.getElementById('ascd-print-container');
  if (printContainer) {
    printContainer.innerHTML = itemsHtml;
  }

  // 2. Colocar o DOM ativo em modo de impressão dedicado
  // Remove temporariamente restrições de overflow:hidden e flexbox do iPadOS
  document.documentElement.classList.add('ascd-printing');
  document.body.classList.add('ascd-printing');

  let cleaned = false;
  const cleanup = () => {
    if (cleaned) return;
    cleaned = true;
    document.documentElement.classList.remove('ascd-printing');
    document.body.classList.remove('ascd-printing');
    window.removeEventListener('afterprint', cleanup);
  };

  window.addEventListener('afterprint', cleanup);

  // 3. Chamar window.print() de forma síncrona directa dentro do clique do utilizador
  try {
    window.print();
  } catch (err) {
    console.error('Erro na impressão nativa:', err);
    showToast('⚠️ A transferir ficheiro PDF diretamente...');
    downloadDirectPdf(itemsHtml, title);
  }

  // Fallback de limpeza caso o evento afterprint não seja emitido no Safari móvel
  setTimeout(cleanup, 1200);
}

/**
 * Descarregar ficheiro .PDF diretamente via biblioteca html2pdf
 * 100% funcional no iPad, Safari, Chrome e Desktop
 */
function downloadDirectPdf(itemsHtml, title) {
  showToast('⏳ A gerar ficheiro PDF...');
  const element = document.getElementById('print-modal-body');
  if (!element) {
    triggerCleanPrint(itemsHtml, title);
    return;
  }

  if (typeof html2pdf !== 'undefined') {
    const filename = cleanFilename(title || 'ASCD_Documento') + '.pdf';
    // Criar contentor limpo 100% branco (sem o fundo cinzento do modal de pré-visualização)
    const pdfWrapper = document.createElement('div');
    pdfWrapper.style.cssText = 'background:#FFFFFF; color:#1C1C1E; width:190mm; padding:0; margin:0;';
    pdfWrapper.innerHTML = itemsHtml;
    pdfWrapper.querySelectorAll('.document-page').forEach((pg) => {
      pg.style.boxShadow = 'none';
      pg.style.border = 'none';
      pg.style.borderRadius = '0';
      pg.style.padding = '8mm 8mm';
      pg.style.minHeight = 'auto';
      pg.style.maxWidth = '100%';
      pg.style.background = '#FFFFFF';
    });

    const opt = {
      margin: [10, 10, 10, 10],
      filename: filename,
      image: { type: 'jpeg', quality: 0.96 },
      html2canvas: { scale: 2, useCORS: true, backgroundColor: '#FFFFFF', logging: false },
      jsPDF: { unit: 'mm', format: 'a4', orientation: 'portrait' }
    };
    html2pdf().set(opt).from(pdfWrapper).save().then(() => {
      showToast('✅ Ficheiro PDF transferido com sucesso!');
    }).catch(err => {
      console.warn('html2pdf encontrou um erro, a recorrer à impressão nativa:', err);
      triggerCleanPrint(itemsHtml, title);
    });
  } else {
    triggerCleanPrint(itemsHtml, title);
  }
}

/**
 * Disparador universal de download compatível com iPadOS, iOS Safari e Desktop
 * Utiliza Web Share API com File apenas no iOS/iPadOS; no computador transfere diretamente.
 */
async function triggerDownload(blob, filename, preferDirectDownload = false) {
  const isIOS = (typeof navigator !== 'undefined') && (
    /iPad|iPhone|iPod/.test(navigator.userAgent) || 
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
  );

  // 1. No iPad/iPhone: usar Web Share API apenas quando NÃO for pedido download direto
  // (para documentos Apple Pages usamos download direto para aparecer em Transferências/Ficheiros -> Abrir no Pages)
  if (!preferDirectDownload && isIOS && typeof navigator !== 'undefined' && navigator.canShare && typeof File !== 'undefined') {
    try {
      const cleanMime = (blob.type || '').split(';')[0].trim() || 'application/octet-stream';
      const file = new File([blob], filename, { 
        type: cleanMime,
        lastModified: Date.now()
      });
      if (navigator.canShare({ files: [file] })) {
        await navigator.share({
          files: [file],
          title: filename,
        });
        return;
      }
    } catch (err) {
      if (err.name === 'AbortError') {
        // Utilizador apenas fechou o painel de partilha da Apple
        return;
      }
      console.warn('Web Share API não disponível para este tipo de ficheiro, a usar fallback de download:', err);
    }
  }

  // 2. Método padrão via elemento âncora <a> (Desktop Windows, Mac, Chrome, Edge, Firefox)
  try {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.style.display = 'none';
    a.href = url;
    a.download = filename;
    a.rel = 'noopener';
    document.body.appendChild(a);
    a.click();

    // No iOS, se a.click() for bloqueado pelo WebKit em certos formatos, abrir numa nova janela como salvaguarda
    if (isIOS) {
      setTimeout(() => {
        window.open(url, '_blank');
      }, 350);
    }

    setTimeout(() => {
      if (a.parentNode) a.parentNode.removeChild(a);
      URL.revokeObjectURL(url);
    }, 10000);
  } catch (err) {
    console.error('Erro no download via âncora:', err);
  }
}

function cleanFilename(str) {
  return (str || 'documento')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9_\-]/g, '_')
    .substring(0, 40);
}

/**
 * ==========================================================================
 * TEMAS VISUAIS
 * ==========================================================================
 */
function setupThemes() {
  applyTheme(ASCD.theme);

  document.querySelectorAll('.theme-opt-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const theme = btn.getAttribute('data-theme');
      if (theme) {
        applyTheme(theme);
        ASCD.theme = theme;
        localStorage.setItem('ascd_theme', theme);
      }
    });
  });
}

function applyTheme(theme) {
  document.documentElement.setAttribute('data-theme', theme);
  document.querySelectorAll('.theme-opt-btn').forEach(btn => {
    btn.classList.toggle('active', btn.getAttribute('data-theme') === theme);
  });
}

/**
 * ==========================================================================
 * UTILITÁRIOS E NOTIFICAÇÕES
 * ==========================================================================
 */
function showToast(msg) {
  let toast = document.getElementById('ascd-toast');
  if (!toast) {
    toast = document.createElement('div');
    toast.id = 'ascd-toast';
    document.body.appendChild(toast);
  }

  toast.textContent = msg;
  toast.className = 'show';
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => {
    toast.className = '';
  }, 2800);
}

function stripHtml(html) {
  const tmp = document.createElement('div');
  tmp.innerHTML = html;
  return tmp.textContent || tmp.innerText || '';
}

function escapeHtml(str) {
  if (!str) return '';
  return str.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function escapeForJs(str) {
  return str.replace(/'/g, "\\'").replace(/"/g, '&quot;');
}

function getTodayDateStr() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function formatDateShort(dateStr) {
  if (!dateStr) return '';
  if (dateStr.includes('/')) return dateStr;
  const parts = dateStr.split('-');
  if (parts.length === 3) {
    return `${parts[2]}/${parts[1]}/${parts[0]}`;
  }
  return dateStr;
}

function formatDateDisplay(dateStr) {
  if (!dateStr) return '';
  const parts = dateStr.split('-');
  if (parts.length !== 3) return dateStr;

  const d = new Date(parseInt(parts[0], 10), parseInt(parts[1], 10) - 1, parseInt(parts[2], 10));
  const weekDays = ['Domingo', 'Segunda-feira', 'Terça-feira', 'Quarta-feira', 'Quinta-feira', 'Sexta-feira', 'Sábado'];
  const monthNames = [
    'Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho',
    'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'
  ];

  return `${weekDays[d.getDay()]}, ${d.getDate()} de ${monthNames[d.getMonth()]} de ${d.getFullYear()}`;
}

/**
 * ==========================================================================
 * DEVOCIONAL DIÁRIO (OUR DAILY BREAD / PÃO DIÁRIO)
 * ==========================================================================
 */

function setupDevotional() {
  if (!ASCD.currentDevotionalDate) {
    ASCD.currentDevotionalDate = getTodayDateStr();
  }

  // 1. Navegação de Datas
  const btnPrev = document.getElementById('btn-devo-prev-day');
  const btnToday = document.getElementById('btn-devo-today');
  const btnNext = document.getElementById('btn-devo-next-day');
  const dateInput = document.getElementById('devo-date-input');

  if (btnPrev) {
    btnPrev.addEventListener('click', () => changeDevotionalDay(-1));
  }
  if (btnToday) {
    btnToday.addEventListener('click', () => {
      ASCD.currentDevotionalDate = getTodayDateStr();
      loadDevotionalForDate(ASCD.currentDevotionalDate);
      showToast('Exibindo o devocional de hoje.');
    });
  }
  if (btnNext) {
    btnNext.addEventListener('click', () => changeDevotionalDay(1));
  }
  if (dateInput) {
    dateInput.value = ASCD.currentDevotionalDate;
    dateInput.addEventListener('change', (e) => {
      if (e.target.value) {
        ASCD.currentDevotionalDate = e.target.value;
        loadDevotionalForDate(ASCD.currentDevotionalDate);
      }
    });
  }

  // 2. Controles de Tamanho de Fonte
  const btnDecFont = document.getElementById('btn-devo-font-decrease');
  const btnIncFont = document.getElementById('btn-devo-font-increase');
  if (btnDecFont) {
    btnDecFont.addEventListener('click', () => adjustDevotionalFontSize(-10));
  }
  if (btnIncFont) {
    btnIncFont.addEventListener('click', () => adjustDevotionalFontSize(10));
  }

  // 3. Ecrã Inteiro no Devocional (iPad)
  const btnFullscreen = document.getElementById('btn-devo-fullscreen');
  if (btnFullscreen) {
    btnFullscreen.addEventListener('click', toggleDevotionalFullscreen);
  }

  // 4. Áudio / Narração
  const btnAudioPlay = document.getElementById('btn-devo-audio-play');
  const btnAudioSpeed = document.getElementById('btn-devo-audio-speed');
  const btnAudioStop = document.getElementById('btn-devo-audio-stop');

  if (btnAudioPlay) {
    btnAudioPlay.addEventListener('click', () => {
      const devo = getCachedOrLocalDevotional(ASCD.currentDevotionalDate);
      if (devo) toggleDevotionalAudio(devo);
    });
  }
  if (btnAudioSpeed) {
    btnAudioSpeed.addEventListener('click', () => {
      const rates = [1.0, 1.25, 1.5];
      const curIdx = rates.indexOf(ASCD.devotionalAudioRate || 1.0);
      const nextIdx = (curIdx + 1) % rates.length;
      ASCD.devotionalAudioRate = rates[nextIdx];
      btnAudioSpeed.textContent = `${ASCD.devotionalAudioRate.toFixed(2).replace('.00', '.0')}x`;
      if (ASCD.devotionalAudioPlaying) {
        stopDevotionalAudio();
        const devo = getCachedOrLocalDevotional(ASCD.currentDevotionalDate);
        if (devo) toggleDevotionalAudio(devo);
      }
    });
  }
  if (btnAudioStop) {
    btnAudioStop.addEventListener('click', stopDevotionalAudio);
  }

  // 5. Abrir Leitura Bíblica Direta (no Leitor Bíblico da App)
  const openBibleHandler = (e) => {
    if (e) e.preventDefault();
    const devo = getCachedOrLocalDevotional(ASCD.currentDevotionalDate);
    if (devo && (devo.scripture || devo.bibleVerse)) {
      openDevotionalInBible(devo.scripture || devo.bibleVerse);
    }
  };

  const btnOpenBible = document.getElementById('btn-devo-open-bible');
  if (btnOpenBible) {
    btnOpenBible.addEventListener('click', openBibleHandler);
  }

  const passageEl = document.getElementById('devo-card-passage');
  if (passageEl) {
    passageEl.style.cursor = 'pointer';
    passageEl.title = 'Abrir este livro e capítulo no Leitor Bíblico';
    passageEl.addEventListener('click', openBibleHandler);
  }

  const verseRefEl = document.getElementById('devo-card-verse-ref');
  if (verseRefEl) {
    verseRefEl.style.cursor = 'pointer';
    verseRefEl.title = 'Ler este versículo no contexto bíblico';
    verseRefEl.addEventListener('click', openBibleHandler);
  }

  const planEl = document.getElementById('devo-card-plan');
  if (planEl) {
    planEl.style.cursor = 'pointer';
    planEl.title = 'Abrir leitura do plano anual no Leitor Bíblico';
    planEl.addEventListener('click', () => {
      const devo = getCachedOrLocalDevotional(ASCD.currentDevotionalDate);
      if (devo && devo.bibleInAYear) {
        const firstPassage = devo.bibleInAYear.split(';')[0].trim();
        openDevotionalInBible(firstPassage);
      }
    });
  }

  // 6. Ações Integradas
  const btnToJournal = document.getElementById('btn-devo-to-journal');
  if (btnToJournal) {
    btnToJournal.addEventListener('click', () => {
      const devo = getCachedOrLocalDevotional(ASCD.currentDevotionalDate);
      if (devo) writeDevotionalInJournal(devo);
    });
  }

  const btnToStudy = document.getElementById('btn-devo-to-study');
  if (btnToStudy) {
    btnToStudy.addEventListener('click', () => {
      const devo = getCachedOrLocalDevotional(ASCD.currentDevotionalDate);
      if (devo) createStudyFromDevotional(devo);
    });
  }

  const btnFav = document.getElementById('btn-devo-fav');
  if (btnFav) {
    btnFav.addEventListener('click', () => {
      toggleDevotionalFavorite(ASCD.currentDevotionalDate);
    });
  }

  const btnShare = document.getElementById('btn-devo-share');
  if (btnShare) {
    btnShare.addEventListener('click', () => {
      const devo = getCachedOrLocalDevotional(ASCD.currentDevotionalDate);
      if (devo) copyDevotionalText(devo);
    });
  }

  // 7. Abas da Gaveta Inferior (Recentes / Favoritos)
  const tabRecent = document.getElementById('tab-btn-devo-recent');
  const tabFavs = document.getElementById('tab-btn-devo-favs');
  if (tabRecent) {
    tabRecent.addEventListener('click', () => {
      ASCD.devotionalDrawerTab = 'recent';
      tabRecent.classList.add('active');
      if (tabFavs) tabFavs.classList.remove('active');
      renderDevotionalDrawer();
    });
  }
  if (tabFavs) {
    tabFavs.addEventListener('click', () => {
      ASCD.devotionalDrawerTab = 'favs';
      tabFavs.classList.add('active');
      if (tabRecent) tabRecent.classList.remove('active');
      renderDevotionalDrawer();
    });
  }

  // Aplicar tamanho de fonte salvo se houver
  if (ASCD.devotionalFontSize && ASCD.devotionalFontSize !== 100) {
    adjustDevotionalFontSize(0);
  }

  // Carregar inicial
  loadDevotionalForDate(ASCD.currentDevotionalDate);
}

function changeDevotionalDay(delta) {
  stopDevotionalAudio();
  const parts = ASCD.currentDevotionalDate.split('-').map(Number);
  const d = new Date(parts[0], parts[1] - 1, parts[2]);
  d.setDate(d.getDate() + delta);
  
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  ASCD.currentDevotionalDate = `${y}-${m}-${day}`;
  
  loadDevotionalForDate(ASCD.currentDevotionalDate);
}

function getCachedOrLocalDevotional(dateStr) {
  try {
    if (!ASCD.devotionalCache) {
      ASCD.devotionalCache = JSON.parse(localStorage.getItem('ascd_devotional_online_cache') || '{}') || {};
    }
  } catch (_) {
    ASCD.devotionalCache = {};
  }
  if (ASCD.devotionalCache[dateStr]) {
    return ASCD.devotionalCache[dateStr];
  }
  return typeof getDevotionalForDate === 'function' ? getDevotionalForDate(dateStr) : null;
}

function saveOnlineDevotionalToCache(dateStr, devo) {
  if (!dateStr || !devo) return;
  if (!ASCD.devotionalCache) ASCD.devotionalCache = {};
  ASCD.devotionalCache[dateStr] = devo;
  // Manter no maximo 90 dias em cache local para nao encher o localStorage
  const keys = Object.keys(ASCD.devotionalCache).sort();
  if (keys.length > 90) {
    keys.slice(0, keys.length - 90).forEach(k => delete ASCD.devotionalCache[k]);
  }
  try {
    localStorage.setItem('ascd_devotional_online_cache', JSON.stringify(ASCD.devotionalCache));
  } catch (_) {}
}

async function fetchLiveDevotionalForDate(dateStr, renderIfCurrent = true) {
  if (!navigator.onLine || !dateStr) return null;
  if (ASCD.devotionalCache && ASCD.devotionalCache[dateStr] && ASCD.devotionalCache[dateStr].source === 'online') {
    return ASCD.devotionalCache[dateStr];
  }
  try {
    const res = await fetch(`/api/devotional?date=${encodeURIComponent(dateStr)}`, {
      headers: { 'Accept': 'application/json' }
    });
    if (!res.ok) return null;
    const live = await res.json();
    if (!live || !live.title || !live.body) return null;
    live.date = typeof formatDevotionalDateDisplay === 'function' ? formatDevotionalDateDisplay(dateStr) : formatDateDisplay(dateStr);
    saveOnlineDevotionalToCache(dateStr, live);
    if (renderIfCurrent && ASCD.currentDevotionalDate === dateStr) {
      applyDevotionalToUI(dateStr, live);
    }
    return live;
  } catch (_) {
    return null;
  }
}

function loadDevotionalForDate(dateStr) {
  ASCD.currentDevotionalDate = dateStr;
  const devo = getCachedOrLocalDevotional(dateStr);
  if (devo) {
    applyDevotionalToUI(dateStr, devo);
  }

  // Se estiver online e este dia ainda nao veio da rede, busca automaticamente o Pao Diario oficial do dia
  if (navigator.onLine && (!devo || devo.source !== 'online')) {
    fetchLiveDevotionalForDate(dateStr, true);
  }
}

function applyDevotionalToUI(dateStr, devo) {
  if (!devo) return;

  // Atualizar input date
  const dateInput = document.getElementById('devo-date-input');
  if (dateInput && dateInput.value !== dateStr) {
    dateInput.value = dateStr;
  }

  // Preencher cabeçalhos do cartão
  const dateEl = document.getElementById('devo-card-date');
  if (dateEl) {
    dateEl.textContent = devo.date || (typeof formatDevotionalDateDisplay === 'function' ? formatDevotionalDateDisplay(dateStr) : formatDateDisplay(dateStr));
  }

  const authorEl = document.getElementById('devo-card-author');
  if (authorEl) {
    authorEl.textContent = devo.author ? `Por ${devo.author}` : 'Ministérios Pão Diário';
  }

  const titleEl = document.getElementById('devo-card-title');
  if (titleEl) {
    titleEl.textContent = devo.title || 'Devocional Diário';
  }

  const passageEl = document.getElementById('devo-card-passage');
  if (passageEl) {
    passageEl.textContent = devo.scripture || devo.bibleVerse || 'Salmos 23';
  }

  const planEl = document.getElementById('devo-card-plan');
  if (planEl) {
    planEl.textContent = devo.bibleInAYear || 'Leitura diária';
  }

  // Versículo em destaque
  const quoteEl = document.getElementById('devo-card-verse-quote');
  const refEl = document.getElementById('devo-card-verse-ref');
  if (quoteEl) {
    quoteEl.textContent = devo.keyVerseText || (devo.body ? extractFirstKeyQuote(devo.body) : 'Guarda o teu coração, porque dele procedem as fontes da vida.');
  }
  if (refEl) {
    refEl.textContent = `— ${devo.bibleVerse || devo.scripture || ''}`;
  }

  // Corpo da mensagem
  const bodyEl = document.getElementById('devo-card-body');
  if (bodyEl) {
    bodyEl.innerHTML = devo.body || '<p>Medite na palavra do Senhor neste dia.</p>';
  }

  // Para Meditar
  const reflectBox = document.getElementById('devo-reflect-box');
  const reflectEl = document.getElementById('devo-card-reflect');
  if (reflectEl) {
    if (devo.reflect && devo.reflect.trim()) {
      reflectEl.innerHTML = devo.reflect;
      if (reflectBox) reflectBox.style.display = 'block';
    } else {
      if (reflectBox) reflectBox.style.display = 'none';
    }
  }

  // Oração do Dia
  const prayerBox = document.getElementById('devo-prayer-box');
  const prayerEl = document.getElementById('devo-card-prayer');
  if (prayerEl) {
    if (devo.prayer && devo.prayer.trim()) {
      prayerEl.innerHTML = devo.prayer;
      if (prayerBox) prayerBox.style.display = 'block';
    } else {
      if (prayerBox) prayerBox.style.display = 'none';
    }
  }

  // Link Oficial
  const linkOfficial = document.getElementById('btn-devo-link-official');
  if (linkOfficial) {
    linkOfficial.href = devo.url || 'https://paodiario.org';
  }

  updateDevotionalFavButton();
  renderDevotionalDrawer();
}

function extractFirstKeyQuote(html) {
  const match = html.match(/“([^”]+)”/);
  if (match) return match[1];
  const pMatch = html.match(/<p>([\s\S]*?)<\/p>/);
  if (pMatch) {
    const text = pMatch[1].replace(/<[^>]+>/g, '');
    return text.length > 150 ? text.slice(0, 147) + '...' : text;
  }
  return 'Lâmpada para os meus pés é tua palavra e luz, para o meu caminho.';
}

function renderCurrentDevotional() {
  loadDevotionalForDate(ASCD.currentDevotionalDate || getTodayDateStr());
}

function adjustDevotionalFontSize(delta) {
  let cur = ASCD.devotionalFontSize || 100;
  if (delta !== 0) {
    cur = Math.min(Math.max(80, cur + delta), 150);
    ASCD.devotionalFontSize = cur;
    localStorage.setItem('ascd_devotional_font_size', cur);
  }

  const indicator = document.getElementById('devo-font-indicator');
  if (indicator) indicator.textContent = `${cur}%`;

  const bodyEl = document.getElementById('devo-card-body');
  if (bodyEl) {
    bodyEl.style.fontSize = `${(17 * cur) / 100}px`;
  }
}

function toggleDevotionalFullscreen() {
  const sec = document.getElementById('sec-devocional');
  const btn = document.getElementById('btn-devo-fullscreen');
  if (!sec) return;

  const isFullscreen = sec.classList.contains('devo-fullscreen-active');
  if (isFullscreen) {
    exitAllFullscreens();
    showToast('Modo normal restaurado.');
    return;
  }

  sec.classList.add('devo-fullscreen-active');
  document.body.classList.add('ascd-in-fullscreen');

  if (btn) {
    btn.classList.add('is-active');
    const enterIcon = btn.querySelector('.fs-icon-enter');
    const exitIcon = btn.querySelector('.fs-icon-exit');
    const label = btn.querySelector('.fs-label');
    if (enterIcon) enterIcon.style.display = 'none';
    if (exitIcon) exitIcon.style.display = 'inline-block';
    if (label) label.textContent = 'Sair do Ecrã Inteiro';
    btn.title = 'Sair do Ecrã Inteiro (Pressione ESC ou toque para sair)';
  }

  try {
    if (document.documentElement.requestFullscreen && !document.fullscreenElement) {
      document.documentElement.requestFullscreen().catch(() => {});
    } else if (document.documentElement.webkitRequestFullscreen && !document.webkitFullscreenElement) {
      document.documentElement.webkitRequestFullscreen().catch(() => {});
    }
  } catch (err) {}

  showToast('⛶ Modo Foco em Ecrã Inteiro ativado. Pressione ESC ou clique em Sair para voltar.');
}

function toggleDevotionalAudio(devotional) {
  if (!('speechSynthesis' in window)) {
    showToast('A síntese de voz em áudio não é suportada pelo seu navegador.');
    return;
  }

  if (ASCD.devotionalAudioPlaying) {
    window.speechSynthesis.pause();
    ASCD.devotionalAudioPlaying = false;
    updateDevotionalAudioUI(false, true);
    showToast('Áudio pausado.');
    return;
  }

  if (window.speechSynthesis.paused) {
    window.speechSynthesis.resume();
    ASCD.devotionalAudioPlaying = true;
    updateDevotionalAudioUI(true, false);
    showToast('Retomando leitura...');
    return;
  }

  // Iniciar nova leitura
  window.speechSynthesis.cancel();

  const title = devotional.title || '';
  const passage = devotional.scripture || devotional.bibleVerse || '';
  const verseText = devotional.keyVerseText || '';
  const bodyText = (devotional.body || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
  const reflectText = (devotional.reflect || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
  const prayerText = (devotional.prayer || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

  const fullTextToSpeak = `${title}. Leitura bíblica: ${passage}. ${verseText ? 'Versículo-chave: ' + verseText + '.' : ''} ${bodyText} ${reflectText ? 'Para meditar: ' + reflectText : ''} ${prayerText ? 'Oração: ' + prayerText : ''}`;

  const utterance = new SpeechSynthesisUtterance(fullTextToSpeak);
  utterance.lang = 'pt-PT';
  utterance.rate = ASCD.devotionalAudioRate || 1.0;

  const voices = window.speechSynthesis.getVoices();
  const ptVoice = voices.find(v => v.lang.startsWith('pt') || v.name.toLowerCase().includes('portuguese'));
  if (ptVoice) utterance.voice = ptVoice;

  utterance.onstart = () => {
    ASCD.devotionalAudioPlaying = true;
    updateDevotionalAudioUI(true, false);
  };
  utterance.onend = () => {
    ASCD.devotionalAudioPlaying = false;
    updateDevotionalAudioUI(false, false);
  };
  utterance.onerror = () => {
    ASCD.devotionalAudioPlaying = false;
    updateDevotionalAudioUI(false, false);
  };

  ASCD.devotionalSpeechUtterance = utterance;
  window.speechSynthesis.speak(utterance);
  showToast('A reproduzir narração em Português...');
}

function stopDevotionalAudio() {
  if ('speechSynthesis' in window) {
    window.speechSynthesis.cancel();
  }
  ASCD.devotionalAudioPlaying = false;
  updateDevotionalAudioUI(false, false);
}

function updateDevotionalAudioUI(isPlaying, isPaused) {
  const icon = document.getElementById('devo-play-icon');
  const statusEl = document.getElementById('devo-audio-status');
  const stopBtn = document.getElementById('btn-devo-audio-stop');

  if (icon) {
    icon.textContent = isPlaying ? '⏸' : '▶';
  }
  if (statusEl) {
    if (isPlaying) {
      statusEl.textContent = 'A reproduzir narração em Português...';
    } else if (isPaused) {
      statusEl.textContent = 'Narração em pausa (toque para retomar)';
    } else {
      statusEl.textContent = 'Ouvir Devocional em Áudio';
    }
  }
  if (stopBtn) {
    stopBtn.style.display = (isPlaying || isPaused) ? 'inline-flex' : 'none';
  }
}

const BIBLE_BOOK_ALIASES = {
  'salmo': 'sl',
  'salmos': 'sl',
  'psalms': 'sl',
  'proverbios': 'pv',
  'proverbio': 'pv',
  'cantico dos canticos': 'ct',
  'canticos': 'ct',
  'cantares': 'ct',
  'genesis': 'gn',
  'exodo': 'ex',
  'levitico': 'lv',
  'numeros': 'nm',
  'deuteronomio': 'dt',
  'josue': 'js',
  'juizes': 'jz',
  'rute': 'rt',
  '1 samuel': '1sm',
  '2 samuel': '2sm',
  '1 reis': '1rs',
  '2 reis': '2rs',
  '1 cronicas': '1cr',
  '2 cronicas': '2cr',
  'esdras': 'ed',
  'neemias': 'ne',
  'ester': 'et',
  'jo': 'job',
  'eclesiastes': 'ec',
  'isaias': 'is',
  'jeremias': 'jr',
  'lamentacoes': 'lm',
  'ezequiel': 'ez',
  'daniel': 'dn',
  'oseias': 'os',
  'joel': 'jl',
  'amos': 'am',
  'obadias': 'ob',
  'jonas': 'jn',
  'miqueias': 'mq',
  'naum': 'na',
  'habacuque': 'hc',
  'sofonias': 'sf',
  'ageu': 'ag',
  'zacarias': 'zc',
  'malaquias': 'ml',
  'mateus': 'mt',
  'marcos': 'mc',
  'lucas': 'lc',
  'joao': 'jo',
  'atos': 'at',
  'romanos': 'rm',
  '1 corintios': '1co',
  '2 corintios': '2co',
  'galatas': 'gl',
  'efesios': 'ef',
  'filipenses': 'fl',
  'colossenses': 'cl',
  '1 tessalonicenses': '1ts',
  '2 tessalonicenses': '2ts',
  '1 timoteo': '1tm',
  '2 timoteo': '2tm',
  'tito': 'tt',
  'filemom': 'fm',
  'hebreus': 'hb',
  'tiago': 'tg',
  '1 pedro': '1pe',
  '2 pedro': '2pe',
  '1 joao': '1jo',
  '2 joao': '2jo',
  '3 joao': '3jo',
  'judas': 'jd',
  'apocalipse': 'ap'
};

function normalizeBibleStr(s) {
  return (s || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
}

function parseBibleReference(refStr) {
  if (!refStr) return null;

  let clean = refStr.trim().replace(/^[(\[]+|[)\]]+$/g, '');
  // Capturar livro (com dígito inicial 1-3 se houver) seguido de capítulo e versículos opcionais
  const m = clean.match(/^((?:[1-3]\s+)?[a-zA-ZáàâãéèêíïóôõöúçñÁÀÂÃÉÈÊÍÏÓÔÕÖÚÇÑ\s]+?)\s+(\d+)(?:[:,\.]\s*(\d+)(?:[–\-](\d+))?)?/i);
  if (!m) return null;

  const rawBook = m[1].trim();
  const chapter = parseInt(m[2], 10);
  const startVerse = m[3] ? parseInt(m[3], 10) : 1;
  const endVerse = m[4] ? parseInt(m[4], 10) : startVerse;

  const norm = normalizeBibleStr(rawBook);

  // 1. Procurar em BIBLE_BOOK_ALIASES
  let bookId = BIBLE_BOOK_ALIASES[norm];

  // 2. Se não achou no alias, buscar na lista global BIBLE_BOOKS
  if (!bookId && typeof BIBLE_BOOKS !== 'undefined') {
    const found = BIBLE_BOOKS.find(b => {
      const bNorm = normalizeBibleStr(b.name);
      return bNorm === norm || bNorm.startsWith(norm) || norm.startsWith(bNorm);
    });
    if (found) bookId = found.id;
  }

  // 3. Fallback: procurar livro que contenha a palavra-chave
  if (!bookId && typeof BIBLE_BOOKS !== 'undefined') {
    const found = BIBLE_BOOKS.find(b => normalizeBibleStr(b.name).includes(norm) || norm.includes(normalizeBibleStr(b.name)));
    if (found) bookId = found.id;
  }

  const bookObj = (typeof BIBLE_BOOKS !== 'undefined') ? BIBLE_BOOKS.find(b => b.id === bookId) : null;

  return {
    bookId: bookId || null,
    bookName: bookObj ? bookObj.name : rawBook,
    chapter: chapter,
    startVerse: startVerse,
    endVerse: endVerse
  };
}

async function openDevotionalInBible(refStr) {
  if (!refStr) {
    showToast('Nenhuma passagem bíblica identificada.');
    showTab('biblia');
    return;
  }

  const parsed = parseBibleReference(refStr);
  if (!parsed || !parsed.bookId) {
    showToast(`Passagem "${refStr}" aberta no Leitor Bíblico.`);
    showTab('biblia');
    return;
  }

  // 1. Alternar para a aba do Leitor Bíblico
  showTab('biblia');

  // 2. Carregar o livro e capítulo da Bíblia
  await loadBibleChapter(parsed.bookId, parsed.chapter);

  // 3. Rolar a página suavemente até ao versículo inicial e aplicar destaque visual
  setTimeout(() => {
    const targetVerseRow = document.querySelector(`.verse-row[data-verse="${parsed.startVerse}"]`);
    if (targetVerseRow) {
      targetVerseRow.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }

    // Destacar o intervalo de versículos da passagem devocional
    for (let v = parsed.startVerse; v <= parsed.endVerse; v++) {
      const row = document.querySelector(`.verse-row[data-verse="${v}"]`);
      if (row) {
        row.classList.add('verse-devotional-highlight');
        setTimeout(() => row.classList.remove('verse-devotional-highlight'), 6000);
      }
    }
  }, 350);

  const verseRangeText = parsed.startVerse === parsed.endVerse 
    ? `versículo ${parsed.startVerse}` 
    : `versículos ${parsed.startVerse} a ${parsed.endVerse}`;
  showToast(`Bíblia aberta em ${parsed.bookName} ${parsed.chapter} (${verseRangeText})`);
}

function writeDevotionalInJournal(devotional) {
  if (!devotional) return;
  showTab('journal');
  selectJournalDate(devotional.dateIso || ASCD.currentDevotionalDate);

  const titleInput = document.getElementById('journal-title-input');
  const verseInput = document.getElementById('journal-verse-input');
  const contentEditor = document.getElementById('journal-content-editor');

  if (titleInput && (!titleInput.value || titleInput.value.startsWith('Diário de') || titleInput.value.startsWith('Devocional:'))) {
    titleInput.value = `Devocional: ${devotional.title}`;
  }
  if (verseInput && (!verseInput.value || verseInput.value.startsWith('Provérbios') || verseInput.value.startsWith('Salmo') || verseInput.value === '')) {
    verseInput.value = `${devotional.scripture || ''} — "${devotional.keyVerseText || devotional.bibleVerse || ''}"`;
  }
  if (contentEditor && (!contentEditor.innerHTML || contentEditor.innerHTML === '<p><br></p>' || contentEditor.innerHTML.trim() === '')) {
    contentEditor.innerHTML = `
      <p><strong>📖 Leitura Bíblica:</strong> ${devotional.scripture || ''}</p>
      <blockquote style="border-left:3px solid var(--accent-gold); padding-left:12px; margin:8px 0; color:var(--text-secondary); font-style:italic;">
        "${devotional.keyVerseText || devotional.bibleVerse || ''}"
      </blockquote>
      <p><strong>💡 Para Meditar:</strong> ${devotional.reflect ? devotional.reflect.replace(/<[^>]+>/g, '') : ''}</p>
      <p><strong>Minhas Reflexões & Aplicação Pessoal:</strong></p>
      <p></p>
    `;
  }
  saveCurrentJournalEntry(false);
  showToast('Devocional carregado no Diário! Pode começar a escrever.');
}

function createStudyFromDevotional(devotional) {
  if (!devotional) return;
  const newNote = {
    id: 'note_' + Date.now(),
    title: `Estudo: ${devotional.title}`,
    category: 'Estudo Bíblico',
    date: formatDateShort(getTodayDateStr()),
    tags: ['Devocional', 'Pão Diário', (devotional.scripture ? devotional.scripture.split(' ')[0] : 'Bíblia')],
    content: `
      <h2>${devotional.title}</h2>
      <p><strong>Passagem Bíblica:</strong> ${devotional.scripture || ''}</p>
      <blockquote style="border-left:3px solid var(--accent-gold); padding-left:12px; color:var(--text-secondary); font-style:italic;">
        "${devotional.keyVerseText || devotional.bibleVerse || ''}"
      </blockquote>
      <hr style="margin:16px 0; border:none; border-top:1px solid var(--border-subtle);">
      <h3>Reflexão & Mensagem:</h3>
      ${devotional.body || ''}
      <hr style="margin:16px 0; border:none; border-top:1px solid var(--border-subtle);">
      <h3>Anotações Pessoais & Aplicação Teológica:</h3>
      <p></p>
    `,
    updatedAt: new Date().toISOString()
  };
  ASCD.notes.unshift(newNote);
  saveNotes();
  showTab('notas');
  openNoteEditor(newNote.id);
  showToast('Estudo criado com sucesso no Caderno de Estudos!');
}

function toggleDevotionalFavorite(dateIso) {
  if (!ASCD.devotionalFavorites) ASCD.devotionalFavorites = [];
  const idx = ASCD.devotionalFavorites.indexOf(dateIso);
  if (idx !== -1) {
    ASCD.devotionalFavorites.splice(idx, 1);
    showToast('Devocional removido dos favoritos.');
  } else {
    ASCD.devotionalFavorites.push(dateIso);
    showToast('Devocional guardado nos seus favoritos! ⭐');
  }
  localStorage.setItem('ascd_devotional_favs', JSON.stringify(ASCD.devotionalFavorites));
  updateDevotionalFavButton();
  renderDevotionalDrawer();
}

function updateDevotionalFavButton() {
  const btnLabel = document.getElementById('devo-fav-btn-label');
  const favCount = document.getElementById('devo-fav-count');
  const isFav = (ASCD.devotionalFavorites || []).includes(ASCD.currentDevotionalDate);

  if (btnLabel) {
    btnLabel.textContent = isFav ? '⭐ Em Favoritos (Remover)' : '⭐ Guardar nos Favoritos';
  }
  if (favCount) {
    favCount.textContent = (ASCD.devotionalFavorites || []).length;
  }
}

function copyDevotionalText(devotional) {
  if (!devotional) return;
  const text = `🍞 Nosso Pão Diário — ${devotional.date || ''}\n` +
    `📖 ${devotional.title}\n\n` +
    `📜 Leitura Bíblica: ${devotional.scripture || ''}\n` +
    (devotional.keyVerseText ? `"${devotional.keyVerseText}"\n\n` : '\n') +
    (devotional.body ? devotional.body.replace(/<\/p>/gi, '\n\n').replace(/<[^>]+>/g, '').trim() : '') + '\n\n' +
    (devotional.reflect ? `💡 Para Meditar: ${devotional.reflect.replace(/<[^>]+>/g, '').trim()}\n\n` : '') +
    (devotional.prayer ? `🙏 Oração: ${devotional.prayer.replace(/<[^>]+>/g, '').trim()}\n\n` : '') +
    (devotional.bibleInAYear ? `🗓️ Plano Anual: ${devotional.bibleInAYear}\n\n` : '') +
    `ASCD • Bíblia & Notas`;

  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(text).then(() => {
      showToast('Devocional completo copiado para a área de transferência!');
    }).catch(() => {
      showToast('Texto preparado para cópia.');
    });
  } else {
    showToast('Área de transferência não disponível.');
  }
}

function renderDevotionalDrawer() {
  const container = document.getElementById('devo-drawer-items');
  if (!container) return;

  const mode = ASCD.devotionalDrawerTab || 'recent';
  let datesToRender = [];

  if (mode === 'favs') {
    datesToRender = [...(ASCD.devotionalFavorites || [])].reverse();
    if (datesToRender.length === 0) {
      container.innerHTML = `<div style="grid-column:1/-1; padding:16px; text-align:center; color:var(--text-muted); font-size:13px;">Nenhum devocional guardado nos favoritos ainda. Toque em "⭐ Guardar nos Favoritos" para salvar aqui.</div>`;
      return;
    }
  } else {
    const allDates = typeof getAvailableDevotionalDates === 'function' ? getAvailableDevotionalDates() : [];
    datesToRender = allDates.slice().reverse().slice(0, 12);
  }

  container.innerHTML = datesToRender.map(dateStr => {
    const devo = typeof getDevotionalForDate === 'function' ? getDevotionalForDate(dateStr) : null;
    const isCur = dateStr === ASCD.currentDevotionalDate;
    return `
      <div class="devo-drawer-card ${isCur ? 'active-devo' : ''}" onclick="selectDevotionalFromDrawer('${dateStr}')">
        <span class="devo-drawer-date">${formatDateShort(dateStr)}</span>
        <strong class="devo-drawer-title">${devo ? devo.title : 'Devocional'}</strong>
        <span class="devo-drawer-ref">📖 ${devo ? (devo.scripture || '') : ''}</span>
      </div>
    `;
  }).join('');
}

function selectDevotionalFromDrawer(dateStr) {
  loadDevotionalForDate(dateStr);
  const card = document.getElementById('devotional-main-card');
  if (card) {
    card.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
}

/**
 * ==========================================================================
 * ANEXOS DE IMAGENS E DOCUMENTOS (DIÁRIO & CADERNO DE ESTUDOS)
 * ==========================================================================
 */
function setupAttachmentsHandlers() {
  // 1. Anexos do Diário
  const btnJournalAttach = document.getElementById('btn-add-journal-attachment');
  const inputJournalAttach = document.getElementById('journal-attachment-input');
  if (btnJournalAttach && inputJournalAttach) {
    btnJournalAttach.addEventListener('click', () => inputJournalAttach.click());
    inputJournalAttach.addEventListener('change', async (e) => {
      const files = Array.from(e.target.files || []);
      e.target.value = '';
      if (!files.length) return;
      const added = await processAttachmentFiles(files);
      if (!added.length) return;

      const dateStr = ASCD.currentJournalDate;
      if (!ASCD.journalEntries[dateStr]) {
        ASCD.journalEntries[dateStr] = {
          date: dateStr,
          title: '',
          verse: document.getElementById('journal-verse-input')?.value.trim() || '',
          prayer: document.getElementById('journal-prayer-editor')?.innerHTML || '',
          tasks: [],
          attachments: [],
          content: '',
          updatedAt: new Date().toISOString()
        };
      }
      if (!Array.isArray(ASCD.journalEntries[dateStr].attachments)) {
        ASCD.journalEntries[dateStr].attachments = [];
      }
      ASCD.journalEntries[dateStr].attachments.push(...added);
      ASCD.journalEntries[dateStr].updatedAt = new Date().toISOString();
      renderJournalAttachments(ASCD.journalEntries[dateStr].attachments);
      saveJournalEntries();
      showToast(`📎 ${added.length} anexo(s) adicionado(s) ao Diário`);
    });
  }

  // 1b. Inserir Impressão Direta no Diário
  const btnJournalPrintout = document.getElementById('btn-printout-journal-attachment');
  const inputJournalPrintout = document.getElementById('journal-printout-input');
  if (btnJournalPrintout && inputJournalPrintout) {
    btnJournalPrintout.addEventListener('click', () => inputJournalPrintout.click());
    inputJournalPrintout.addEventListener('change', async (e) => {
      const files = Array.from(e.target.files || []);
      e.target.value = '';
      if (!files.length) return;
      const added = await processAttachmentFiles(files, { isPrintout: true });
      for (const att of added) {
        await insertAttachmentPrintoutIntoEditor(att, 'journal-prayer-editor');
      }
      if (added.length) {
        saveCurrentJournalEntry(false);
        showToast(`🖨️ Impressão de ${added.length} ficheiro(s) inserida na nota do Diário`);
      }
    });
  }

  // 2. Anexos do Caderno de Estudos (Modal de Nota — botão na toolbar e no rodapé)
  const btnNoteAttach = document.getElementById('btn-add-note-attachment');
  const btnToolbarNoteAttach = document.getElementById('btn-toolbar-note-attach');
  const inputNoteAttach = document.getElementById('note-attachment-input');
  if (inputNoteAttach) {
    if (btnNoteAttach) btnNoteAttach.addEventListener('click', () => inputNoteAttach.click());
    if (btnToolbarNoteAttach) btnToolbarNoteAttach.addEventListener('click', () => inputNoteAttach.click());
    inputNoteAttach.addEventListener('change', async (e) => {
      const files = Array.from(e.target.files || []);
      e.target.value = '';
      if (!files.length) return;
      const added = await processAttachmentFiles(files);
      if (!added.length) return;

      if (!Array.isArray(ASCD.activeNoteAttachments)) ASCD.activeNoteAttachments = [];
      ASCD.activeNoteAttachments.push(...added);
      renderNoteAttachments();
      showToast(`📎 ${added.length} anexo(s) adicionado(s) ao Estudo`);
    });
  }

  // 2b. Inserir Impressão Direta no Caderno de Estudos (toolbar e rodapé)
  const btnNotePrintout = document.getElementById('btn-printout-note-attachment');
  const btnToolbarNotePrintout = document.getElementById('btn-toolbar-note-printout');
  const inputNotePrintout = document.getElementById('note-printout-input');
  if (inputNotePrintout) {
    if (btnNotePrintout) btnNotePrintout.addEventListener('click', () => inputNotePrintout.click());
    if (btnToolbarNotePrintout) btnToolbarNotePrintout.addEventListener('click', () => inputNotePrintout.click());
    inputNotePrintout.addEventListener('change', async (e) => {
      const files = Array.from(e.target.files || []);
      e.target.value = '';
      if (!files.length) return;
      const added = await processAttachmentFiles(files, { isPrintout: true });
      for (const att of added) {
        await insertAttachmentPrintoutIntoEditor(att, 'edit-note-content');
      }
      if (added.length) {
        showToast(`🖨️ Impressão de ${added.length} ficheiro(s) inserida no Estudo`);
      }
    });
  }

  // 3. Anexos das Anotações de Sermões (toolbar e rodapé)
  const btnSermonAttach = document.getElementById('btn-add-sermon-attachment');
  const btnToolbarSermonAttach = document.getElementById('btn-toolbar-sermon-attach');
  const inputSermonAttach = document.getElementById('sermon-attachment-input');
  if (inputSermonAttach) {
    if (btnSermonAttach) btnSermonAttach.addEventListener('click', () => inputSermonAttach.click());
    if (btnToolbarSermonAttach) btnToolbarSermonAttach.addEventListener('click', () => inputSermonAttach.click());
    inputSermonAttach.addEventListener('change', async (e) => {
      const files = Array.from(e.target.files || []);
      e.target.value = '';
      if (!files.length) return;
      const added = await processAttachmentFiles(files);
      if (!added.length) return;

      if (!Array.isArray(ASCD.activeSermonAttachments)) ASCD.activeSermonAttachments = [];
      ASCD.activeSermonAttachments.push(...added);
      renderSermonAttachments();
      showToast(`📎 ${added.length} anexo(s) adicionado(s) ao Sermão`);
    });
  }

  // 3b. Inserir Impressão Direta nas Anotações de Sermões
  const btnSermonPrintout = document.getElementById('btn-printout-sermon-attachment');
  const btnToolbarSermonPrintout = document.getElementById('btn-toolbar-sermon-printout');
  const inputSermonPrintout = document.getElementById('sermon-printout-input');
  if (inputSermonPrintout) {
    if (btnSermonPrintout) btnSermonPrintout.addEventListener('click', () => inputSermonPrintout.click());
    if (btnToolbarSermonPrintout) btnToolbarSermonPrintout.addEventListener('click', () => inputSermonPrintout.click());
    inputSermonPrintout.addEventListener('change', async (e) => {
      const files = Array.from(e.target.files || []);
      e.target.value = '';
      if (!files.length) return;
      const added = await processAttachmentFiles(files, { isPrintout: true });
      for (const att of added) {
        await insertAttachmentPrintoutIntoEditor(att, 'edit-sermon-content');
      }
      if (added.length) {
        showToast(`🖨️ Impressão de ${added.length} ficheiro(s) inserida no Sermão`);
      }
    });
  }
}

function compressImageFileToDataUrl(file, maxDim = 1100, quality = 0.78) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Falha ao ler imagem'));
    reader.onload = (ev) => {
      const img = new Image();
      img.onerror = () => resolve(ev.target.result);
      img.onload = () => {
        let w = img.width;
        let h = img.height;
        if (w > maxDim || h > maxDim) {
          if (w > h) {
            h = Math.round((h * maxDim) / w);
            w = maxDim;
          } else {
            w = Math.round((w * maxDim) / h);
            h = maxDim;
          }
        }
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, w, h);
        try {
          resolve(canvas.toDataURL('image/jpeg', quality));
        } catch (_) {
          resolve(ev.target.result);
        }
      };
      img.src = ev.target.result;
    };
    reader.readAsDataURL(file);
  });
}

function readFileAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Falha ao ler ficheiro'));
    reader.onload = (ev) => resolve(ev.target.result);
    reader.readAsDataURL(file);
  });
}

async function processAttachmentFiles(files, options = {}) {
  const results = [];
  const isPrintout = Boolean(options && options.isPrintout);
  const MAX_DOC_BYTES = isPrintout ? (10 * 1024 * 1024) : (1536 * 1024); // 10 MB para impressão PDF/doc; 1.5 MB para anexo direto

  for (const file of files) {
    const isImage = (file.type && file.type.startsWith('image/')) || /\.(png|jpe?g|webp|gif|bmp)$/i.test(file.name);
    try {
      let dataUrl = '';
      if (isImage) {
        dataUrl = await compressImageFileToDataUrl(file);
      } else {
        if (file.size > MAX_DOC_BYTES) {
          const limitLabel = isPrintout ? '10 MB' : '1.5 MB';
          showToast(`⚠️ "${file.name}" excede ${limitLabel}.`);
          continue;
        }
        dataUrl = await readFileAsDataUrl(file);
      }

      results.push({
        id: 'att-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6),
        name: file.name || 'ficheiro',
        type: file.type || (isImage ? 'image/jpeg' : 'application/octet-stream'),
        isImage,
        size: Math.round((dataUrl.length * 3) / 4),
        dataUrl,
        addedAt: new Date().toISOString()
      });
    } catch (err) {
      console.warn('Erro ao processar anexo:', err);
      showToast(`⚠️ Não foi possível anexar "${file.name}".`);
    }
  }
  return results;
}

function formatAttachmentSize(bytes) {
  if (!bytes || bytes < 1024) return `${bytes || 0} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function getAttachmentDocIcon(name) {
  const lower = (name || '').toLowerCase();
  if (lower.endsWith('.pdf')) return '📄 PDF';
  if (lower.endsWith('.doc') || lower.endsWith('.docx')) return '📝 Word';
  if (lower.endsWith('.xls') || lower.endsWith('.xlsx') || lower.endsWith('.csv')) return '📊 Excel';
  if (lower.endsWith('.ppt') || lower.endsWith('.pptx')) return '📽️ Slides';
  return '📎 Documento';
}

function renderAttachmentsGrid(containerId, list, onRemove, onInsertPrintout = null) {
  const container = document.getElementById(containerId);
  if (!container) return;

  if (!Array.isArray(list) || list.length === 0) {
    container.innerHTML = `<div class="attachments-empty-msg">Nenhum anexo ainda. Use "+ Anexar Ficheiro" para deixar anexado ou "🖨️ Inserir Impressão na Nota" para colocar diretamente no texto.</div>`;
    return;
  }

  container.innerHTML = '';
  list.forEach((att) => {
    const card = document.createElement('div');
    card.className = 'attachment-card';

    const removeBtn = document.createElement('button');
    removeBtn.type = 'button';
    removeBtn.className = 'attachment-remove-btn';
    removeBtn.title = 'Remover anexo';
    removeBtn.textContent = '✕';
    removeBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      onRemove(att.id);
    });
    card.appendChild(removeBtn);

    if (att.isImage) {
      const img = document.createElement('img');
      img.className = 'attachment-thumb';
      img.src = att.dataUrl;
      img.alt = att.name;
      img.title = 'Clique para ampliar';
      img.addEventListener('click', () => openAttachmentLightbox(att));
      card.appendChild(img);
    } else {
      const docLink = document.createElement('a');
      docLink.className = 'attachment-doc-preview';
      docLink.href = att.dataUrl;
      docLink.download = att.name;
      docLink.title = 'Clique para abrir/descarregar';
      docLink.innerHTML = `<span style="font-size:20px;">${getAttachmentDocIcon(att.name).split(' ')[0]}</span><span>${getAttachmentDocIcon(att.name).split(' ')[1] || 'Ficheiro'}</span><span style="font-size:10px; opacity:0.7;">${formatAttachmentSize(att.size)}</span>`;
      card.appendChild(docLink);
    }

    const meta = document.createElement('div');
    meta.className = 'attachment-meta';
    const nameEl = document.createElement('span');
    nameEl.className = 'attachment-name';
    nameEl.textContent = att.name;
    nameEl.title = att.name;
    meta.appendChild(nameEl);
    card.appendChild(meta);

    if (typeof onInsertPrintout === 'function') {
      const insertBtn = document.createElement('button');
      insertBtn.type = 'button';
      insertBtn.className = 'attachment-insert-btn';
      insertBtn.textContent = '🖨️ Inserir na nota';
      insertBtn.title = 'Colocar impressão deste anexo diretamente no corpo da nota';
      insertBtn.addEventListener('click', async (e) => {
        e.stopPropagation();
        insertBtn.disabled = true;
        insertBtn.textContent = '⏳ A inserir...';
        try {
          await onInsertPrintout(att);
        } finally {
          insertBtn.disabled = false;
          insertBtn.textContent = '🖨️ Inserir na nota';
        }
      });
      card.appendChild(insertBtn);
    }

    container.appendChild(card);
  });
}

let pdfJsLoadPromise = null;
function loadPdfJsForPrintout() {
  if (window.pdfjsLib) return Promise.resolve(window.pdfjsLib);
  if (pdfJsLoadPromise) return pdfJsLoadPromise;
  pdfJsLoadPromise = new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js';
    s.onload = () => {
      if (window.pdfjsLib) {
        window.pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
        resolve(window.pdfjsLib);
      } else {
        reject(new Error('pdfjsLib unavailable'));
      }
    };
    s.onerror = () => reject(new Error('Failed to load pdf.js'));
    document.head.appendChild(s);
  });
  return pdfJsLoadPromise;
}

async function insertAttachmentPrintoutIntoEditor(att, editorId) {
  const editor = document.getElementById(editorId);
  if (!editor || !att) return;

  const lowerName = (att.name || '').toLowerCase();
  let html = '';

  if (att.isImage) {
    html = `<figure class="note-embedded-printout" contenteditable="false"><img src="${att.dataUrl}" alt="${escapeHtml(att.name)}"><figcaption>${escapeHtml(att.name)}</figcaption></figure><p><br></p>`;
  } else if (lowerName.endsWith('.txt') || lowerName.endsWith('.csv')) {
    try {
      const base64 = (att.dataUrl || '').split(',')[1] || '';
      const bytes = Uint8Array.from(atob(base64), c => c.charCodeAt(0));
      const text = new TextDecoder('utf-8').decode(bytes);
      html = `<div class="note-embedded-printout note-embedded-text"><div class="printout-label">📄 ${escapeHtml(att.name)}</div><pre>${escapeHtml(text)}</pre></div><p><br></p>`;
    } catch (_) {
      html = `<div class="note-embedded-printout" contenteditable="false"><a href="${att.dataUrl}" download="${escapeHtml(att.name)}" style="font-weight:700; color:var(--primary); text-decoration:none;">📄 ${escapeHtml(att.name)} (abrir/descarregar)</a></div><p><br></p>`;
    }
  } else if (lowerName.endsWith('.pdf')) {
    try {
      const pdfjsLib = await loadPdfJsForPrintout();
      const base64 = (att.dataUrl || '').split(',')[1] || '';
      const rawBytes = Uint8Array.from(atob(base64), c => c.charCodeAt(0));
      const pdf = await pdfjsLib.getDocument({ data: rawBytes }).promise;
      const maxPages = Math.min(pdf.numPages, 6);
      const parts = [];
      for (let p = 1; p <= maxPages; p++) {
        const page = await pdf.getPage(p);
        const viewport = page.getViewport({ scale: 1.25 });
        const canvas = document.createElement('canvas');
        canvas.width = viewport.width;
        canvas.height = viewport.height;
        await page.render({ canvasContext: canvas.getContext('2d'), viewport }).promise;
        const pageImg = canvas.toDataURL('image/jpeg', 0.75);
        parts.push(`<figure class="note-embedded-printout" contenteditable="false"><img src="${pageImg}" alt="${escapeHtml(att.name)} p.${p}"><figcaption>📄 ${escapeHtml(att.name)} — Página ${p} de ${pdf.numPages}</figcaption></figure>`);
      }
      html = parts.join('') + '<p><br></p>';
    } catch (err) {
      console.warn('PDF printout fallback:', err);
      html = `<div class="note-embedded-printout" contenteditable="false"><a href="${att.dataUrl}" download="${escapeHtml(att.name)}" style="font-weight:700; color:var(--primary); text-decoration:none;">📄 ${escapeHtml(att.name)} (clique para abrir/descarregar PDF)</a></div><p><br></p>`;
    }
  } else {
    html = `<div class="note-embedded-printout" contenteditable="false"><a href="${att.dataUrl}" download="${escapeHtml(att.name)}" style="font-weight:700; color:var(--primary); text-decoration:none;">${getAttachmentDocIcon(att.name)} — ${escapeHtml(att.name)} (${formatAttachmentSize(att.size)})</a></div><p><br></p>`;
  }

  editor.insertAdjacentHTML('beforeend', html);
}

function renderNoteAttachments() {
  renderAttachmentsGrid(
    'note-attachments-list',
    ASCD.activeNoteAttachments || [],
    (attId) => {
      ASCD.activeNoteAttachments = (ASCD.activeNoteAttachments || []).filter(a => a.id !== attId);
      renderNoteAttachments();
    },
    async (att) => {
      await insertAttachmentPrintoutIntoEditor(att, 'edit-note-content');
      showToast(`🖨️ "${att.name}" inserido na nota`);
    }
  );
}

function renderSermonAttachments() {
  renderAttachmentsGrid(
    'sermon-attachments-list',
    ASCD.activeSermonAttachments || [],
    (attId) => {
      ASCD.activeSermonAttachments = (ASCD.activeSermonAttachments || []).filter(a => a.id !== attId);
      renderSermonAttachments();
    },
    async (att) => {
      await insertAttachmentPrintoutIntoEditor(att, 'edit-sermon-content');
      showToast(`🖨️ "${att.name}" inserido no Sermão`);
    }
  );
}

function renderJournalAttachments(list = null) {
  const dateStr = ASCD.currentJournalDate;
  const atts = list || (ASCD.journalEntries[dateStr] && ASCD.journalEntries[dateStr].attachments) || [];
  renderAttachmentsGrid(
    'journal-attachments-list',
    atts,
    (attId) => {
      if (!ASCD.journalEntries[dateStr]) return;
      ASCD.journalEntries[dateStr].attachments = (ASCD.journalEntries[dateStr].attachments || []).filter(a => a.id !== attId);
      ASCD.journalEntries[dateStr].updatedAt = new Date().toISOString();
      renderJournalAttachments(ASCD.journalEntries[dateStr].attachments);
      saveJournalEntries();
      showToast('Anexo removido');
    },
    async (att) => {
      await insertAttachmentPrintoutIntoEditor(att, 'journal-prayer-editor');
      saveCurrentJournalEntry(false);
      showToast(`🖨️ "${att.name}" inserido no Diário`);
    }
  );
}

function openAttachmentLightbox(att) {
  const overlay = document.createElement('div');
  overlay.className = 'attachment-lightbox';
  overlay.innerHTML = `
    <img src="${att.dataUrl}" alt="${escapeHtml(att.name)}">
    <div style="display:flex; gap:10px; align-items:center;">
      <a href="${att.dataUrl}" download="${escapeHtml(att.name)}" class="btn btn-primary btn-sm" style="text-decoration:none;">⬇️ Descarregar</a>
      <button type="button" class="btn btn-secondary btn-sm" id="btn-close-att-lightbox">✕ Fechar</button>
    </div>
  `;
  overlay.addEventListener('click', (e) => {
    if (e.target === overlay || e.target.id === 'btn-close-att-lightbox') {
      overlay.remove();
    }
  });
  document.body.appendChild(overlay);
}

