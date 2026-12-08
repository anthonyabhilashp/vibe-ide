const ROLES = ['design', 'dev', 'review', 'test'];
const ROLE_LABELS = { design: 'Design', dev: 'Build', review: 'Review', test: 'Test' };
const terms = new Map();

let state = { slots: [], projects: {} };
let activeSlot = null;

const gridEl = document.getElementById('grid');
const addBtn = document.getElementById('add-btn');
const topbarEl = document.getElementById('topbar');

let resizeDebounceTimer;
const paneObserver = new ResizeObserver(() => {
  clearTimeout(resizeDebounceTimer);
  resizeDebounceTimer = setTimeout(() => {
    for (const [key, val] of terms) {
      if (val.pane && val.pane.offsetParent) {
        try {
          const buf = val.term.buffer && val.term.buffer.active;
          const wasAtBottom = !buf || buf.viewportY >= buf.baseY - 2;
          val.fit.fit();
          window.api.resize(key, val.term.cols, val.term.rows);
          if (wasAtBottom || val.pendingScrollBottom) {
            val.pendingScrollBottom = false;
            val.term.scrollToBottom();
            requestAnimationFrame(() => { try { val.term.scrollToBottom(); } catch (_) {} });
          }
        } catch (_) {}
      }
    }
  }, 60);
});

topbarEl.addEventListener('mouseenter', () => {
  gridEl.style.gridTemplateColumns = '';
  gridEl.style.gridTemplateRows = '';
});

const promptsModal = document.getElementById('prompts-modal');
const reviewArea = document.getElementById('prompts-review');
const buildArea = document.getElementById('prompts-build');
const testArea = document.getElementById('prompts-test');
const syncArea = document.getElementById('prompts-sync');
const mrDescArea = document.getElementById('prompts-mrdesc');
const shipArea = document.getElementById('prompts-ship');
const deployArea = document.getElementById('prompts-deploy');
const superReviewArea = document.getElementById('prompts-superreview');
const designPromptArea = document.getElementById('prompts-design');
const designReviewPromptArea = document.getElementById('prompts-designreview');
const ticketPromptArea = document.getElementById('prompts-ticket');

function showModalTab(name) {
  promptsModal.querySelectorAll('.modal-tab').forEach((b) => b.classList.toggle('active', b.dataset.tab === name));
  promptsModal.querySelectorAll('.modal-area').forEach((a) => a.classList.toggle('active', a.id === `prompts-${name}`));
  document.getElementById(`prompts-${name}`).focus();
}
document.querySelectorAll('.modal-tab').forEach((btn) => {
  btn.addEventListener('click', () => showModalTab(btn.dataset.tab));
});

document.getElementById('prompts-btn').addEventListener('click', async () => {
  const p = await window.api.getPrompts();
  buildArea.value = p.buildPrompt || '';
  reviewArea.value = p.reviewPrompt || '';
  testArea.value = p.testPrompt || '';
  syncArea.value = p.syncPrompt || '';
  mrDescArea.value = p.mrDescPrompt || '';
  shipArea.value = p.shipPrompt || '';
  deployArea.value = p.deployPrompt || '';
  superReviewArea.value = p.superReviewPrompt || '';
  designPromptArea.value = p.designPrompt || '';
  designReviewPromptArea.value = p.designReviewPrompt || '';
  ticketPromptArea.value = p.ticketPrompt || '';
  promptsModal.classList.remove('hidden');
  showModalTab('design');
});
document.getElementById('prompts-cancel').addEventListener('click', () => {
  promptsModal.classList.add('hidden');
});
document.getElementById('prompts-save').addEventListener('click', async () => {
  await window.api.savePrompts({
    buildPrompt: buildArea.value,
    reviewPrompt: reviewArea.value,
    testPrompt: testArea.value,
    syncPrompt: syncArea.value,
    mrDescPrompt: mrDescArea.value,
    shipPrompt: shipArea.value,
    deployPrompt: deployArea.value,
    superReviewPrompt: superReviewArea.value,
    designPrompt: designPromptArea.value,
    designReviewPrompt: designReviewPromptArea.value,
    ticketPrompt: ticketPromptArea.value,
  });
  promptsModal.classList.add('hidden');
});
document.getElementById('prompts-reset').addEventListener('click', async () => {
  const updated = await window.api.resetPrompts();
  buildArea.value = updated.buildPrompt || '';
  reviewArea.value = updated.reviewPrompt || '';
  testArea.value = updated.testPrompt || '';
  syncArea.value = updated.syncPrompt || '';
  mrDescArea.value = updated.mrDescPrompt || '';
  shipArea.value = updated.shipPrompt || '';
  deployArea.value = updated.deployPrompt || '';
  superReviewArea.value = updated.superReviewPrompt || '';
  designPromptArea.value = updated.designPrompt || '';
  designReviewPromptArea.value = updated.designReviewPrompt || '';
  ticketPromptArea.value = updated.ticketPrompt || '';
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !promptsModal.classList.contains('hidden')) {
    promptsModal.classList.add('hidden');
  }
});
promptsModal.addEventListener('click', (e) => {
  if (e.target === promptsModal) promptsModal.classList.add('hidden');
});

const envModal = document.getElementById('env-modal');
const envArea = document.getElementById('env-area');
const envStatus = document.getElementById('env-status');
function envObjToText(obj) {
  if (!obj || typeof obj !== 'object') return '';
  return Object.keys(obj).map((k) => `${k}=${obj[k]}`).join('\n');
}
document.getElementById('env-btn').addEventListener('click', async () => {
  const vars = await window.api.getEnv();
  envArea.value = envObjToText(vars);
  envStatus.textContent = '';
  envModal.classList.remove('hidden');
  envArea.focus();
});
document.getElementById('env-cancel').addEventListener('click', () => {
  envModal.classList.add('hidden');
});
document.getElementById('env-save').addEventListener('click', async () => {
  const res = await window.api.saveEnv(envArea.value);
  const vars = (res && res.vars) || {};
  const skipped = (res && res.skipped) || [];
  const count = Object.keys(vars).length;
  if (skipped.length) {
    envStatus.style.color = '#f0a020';
    envStatus.textContent = `Saved ${count} var(s). Skipped ${skipped.length} line(s): ` +
      skipped.map((s) => `line ${s.line} — ${s.reason}`).join('; ');
    envArea.focus();
  } else {
    envStatus.style.color = '#6cd06c';
    envStatus.textContent = `Saved ${count} var(s).`;
    envModal.classList.add('hidden');
  }
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !envModal.classList.contains('hidden')) {
    envModal.classList.add('hidden');
  }
});
envModal.addEventListener('click', (e) => {
  if (e.target === envModal) envModal.classList.add('hidden');
});

const discussModal = document.getElementById('discuss-modal');
const discussTabsEl = document.getElementById('discuss-tabs');
const discussModeEl = document.getElementById('discuss-mode');
const discussTopicEl = document.getElementById('discuss-topic');
const discussErrorEl = document.getElementById('discuss-error');
const discussStartBtn = document.getElementById('discuss-start');
let discussTargetSlot = null;

function updateDiscussStartState() {
  const count = discussTabsEl.querySelectorAll('input:checked').length;
  discussStartBtn.disabled = count < 2;
  discussStartBtn.textContent = count >= 2 ? `Start (${count} tabs)` : 'Start';
}

function openDiscussModal(slotId) {
  const project = state.projects[slotId];
  if (!project) return;
  if (activeLoops.has(slotId)) {
    return flashMessage(slotId, 'A loop is already running in this cell');
  }
  discussTargetSlot = slotId;
  discussErrorEl.textContent = '';
  discussTopicEl.value = '';

  const openRoles = ROLES.filter((r) => terms.has(ptyKey(slotId, r)));
  discussTabsEl.querySelectorAll('.discuss-pill').forEach((pill) => {
    const r = pill.dataset.role;
    const cb = pill.querySelector('input');
    const isOpen = openRoles.includes(r);
    pill.classList.toggle('disabled', !isOpen);
    cb.disabled = !isOpen;
    cb.checked = false;
    pill.classList.remove('selected');
  });

  const defaultMode = project.activeTab === 'design' ? 'design' : 'review';
  discussModeEl.querySelectorAll('.discuss-pill').forEach((pill) => {
    const rb = pill.querySelector('input');
    const isSel = pill.dataset.mode === defaultMode;
    rb.checked = isSel;
    pill.classList.toggle('selected', isSel);
  });

  if (openRoles.length < 2) {
    discussErrorEl.textContent = 'Open at least 2 tabs in this cell first.';
  }
  updateDiscussStartState();
  discussModal.classList.remove('hidden');
}

discussTabsEl.addEventListener('change', (e) => {
  const pill = e.target.closest('.discuss-pill');
  if (pill) pill.classList.toggle('selected', e.target.checked);
  discussErrorEl.textContent = '';
  updateDiscussStartState();
});
discussModeEl.addEventListener('change', (e) => {
  discussModeEl.querySelectorAll('.discuss-pill').forEach((pill) => {
    pill.classList.toggle('selected', pill.querySelector('input').checked);
  });
});
document.getElementById('discuss-cancel').addEventListener('click', () => {
  discussModal.classList.add('hidden');
  discussTargetSlot = null;
});
document.getElementById('discuss-start').addEventListener('click', () => {
  if (!discussTargetSlot) return;
  const participants = Array.from(discussTabsEl.querySelectorAll('input:checked')).map((i) => i.value);
  if (participants.length < 2) {
    discussErrorEl.textContent = 'Select at least 2 open tabs.';
    return;
  }
  const modeInput = discussModeEl.querySelector('input:checked');
  const mode = (modeInput && modeInput.value) || 'review';
  const topic = discussTopicEl.value.trim();
  const slotId = discussTargetSlot;
  discussModal.classList.add('hidden');
  discussTargetSlot = null;
  startDiscussLoop(slotId, participants, mode, topic);
});
discussTopicEl.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') {
    e.preventDefault();
    document.getElementById('discuss-start').click();
  }
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !discussModal.classList.contains('hidden')) {
    discussModal.classList.add('hidden');
    discussTargetSlot = null;
  }
});
discussModal.addEventListener('click', (e) => {
  if (e.target === discussModal) {
    discussModal.classList.add('hidden');
    discussTargetSlot = null;
  }
});

function ptyKey(slotId, role) { return `${slotId}-${role}`; }

function shortPath(folder) {
  const home = '/Users/' + (folder.split('/Users/')[1] || '').split('/')[0];
  if (folder.startsWith(home)) return '~' + folder.slice(home.length);
  return folder;
}

const ICONS = {
  zap: '<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/></svg>',
  chevronDown: '<svg class="ic" style="width:11px;height:11px;opacity:.75" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 12 15 18 9"/></svg>',
  chevronRight: '<svg class="ic" style="width:11px;height:11px;opacity:.6" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 18 15 12 9 6"/></svg>',
  send: '<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 14 4 9 9 4"/><path d="M20 20v-7a4 4 0 0 0-4-4H4"/></svg>',
  refresh: '<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12a9 9 0 0 0-9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/><path d="M3 12a9 9 0 0 0 9 9 9.75 9.75 0 0 0 6.74-2.74L21 16"/><path d="M16 16h5v5"/></svg>',
  fileText: '<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/></svg>',
  shield: '<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><path d="m9 12 2 2 4-4"/></svg>',
  rocket: '<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M4.5 16.5c-1.5 1.26-2 5-2 5s3.74-.5 5-2c.71-.84.7-2.13-.09-2.91a2.18 2.18 0 0 0-2.91-.09z"/><path d="m12 15-3-3a22 22 0 0 1 2-3.95A12.88 12.88 0 0 1 22 2c0 2.72-.78 7.5-6 11a22.35 22.35 0 0 1-4 2z"/></svg>',
  download: '<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>',
  trash: '<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>',
  folder: '<svg class="ic" style="width:15px;height:15px" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/></svg>',
  bellOn: '<svg class="ic icon-bell-on" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/></svg>',
  bellOff: '<svg class="ic icon-bell-off" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M13.73 21a2 2 0 0 1-3.46 0"/><path d="M18.63 13A17.89 17.89 0 0 1 18 8"/><path d="M6.26 6.26A5.86 5.86 0 0 0 6 8c0 7-3 9-3 9h14"/><path d="M18 8a6 6 0 0 0-9.33-5"/><line x1="1" y1="1" x2="23" y2="23"/></svg>',
  x: '<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>',
  mic: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/><line x1="12" y1="19" x2="12" y2="22"/></svg>',
};

function buildEmptyCell(id) {
  const cell = document.createElement('div');
  cell.className = 'cell empty';
  cell.dataset.id = id;
  cell.innerHTML = `
    <div class="empty-header">
      <button class="close-btn" title="Close this slot">${ICONS.x}</button>
    </div>
    <div class="empty-content">
      <button class="big-btn btn-load">${ICONS.folder} Load Existing Folder</button>
      <div class="divider">— or —</div>
      <input class="new-input" type="text" spellcheck="false" autocomplete="off"
             placeholder="New project name, press Enter">
      <div class="hint">creates folder in ~/workspace/</div>
    </div>
  `;

  cell.querySelector('.close-btn').addEventListener('click', (e) => {
    e.stopPropagation();
    removeSlot(id);
  });
  cell.querySelector('.btn-load').addEventListener('click', async () => {
    const folder = await window.api.pickFolder();
    if (!folder) return;
    const p = await window.api.loadProject(id, folder);
    if (p) {
      state.projects[id] = p;
      render();
    }
  });
  const input = cell.querySelector('.new-input');
  input.addEventListener('keydown', async (e) => {
    if (e.key === 'Enter') {
      const value = input.value.trim();
      if (!value) return;
      e.preventDefault();
      const p = await window.api.createProject(id, value);
      if (p) {
        state.projects[id] = p;
        render();
      }
    }
  });
  return cell;
}

function buildFilledCell(id, project) {
  const cell = document.createElement('div');
  cell.className = 'cell filled';
  cell.dataset.id = id;
  cell.dataset.role = project.activeTab || 'design';

  const tabsHtml = ROLES.map((role) => {
    const active = project.activeTab === role;
    const label = ROLE_LABELS[role] || role;
    return `
      <div class="tab role-${role} exists ${active ? 'active' : ''}" data-role="${role}" title="${label}">
        <span class="tab-label">${label}</span>
      </div>`;
  }).join('');

  cell.innerHTML = `
    <div class="cell-header">
      <div class="tab-bar">${tabsHtml}</div>
      <span class="cell-name"></span>
      <div class="cell-actions"></div>
      <button class="auto-approve-btn" title="Auto-approve safe permission prompts in this cell (resets to OFF on restart; destructive commands still ask you)">${ICONS.shield}<span>Auto Approve</span></button>
      <button class="notify-btn" title="Notify with a chime when this cell goes idle">${ICONS.bellOn}${ICONS.bellOff}</button>
      <button class="close-btn" title="Close project (kills all its tabs)">${ICONS.x}</button>
    </div>
    <div class="cell-body"></div>
    <button class="voice-btn" title="Click to talk (auto-stops after 2s silence; click again to stop, Esc to cancel)">${ICONS.mic}</button>
  `;
  cell.querySelector('.cell-name').textContent = project.name;
  renderActions(cell, project);
  cell.querySelector('.close-btn').addEventListener('click', (e) => {
    e.stopPropagation();
    removeSlot(id);
  });
  const voiceBtn = cell.querySelector('.voice-btn');
  voiceBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    e.preventDefault();
    toggleVoice(id, voiceBtn);
  });

  const autoApproveBtn = cell.querySelector('.auto-approve-btn');
  autoApproveBtn.classList.toggle('on', autoApproveEnabled.has(id));
  autoApproveBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    toggleAutoApprove(id, autoApproveBtn);
  });

  const notifyBtn = cell.querySelector('.notify-btn');
  if (!notifyMuted.has(id)) notifyEnabled.add(id);
  notifyBtn.classList.toggle('on', notifyEnabled.has(id));
  notifyBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    toggleNotify(id, notifyBtn);
  });
  cell.addEventListener('mouseenter', () => setActiveSlot(id));
  cell.addEventListener('mousedown', (e) => {
    if (e.target.closest('button')) return;
    const isViewport = !!(e.target.classList && e.target.classList.contains('xterm-viewport'));
    setActiveSlot(id, { focus: !isViewport });
  });

  cell.querySelectorAll('.tab').forEach((tabEl) => {
    const role = tabEl.dataset.role;
    tabEl.addEventListener('click', async () => {
      const p = await window.api.setActiveTab(id, role);
      if (p) {
        state.projects[id] = p;
        if (!terms.has(ptyKey(id, role))) await mountTab(cell, id, p, role);
        showActiveTab(cell, p);
      }
    });
  });

  return cell;
}

async function mountTab(cell, slotId, project, role) {
  const key = ptyKey(slotId, role);
  if (terms.has(key)) return;

  const body = cell.querySelector('.cell-body');
  const pane = document.createElement('div');
  pane.className = 'tab-pane';
  pane.dataset.role = role;
  body.appendChild(pane);

  const term = new Terminal({
    fontFamily: '"SF Mono", Menlo, Monaco, "Courier New", monospace',
    fontSize: 13,
    lineHeight: 1.22,
    cursorBlink: true,
    theme: {
      background: '#0a0c10',
      foreground: '#f3ece4',
      cursor: '#fb923c',
      cursorAccent: '#0a0c10',
      selectionBackground: 'rgba(251, 146, 60, 0.28)',
      black: '#1f2430',
      red: '#f87171',
      green: '#84cc16',
      yellow: '#fbbf24',
      blue: '#fb923c',
      magenta: '#fb7185',
      cyan: '#f59e0b',
      white: '#f3ece4',
      brightBlack: '#78716c',
      brightRed: '#fca5a5',
      brightGreen: '#a3e635',
      brightYellow: '#fde047',
      brightBlue: '#fdba74',
      brightMagenta: '#fda4af',
      brightCyan: '#fcd34d',
      brightWhite: '#faf5f0',
    },
    scrollback: 10000,
    allowProposedApi: true,
    macOptionIsMeta: true,
    linkHandler: {
      activate: (_event, text) => {
        if (text) openUrlOnce(text);
      },
    },
  });
  const fit = new FitAddon.FitAddon();
  term.loadAddon(fit);
  term.open(pane);
  registerUrlLinkProvider(term, pane);

  await new Promise((r) => requestAnimationFrame(r));
  try { fit.fit(); } catch (_) {}

  term.attachCustomKeyEventHandler((event) => {
    if (event.type !== 'keydown') return true;
    if (event.metaKey && (event.key === 'k' || event.key === 'K')) {
      term.clear();
      try { term.write('\x1b[2J\x1b[H'); } catch (_) {}
      return false;
    }
    return true;
  });

  term.onData((data) => {
    window.api.write(key, data);
    clearPermAlert(slotId, role);
    if (data.indexOf('\r') !== -1) {
      ensureAudioCtx();
      autoEnableNotify(slotId);
    }
  });

  pane.addEventListener('mousedown', (e) => {
    const isViewport = !!(e.target.classList && e.target.classList.contains('xterm-viewport'));
    setActiveSlot(slotId, { focus: !isViewport });
    if (!isViewport) {
      term.focus();
    }
  });

  terms.set(key, { term, fit, pane, slotId, role });
  paneObserver.observe(pane);

  const res = await window.api.spawn(key, term.cols, term.rows, project.folder);
  if (res) {
    const meta = cell.querySelector('.meta');
    if (project.activeTab === role && meta) {
      meta.textContent = `${shortPath(res.cwd)} · pid ${res.pid}`;
    }
  }
  window.api.resize(key, term.cols, term.rows);

  if (project.activeTab === role) {
    if (!activeSlot) setActiveSlot(slotId);
    term.focus();
  }
}

let lastOpenedUrlAt = 0;
let lastOpenedUrl = '';
function openUrlOnce(url) {
  if (!url) return;
  const now = Date.now();
  if (url === lastOpenedUrl && now - lastOpenedUrlAt < 500) return;
  lastOpenedUrl = url;
  lastOpenedUrlAt = now;
  window.api.openExternal(url);
}

function trimUrlTrailing(url) {
  let u = url;
  while (u.length > 0 && /[.,:;!?'"\]}>]/.test(u[u.length - 1])) u = u.slice(0, -1);
  while (u.endsWith(')') && (u.split('(').length < u.split(')').length)) u = u.slice(0, -1);
  return u;
}

function extractUrlsForLine(buf, lineIdx) {
  if (lineIdx < 0 || lineIdx >= buf.length) return [];

  // Walk up across soft-wrapped rows or a hard-wrapped row ending with a URL
  let startRow = lineIdx;
  while (startRow > 0) {
    const cur = buf.getLine(startRow);
    const prev = buf.getLine(startRow - 1);
    if (!cur || !prev) break;
    if (cur.isWrapped) { startRow--; continue; }
    const prevStr = prev.translateToString(true);
    const curStr = cur.translateToString(true).trimStart();
    if (/https?:\/\/[^\s<>"'`]+$/.test(prevStr) && /^[/?&#._\-A-Za-z0-9]/.test(curStr) && !/^[-*•]\s/.test(curStr)) {
      startRow--;
      continue;
    }
    break;
  }

  // Walk down across soft-wrapped rows or hard-wrapped URL continuations (max 4 rows)
  let endRow = startRow;
  while (endRow + 1 < buf.length && endRow - startRow < 4) {
    const next = buf.getLine(endRow + 1);
    const cur = buf.getLine(endRow);
    if (!next || !cur) break;
    if (next.isWrapped) { endRow++; continue; }
    const curStr = cur.translateToString(true);
    const nextStr = next.translateToString(true).trimStart();
    if (/https?:\/\/[^\s<>"'`]+$/.test(curStr) && /^[/?&#._\-A-Za-z0-9]/.test(nextStr) && !/^[-*•]\s/.test(nextStr)) {
      endRow++;
      continue;
    }
    break;
  }

  const segments = [];
  let fullText = '';
  for (let r = startRow; r <= endRow; r++) {
    const l = buf.getLine(r);
    if (!l) break;
    const isWrappedRow = r > startRow && l.isWrapped;
    const raw = l.translateToString(r === endRow || !buf.getLine(r + 1)?.isWrapped);
    const leadTrim = (r > startRow && !isWrappedRow) ? (raw.length - raw.trimStart().length) : 0;
    const text = leadTrim > 0 ? raw.slice(leadTrim) : raw;
    segments.push({ row: r + 1, colOffset: leadTrim, start: fullText.length, len: text.length });
    fullText += text;
  }

  const offsetToPos = (offset) => {
    for (let i = 0; i < segments.length; i++) {
      const seg = segments[i];
      if (offset < seg.start + seg.len || i === segments.length - 1) {
        return { x: seg.colOffset + (offset - seg.start) + 1, y: seg.row };
      }
    }
    return { x: 1, y: lineIdx + 1 };
  };

  const URL_RE = /https?:\/\/[^\s<>"'`]+/g;
  const results = [];
  let m;
  while ((m = URL_RE.exec(fullText)) !== null) {
    const url = trimUrlTrailing(m[0]);
    if (url.length <= 8) continue;
    const mStart = m.index;
    const mEnd = m.index + url.length - 1;
    const startPos = offsetToPos(mStart);
    const endPos = offsetToPos(mEnd);
    const spans = [];
    for (const seg of segments) {
      const s0 = Math.max(mStart, seg.start);
      const s1 = Math.min(mEnd, seg.start + seg.len - 1);
      if (s0 <= s1) {
        spans.push({
          row: seg.row,
          startCol: seg.colOffset + (s0 - seg.start) + 1,
          endCol: seg.colOffset + (s1 - seg.start) + 1,
        });
      }
    }
    results.push({ url, range: { start: startPos, end: endPos }, spans });
  }
  return results;
}

function registerUrlLinkProvider(term, pane) {
  if (typeof term.registerLinkProvider === 'function') {
    term.registerLinkProvider({
      provideLinks(bufferLineNumber, callback) {
        const found = extractUrlsForLine(term.buffer.active, bufferLineNumber - 1);
        if (!found.length) return callback(undefined);
        callback(found.map((f) => ({
          range: f.range,
          text: f.url,
          activate: (_e, text) => openUrlOnce(text),
        })));
      },
    });
  }

  if (!pane) return;
  let linkDown = null;
  pane.addEventListener('mousedown', (e) => {
    if (e.button !== 0) return;
    if (e.target.classList && e.target.classList.contains('xterm-viewport')) return;
    linkDown = { x: e.clientX, y: e.clientY };
  }, true);

  pane.addEventListener('mouseup', (e) => {
    if (!linkDown || e.button !== 0) { linkDown = null; return; }
    const dx = Math.abs(e.clientX - linkDown.x);
    const dy = Math.abs(e.clientY - linkDown.y);
    linkDown = null;
    if (dx > 3 || dy > 3) return;
    if (e.target.classList && e.target.classList.contains('xterm-viewport')) return;

    const screen = pane.querySelector('.xterm-screen');
    if (!screen || !term.cols || !term.rows) return;
    const rect = screen.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const relX = e.clientX - rect.left;
    const relY = e.clientY - rect.top;
    if (relX < 0 || relY < 0 || relX > rect.width || relY > rect.height) return;

    const col = Math.floor(relX / (rect.width / term.cols)) + 1;
    const buf = term.buffer.active;
    const rowIdx = buf.viewportY + Math.floor(relY / (rect.height / term.rows));
    const found = extractUrlsForLine(buf, rowIdx);
    for (const f of found) {
      for (const sp of f.spans) {
        if (sp.row === rowIdx + 1 && col >= sp.startCol && col <= sp.endCol) {
          openUrlOnce(f.url);
          return;
        }
      }
    }
  }, true);
}

function setActiveSlot(slotId, opts = {}) {
  const same = (activeSlot === slotId);
  activeSlot = slotId;
  document.querySelectorAll('.cell').forEach((c) => c.classList.remove('focused'));
  const cell = gridEl.querySelector(`.cell[data-id="${slotId}"]`);
  if (cell) cell.classList.add('focused');
  if (!same && opts.focus !== false) {
    const project = state.projects[slotId];
    if (project) {
      const key = ptyKey(slotId, project.activeTab);
      const t = terms.get(key);
      if (t) {
        t.pendingScrollBottom = true;
        try { t.term.focus(); } catch (_) {}
        try { t.term.scrollToBottom(); } catch (_) {}
        requestAnimationFrame(() => { try { t.term.scrollToBottom(); } catch (_) {} });
      }
    }
  }
  updateGridLayout();
}

function updateGridLayout() {
  const n = state.slots.length;
  if (n <= 1 || !activeSlot) {
    gridEl.style.gridTemplateColumns = '';
    gridEl.style.gridTemplateRows = '';
    return;
  }
  const activeIndex = state.slots.indexOf(activeSlot);
  if (activeIndex === -1) {
    gridEl.style.gridTemplateColumns = '';
    gridEl.style.gridTemplateRows = '';
    return;
  }
  if (n === 2) {
    gridEl.style.gridTemplateColumns = activeIndex === 0 ? '5fr 1fr' : '1fr 5fr';
    gridEl.style.gridTemplateRows = '1fr';
  } else {
    const col = activeIndex % 2;
    const row = Math.floor(activeIndex / 2);
    gridEl.style.gridTemplateColumns = col === 0 ? '4fr 1fr' : '1fr 4fr';
    gridEl.style.gridTemplateRows = row === 0 ? '4fr 1fr' : '1fr 4fr';
  }
}

function showActiveTab(cell, project) {
  cell.dataset.role = project.activeTab || 'design';
  const body = cell.querySelector('.cell-body');
  const meta = cell.querySelector('.meta');
  cell.querySelectorAll('.tab').forEach((t) => {
    t.classList.toggle('active', t.dataset.role === project.activeTab && t.classList.contains('exists'));
  });
  body.querySelectorAll('.tab-pane').forEach((p) => {
    const isActive = p.dataset.role === project.activeTab;
    p.style.display = isActive ? 'flex' : 'none';
  });
  renderActions(cell, project);
  const key = ptyKey(cell.dataset.id, project.activeTab);
  const t = terms.get(key);
  if (t) {
    t.pendingScrollBottom = true;
    try { t.fit.fit(); } catch (_) {}
    window.api.resize(key, t.term.cols, t.term.rows);
    t.term.focus();
    try { t.term.scrollToBottom(); } catch (_) {}
    requestAnimationFrame(() => { try { t.term.scrollToBottom(); } catch (_) {} });
    if (meta) meta.textContent = `${shortPath(project.folder)} · ${project.activeTab}`;
  }
}

function activeTabRole(slotId, fallback = 'dev') {
  const project = state.projects[slotId];
  return (project && project.activeTab) || fallback;
}

const ACTION_GROUPS = [
  {
    id: 'design',
    role: 'design',
    label: 'Design',
    items: [
      { id: 'init-design', icon: 'zap', label: 'Init Design', title: 'Send design prompt to current tab', fn: (slotId) => initDesign(slotId) },
      { id: 'review-design', icon: 'shield', label: 'Review Design', title: 'Architect-level review of a PDR / Confluence design doc (asks for link if not shared)', fn: (slotId) => reviewDesign(slotId) },
      { id: 'load-ticket', icon: 'fileText', label: 'Load Ticket / Spec', title: 'Fetch a Jira, Confluence, or Bugzilla link and map requirements against the repo', fn: (slotId) => loadTicket(slotId) },
      { id: 'ship-mr-design', icon: 'rocket', label: 'Ship to MR', title: 'Sync main, verify tests, commit, push, and create/update the GitLab MR', fn: (slotId) => shipToMr(slotId) },
    ],
  },
  {
    id: 'dev',
    role: 'dev',
    label: 'Build',
    items: [
      { id: 'init-build', icon: 'zap', label: 'Init Build', title: 'Send build prompt to current tab', fn: (slotId) => initBuild(slotId) },
      { id: 'ship-mr', icon: 'rocket', label: 'Ship to MR', title: 'Sync main, verify tests, commit, push, and create/update the GitLab MR', fn: (slotId) => shipToMr(slotId) },
      { id: 'sync-main', icon: 'refresh', label: 'Sync Main', title: 'Pull origin/main, merge, resolve conflicts, push', fn: (slotId) => syncMain(slotId) },
      { id: 'mr-desc', icon: 'fileText', label: 'MR Description', title: 'Generate a crisp MR description from current branch diff', fn: (slotId) => giveMrDescription(slotId) },
    ],
  },
  {
    id: 'review',
    role: 'review',
    label: 'Review',
    items: [
      { id: 'init-review', icon: 'zap', label: 'Init Review', title: 'Send review prompt to current tab', fn: (slotId) => reviewNow(slotId) },
      { id: 'super-review', icon: 'shield', label: 'Super Review', title: 'Run pre-merge gate on top of the standard review', fn: (slotId) => superReviewNow(slotId) },
    ],
  },
  {
    id: 'test',
    role: 'test',
    label: 'Test',
    items: [
      { id: 'init-test', icon: 'zap', label: 'Init Test', title: 'Anchor current tab with the build & deploy workflow', fn: (slotId) => initTest(slotId) },
      { id: 'deploy', icon: 'rocket', label: 'Deploy Changes', title: 'Build current changes and deploy to the VM', fn: (slotId) => deployChanges(slotId) },
      { id: 'pull-main', icon: 'download', label: 'Pull Main', title: 'Checkout main and pull the latest code', fn: (slotId) => pullMain(slotId) },
      { id: 'clear-branches', icon: 'trash', label: 'Clear Branches', title: 'Checkout main and delete all other local branches', fn: (slotId) => clearBranches(slotId) },
    ],
  },
  {
    id: 'loop',
    role: 'loop',
    label: 'Loop',
    dividerBefore: true,
    items: [
      { id: 'loop-discuss', section: 'Read-only (no edits)', icon: 'send', label: 'Compare & Agree…', title: 'Pick 2+ tabs to compare reviews or designs and agree on one result (no code edits)', fn: (slotId) => openDiscussModal(slotId) },
      { id: 'loop-design-build', section: 'Build & fix code', icon: 'refresh', label: 'Design → Build', title: 'Design guides & reviews, Build writes/fixes code and runs tests until converged', fn: (slotId) => startReviewLoop(slotId, 'dev', 'design') },
      { id: 'loop-design-review', icon: 'refresh', label: 'Design ↔ Review', title: 'Review critiques, Design fixes until converged (max 10 rounds)', fn: (slotId) => startReviewLoop(slotId, 'design', 'review') },
      { id: 'loop-build-review', icon: 'refresh', label: 'Build ↔ Review', title: 'Review critiques, Build fixes until converged (max 10 rounds)', fn: (slotId) => startReviewLoop(slotId, 'dev', 'review') },
    ],
  },
];

function renderActions(cell, project) {
  const actions = cell.querySelector('.cell-actions');
  if (!actions) return;
  const slotId = cell.dataset.id;
  const role = project.activeTab;

  let html = '';
  const loop = activeLoops.get(slotId);
  const loopActive = !!(loop && !loop.stopped);
  if (loopActive) {
    let pillText;
    let activeRoleLabel;
    if (loop.kind === 'discuss') {
      const curRole = loop.participants[loop.turnIdx];
      activeRoleLabel = ROLE_LABELS[curRole] || curRole;
      pillText = `Discuss ${loop.step}/${loop.maxSteps} · ${activeRoleLabel}`;
    } else {
      activeRoleLabel = loop.turn === 'review'
        ? (loop.reviewerLabel || 'Review')
        : (loop.workerLabel || ROLE_LABELS[loop.workerRole] || loop.workerRole);
      pillText = `Loop ${loop.round}/${loop.maxRounds} · ${activeRoleLabel}`;
    }
    html += `
      <div class="loop-pill" title="Session folder: ${escapeHtml(loop.dir)}">
        <span class="loop-dot"></span>
        <span>${pillText}</span>
        <button class="loop-nudge" title="Re-send current turn prompt to ${activeRoleLabel}">↻</button>
        <button class="loop-stop" title="Stop this cell's loop">Stop</button>
      </div>
    `;
  }

  const allItems = new Map();
  const groupsHtml = ACTION_GROUPS.map((g) => {
    const items = g.items.slice();
    if (g.id === 'loop' && loopActive) {
      items.push({
        id: 'loop-stop-menu',
        icon: 'x',
        label: 'Stop Loop',
        title: "Stop this cell's active loop",
        danger: true,
        fn: (sid) => stopReviewLoop(sid, 'Loop stopped'),
      });
    }
    items.forEach((it) => allItems.set(it.id, it));
    const isCurrent = g.role === role;
    return `
      ${g.dividerBefore ? '<div class="menu-divider"></div>' : ''}
      <div class="menu-group${isCurrent ? ' current-role' : ''}" data-group="${g.id}">
        <button class="menu-group-trigger" type="button">
          <span class="group-dot"></span>
          <span class="group-label">${g.label}</span>
          ${ICONS.chevronRight}
        </button>
        <div class="actions-submenu">
          ${items.map((a) => `${a.section ? `<div class="menu-section-label">${a.section}</div>` : ''}<button class="menu-item${a.danger ? ' danger' : ''}" data-action="${a.id}" title="${escapeHtml(a.title)}">${ICONS[a.icon] || ''}<span>${a.label}</span></button>`).join('')}
        </div>
      </div>
    `;
  }).join('');

  html += `
    <div class="actions-dropdown">
      <button class="action-btn act-toggle" title="Show actions">${ICONS.zap}<span>Actions</span>${ICONS.chevronDown}</button>
      <div class="actions-menu">${groupsHtml}</div>
    </div>
  `;
  actions.innerHTML = html;

  const toggle = actions.querySelector('.act-toggle');
  const menu = actions.querySelector('.actions-menu');
  if (toggle && menu) {
    toggle.addEventListener('click', (e) => {
      e.stopPropagation();
      document.querySelectorAll('.actions-menu.open').forEach((m) => { if (m !== menu) m.classList.remove('open'); });
      menu.querySelectorAll('.menu-group.open').forEach((g) => g.classList.remove('open'));
      menu.classList.toggle('open');
    });
    menu.querySelectorAll('.menu-group-trigger').forEach((trigger) => {
      trigger.addEventListener('click', (e) => {
        e.stopPropagation();
        const group = trigger.closest('.menu-group');
        const wasOpen = group.classList.contains('open');
        menu.querySelectorAll('.menu-group.open').forEach((g) => g.classList.remove('open'));
        if (!wasOpen) group.classList.add('open');
      });
    });
    menu.querySelectorAll('.menu-item').forEach((item) => {
      item.addEventListener('click', (e) => {
        e.stopPropagation();
        const id = item.dataset.action;
        menu.classList.remove('open');
        menu.querySelectorAll('.menu-group.open').forEach((g) => g.classList.remove('open'));
        const action = allItems.get(id);
        if (action) {
          ensureAudioCtx();
          action.fn(slotId);
        }
      });
    });
  }

  const nudgeBtn = actions.querySelector('.loop-nudge');
  if (nudgeBtn) {
    nudgeBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      nudgeReviewLoop(slotId);
    });
  }
  const stopBtn = actions.querySelector('.loop-stop');
  if (stopBtn) {
    stopBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      stopReviewLoop(slotId, 'Loop stopped');
    });
  }
}

document.addEventListener('click', (e) => {
  if (!e.target.closest('.actions-dropdown')) {
    document.querySelectorAll('.actions-menu.open').forEach((m) => m.classList.remove('open'));
  }
});

async function withEnvHint(promptText) {
  try {
    const vars = await window.api.getEnv();
    if (!vars || typeof vars !== 'object') return promptText;
    const keys = Object.keys(vars).filter((k) => typeof vars[k] === 'string' && vars[k].trim() !== '');
    if (keys.length === 0) return promptText;
    return `${promptText}\n\nEnvironment variables already exported in this shell (use them directly via $VAR, or \`source ~/.vibe-ide/env\` if needed — never ask me for these tokens/values): ${keys.join(', ')}`;
  } catch (_) {
    return promptText;
  }
}

async function reviewNow(slotId, role = activeTabRole(slotId, 'review')) {
  const { reviewPrompt } = await window.api.getPrompts();
  if (!reviewPrompt || !reviewPrompt.trim()) return flashMessage(slotId, 'No review prompt set (Prompts)');
  const targetKey = ptyKey(slotId, role);
  const text = await withEnvHint(reviewPrompt);
  const label = ROLE_LABELS[role] || role;
  pasteAndSubmit(targetKey, text, { slotId, label: `${label} (review prompt)` });
  flashTab(slotId, role);
}

async function superReviewNow(slotId, role = activeTabRole(slotId, 'review')) {
  const { superReviewPrompt } = await window.api.getPrompts();
  if (!superReviewPrompt || !superReviewPrompt.trim()) return flashMessage(slotId, 'No super review prompt set (Prompts)');
  const targetKey = ptyKey(slotId, role);
  const text = await withEnvHint(superReviewPrompt);
  const label = ROLE_LABELS[role] || role;
  pasteAndSubmit(targetKey, text, { slotId, label: `${label} (super review)` });
  flashTab(slotId, role);
}

async function initBuild(slotId, role = activeTabRole(slotId, 'dev')) {
  const { buildPrompt } = await window.api.getPrompts();
  if (!buildPrompt || !buildPrompt.trim()) return flashMessage(slotId, 'No build prompt set (Prompts)');
  const targetKey = ptyKey(slotId, role);
  const text = await withEnvHint(buildPrompt);
  const label = ROLE_LABELS[role] || role;
  pasteAndSubmit(targetKey, text, { slotId, label: `${label} (build prompt)` });
  flashTab(slotId, role);
}

async function syncMain(slotId, role = activeTabRole(slotId, 'dev')) {
  const { syncPrompt } = await window.api.getPrompts();
  if (!syncPrompt || !syncPrompt.trim()) return flashMessage(slotId, 'No sync prompt set (Prompts)');
  const targetKey = ptyKey(slotId, role);
  const text = await withEnvHint(syncPrompt);
  const label = ROLE_LABELS[role] || role;
  pasteAndSubmit(targetKey, text, { slotId, label: `${label} (sync main)` });
  flashTab(slotId, role);
}

async function giveMrDescription(slotId, role = activeTabRole(slotId, 'dev')) {
  const { mrDescPrompt } = await window.api.getPrompts();
  if (!mrDescPrompt || !mrDescPrompt.trim()) return flashMessage(slotId, 'No MR description prompt set (Prompts)');
  const targetKey = ptyKey(slotId, role);
  const text = await withEnvHint(mrDescPrompt);
  const label = ROLE_LABELS[role] || role;
  pasteAndSubmit(targetKey, text, { slotId, label: `${label} (MR description)` });
  flashTab(slotId, role);
}

async function shipToMr(slotId, role = activeTabRole(slotId, 'dev')) {
  const { shipPrompt } = await window.api.getPrompts();
  if (!shipPrompt || !shipPrompt.trim()) return flashMessage(slotId, 'No Ship to MR prompt set (Prompts)');
  const targetKey = ptyKey(slotId, role);
  const text = await withEnvHint(shipPrompt);
  const label = ROLE_LABELS[role] || role;
  pasteAndSubmit(targetKey, text, { slotId, label: `${label} (Ship to MR)` });
  flashTab(slotId, role);
}

async function initTest(slotId, role = activeTabRole(slotId, 'test')) {
  const { testPrompt } = await window.api.getPrompts();
  if (!testPrompt || !testPrompt.trim()) return flashMessage(slotId, 'No test prompt set (Prompts)');
  const targetKey = ptyKey(slotId, role);
  const text = await withEnvHint(testPrompt);
  const label = ROLE_LABELS[role] || role;
  pasteAndSubmit(targetKey, text, { slotId, label: `${label} (test prompt)` });
  flashTab(slotId, role);
}

async function deployChanges(slotId, role = activeTabRole(slotId, 'test')) {
  const { deployPrompt } = await window.api.getPrompts();
  if (!deployPrompt || !deployPrompt.trim()) return flashMessage(slotId, 'No deploy prompt set (Prompts)');
  const targetKey = ptyKey(slotId, role);
  const text = await withEnvHint(deployPrompt);
  const label = ROLE_LABELS[role] || role;
  pasteAndSubmit(targetKey, text, { slotId, label: `${label} (deploy changes)` });
  flashTab(slotId, role);
}

function pullMain(slotId, role = activeTabRole(slotId, 'test')) {
  const targetKey = ptyKey(slotId, role);
  if (!terms.has(targetKey)) return flashMessage(slotId, 'Terminal not open yet');
  const label = ROLE_LABELS[role] || role;
  pasteAndSubmit(targetKey, 'git checkout main && git pull', { slotId, label: `${label} (pull main)` });
  flashTab(slotId, role);
}

function clearBranches(slotId, role = activeTabRole(slotId, 'test')) {
  const targetKey = ptyKey(slotId, role);
  if (!terms.has(targetKey)) return flashMessage(slotId, 'Terminal not open yet');
  const label = ROLE_LABELS[role] || role;
  const cmd = "git checkout main && for b in $(git branch --format='%(refname:short)' | grep -vx main); do git branch -D \"$b\"; done";
  pasteAndSubmit(targetKey, cmd, { slotId, label: `${label} (clear branches)` });
  flashTab(slotId, role);
}

let voiceState = {
  slotId: null,
  btn: null,
  overlay: null,
  stream: null,
  ctx: null,
  source: null,
  processor: null,
  chunks: [],
  active: false,
};
let voicePendingStopTimer = null;

const notifyEnabled = new Set();
const notifyMuted = new Set();
const notifyArmed = new Set();
const ptyActivity = new Map();
const notifyCooldown = new Map();
const NOTIFY_IDLE_MS = 30000;
const NOTIFY_COOLDOWN_MS = 60000;

document.addEventListener('mousedown', () => ensureAudioCtx(), { once: true, capture: true });
document.addEventListener('keydown', () => ensureAudioCtx(), { once: true, capture: true });

function showVoiceOverlay(cell) {
  if (!cell) return null;
  let overlay = cell.querySelector('.voice-overlay');
  if (overlay) return overlay;
  overlay = document.createElement('div');
  overlay.className = 'voice-overlay';
  overlay.innerHTML = `
    <div class="rec-dot"></div>
    <div class="rec-body">
      <div class="rec-label">Recording</div>
      <div class="rec-text"><span class="placeholder">Listening… speak now</span></div>
    </div>
  `;
  cell.appendChild(overlay);
  return overlay;
}

function updateVoiceOverlay(overlay, finalText, interim) {
  if (!overlay) return;
  const textEl = overlay.querySelector('.rec-text');
  if (!textEl) return;
  if (!finalText && !interim) {
    textEl.innerHTML = '<span class="placeholder">Listening… speak now</span>';
    return;
  }
  const finalHtml = escapeHtml(finalText);
  const interimHtml = interim ? `<span class="interim">${escapeHtml(interim)}</span>` : '';
  textEl.innerHTML = `${finalHtml}${finalHtml && interimHtml ? ' ' : ''}${interimHtml}`;
  textEl.scrollTop = textEl.scrollHeight;
}

function removeVoiceOverlay(overlay) {
  if (overlay && overlay.parentNode) overlay.parentNode.removeChild(overlay);
}

function escapeHtml(s) {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

const VOICE_SPEECH_RMS = 0.015;
const VOICE_SILENCE_STOP_MS = 2000;
const VOICE_NO_SPEECH_TIMEOUT_MS = 8000;
const VOICE_MAX_DURATION_MS = 120000;

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && voiceState.active) {
    e.preventDefault();
    e.stopPropagation();
    stopVoice({ cancel: true });
  }
}, true);

function formatElapsed(ms) {
  const sec = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(sec / 60);
  const s = String(sec % 60).padStart(2, '0');
  return `${m}:${s}`;
}

function toggleVoice(slotId, btn) {
  if (voiceState.active && voiceState.slotId === slotId) { stopVoice(); return; }
  if (voiceState.active) stopVoice({ cancel: true });
  startVoice(slotId, btn);
}

function resetVoiceState() {
  if (voiceState.timer) clearInterval(voiceState.timer);
  voiceState = {
    slotId: null, btn: null, overlay: null,
    stream: null, ctx: null, source: null, processor: null,
    chunks: [], active: false,
    startedAt: 0, heardSpeech: false, lastSpeechAt: 0, timer: null,
  };
}

async function startVoice(slotId, btn) {
  if (voiceState.active) return;
  const cell = gridEl.querySelector(`.cell[data-id="${slotId}"]`);
  const overlay = showVoiceOverlay(cell);
  const now = Date.now();
  voiceState = {
    slotId, btn, overlay,
    stream: null, ctx: null, source: null, processor: null,
    chunks: [], active: true,
    startedAt: now, heardSpeech: false, lastSpeechAt: now, timer: null,
  };
  if (btn) { btn.classList.add('recording'); btn.title = 'Click to stop & send (or pause 2s, Esc to cancel)'; }

  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true },
    });
    if (!voiceState.active) { stream.getTracks().forEach((t) => t.stop()); return; }

    const ctx = new AudioContext({ sampleRate: 16000 });
    const source = ctx.createMediaStreamSource(stream);
    const processor = ctx.createScriptProcessor(4096, 1, 1);

    voiceState.startedAt = Date.now();
    voiceState.lastSpeechAt = voiceState.startedAt;

    processor.onaudioprocess = (e) => {
      if (!voiceState.active) return;
      const samples = new Float32Array(e.inputBuffer.getChannelData(0));
      voiceState.chunks.push(samples);

      let sum = 0;
      for (let i = 0; i < samples.length; i++) sum += samples[i] * samples[i];
      const rms = Math.sqrt(sum / samples.length);
      const t = Date.now();

      if (rms >= VOICE_SPEECH_RMS) {
        if (!voiceState.heardSpeech) {
          voiceState.heardSpeech = true;
          const textEl = voiceState.overlay && voiceState.overlay.querySelector('.rec-text');
          if (textEl) textEl.innerHTML = '<span class="placeholder">speaking… pause 2s or click to send · Esc to cancel</span>';
        }
        voiceState.lastSpeechAt = t;
      } else if (voiceState.heardSpeech && (t - voiceState.lastSpeechAt >= VOICE_SILENCE_STOP_MS)) {
        stopVoice();
        return;
      } else if (!voiceState.heardSpeech && (t - voiceState.startedAt >= VOICE_NO_SPEECH_TIMEOUT_MS)) {
        stopVoice({ cancel: true, reason: 'No speech detected' });
        return;
      }

      if (t - voiceState.startedAt >= VOICE_MAX_DURATION_MS) {
        stopVoice();
      }
    };
    source.connect(processor);
    processor.connect(ctx.destination);

    voiceState.stream = stream;
    voiceState.ctx = ctx;
    voiceState.source = source;
    voiceState.processor = processor;
    voiceState.timer = setInterval(() => {
      if (!voiceState.active || !voiceState.overlay) return;
      const label = voiceState.overlay.querySelector('.rec-label');
      if (label) label.textContent = `Recording · ${formatElapsed(Date.now() - voiceState.startedAt)}`;
    }, 250);

    const textEl = overlay && overlay.querySelector('.rec-text');
    if (textEl) textEl.innerHTML = '<span class="placeholder">listening… speak now (auto-stops after 2s silence · Esc to cancel)</span>';
    console.log('[voice] capture started, sampleRate=', ctx.sampleRate);
  } catch (err) {
    console.log('[voice] mic error', err);
    flashMessage(slotId, `Mic error: ${err.message}`);
    if (btn) btn.classList.remove('recording');
    removeVoiceOverlay(overlay);
    resetVoiceState();
  }
}

async function stopVoice(opts = {}) {
  if (!voiceState.active) return;
  voiceState.active = false;
  const { slotId, btn, overlay, chunks, stream, ctx, source, processor, heardSpeech } = voiceState;
  resetVoiceState();

  try { if (processor) processor.disconnect(); } catch (_) {}
  try { if (source) source.disconnect(); } catch (_) {}
  try { if (ctx) await ctx.close(); } catch (_) {}
  try { if (stream) stream.getTracks().forEach((t) => t.stop()); } catch (_) {}

  if (btn) {
    btn.classList.remove('recording');
    btn.title = 'Click to talk (auto-stops after 2s silence; click again to stop, Esc to cancel)';
  }

  if (opts.cancel) {
    removeVoiceOverlay(overlay);
    if (opts.reason) flashMessage(slotId, opts.reason);
    return;
  }

  const totalLen = chunks.reduce((a, c) => a + c.length, 0);
  if (totalLen === 0 || !heardSpeech) {
    removeVoiceOverlay(overlay);
    return;
  }

  const merged = new Float32Array(totalLen);
  let off = 0;
  for (const c of chunks) { merged.set(c, off); off += c.length; }

  if (overlay) {
    const label = overlay.querySelector('.rec-label');
    const textEl = overlay.querySelector('.rec-text');
    if (label) label.textContent = 'Transcribing';
    if (textEl) textEl.innerHTML = '<span class="placeholder">running whisper.cpp…</span>';
  }

  try {
    const res = await window.api.transcribe(merged.buffer);
    removeVoiceOverlay(overlay);
    if (res && res.ok && res.text && res.text.trim()) {
      const project = state.projects[slotId];
      if (project) {
        const key = ptyKey(slotId, project.activeTab);
        pasteAndSubmit(key, res.text.trim(), { slotId, label: `Voice (${res.text.trim().length} chars)` });
      }
    } else if (res && !res.ok) {
      flashMessage(slotId, res.error || 'transcription failed');
    }
  } catch (err) {
    console.log('[voice] transcribe error', err);
    flashMessage(slotId, `Transcribe failed: ${err.message}`);
    removeVoiceOverlay(overlay);
  }
}

function pasteIntoActive(slotId, text) {
  const project = state.projects[slotId];
  if (!project) return;
  const key = ptyKey(slotId, project.activeTab);
  if (!terms.has(key)) return;
  const safe = text.replace(/\r/g, '');
  const BRACKET_START = '\x1b[200~';
  const BRACKET_END = '\x1b[201~';
  window.api.write(key, BRACKET_START + safe + BRACKET_END);
  const t = terms.get(key);
  if (t) { try { t.term.focus(); } catch (_) {} }
}

const activeLoops = new Map();
const LOOP_MAX_ROUNDS = 10;
const LOOP_FILE_STABLE_MS = 5000;
const LOOP_POLL_MS = 1500;

function pad2(n) { return String(n).padStart(2, '0'); }

function refreshLoopUI(slotId) {
  const cell = gridEl.querySelector(`.cell[data-id="${slotId}"]`);
  const project = state.projects[slotId];
  if (cell && project) renderActions(cell, project);
}

function isReviewConverged(content) {
  if (!content) return false;
  const firstLines = content.split(/\r?\n/).slice(0, 6).join('\n');
  if (/STATUS\s*:\s*ISSUES/i.test(firstLines)) return false;
  if (/STATUS\s*:\s*CONVERGED/i.test(firstLines)) return true;
  if (/^\s*no valid issues found\.?\s*$/im.test(content.trim())) return true;
  return false;
}

function isDiscussConverged(content) {
  if (!content) return false;
  const firstLines = content.split(/\r?\n/).slice(0, 6).join('\n');
  if (/STATUS\s*:\s*(OPEN|ISSUES)/i.test(firstLines)) return false;
  if (/STATUS\s*:\s*CONVERGED/i.test(firstLines)) return true;
  return false;
}

function buildDiscussOpeningPrompt(mode, outFile, topic) {
  const topicClause = topic ? ` (focus: ${topic})` : '';
  if (mode === 'review') {
    return `Write your verified review findings${topicClause} to \`${outFile}\` (read-only: do NOT modify repo code). Use a clean numbered list (strictly one issue per point, \`file:line\`, plain natural architect English, no tables). Start the file with \`STATUS: OPEN\`.`;
  }
  if (mode === 'design') {
    return `Write your proposed architecture/design position${topicClause} to \`${outFile}\` (read-only: do NOT modify repo code). Use short clear headings and plain bullets (no tables) covering key decisions, security, scale, failure modes, and upgrade compatibility. Start the file with \`STATUS: OPEN\`.`;
  }
  return `Write your verified position and recommendations${topicClause} to \`${outFile}\` (read-only: do NOT modify repo code). Use crisp numbered points in plain English (no tables). Start the file with \`STATUS: OPEN\`.`;
}

function buildDiscussTurnPrompt(mode, prevFile, nextFile, topic) {
  const topicClause = topic ? ` (focus: ${topic})` : '';
  const printRule = ` Whenever you write \`STATUS: CONVERGED\`, you MUST also print the full verbatim contents of \`${nextFile}\` (every numbered item — do NOT just summarize) directly in your terminal reply so I can review it immediately.`;
  if (mode === 'review') {
    return `Read \`${prevFile}\` and verify every point against the actual repo code${topicClause} (read-only: do NOT modify repo code). Drop false positives with \`file:line\` proof, merge duplicates, add any real high-signal issues missed, and mark anything still disputed after 2 rounds as \`NEEDS HUMAN CALL\`. Write the updated single agreed list to \`${nextFile}\` (one issue per numbered point, plain natural architect English, no tables): start with \`STATUS: CONVERGED\` ONLY if you fully agree with zero substantive changes, otherwise start with \`STATUS: OPEN\`.${printRule}`;
  }
  if (mode === 'design') {
    return `Read \`${prevFile}\` and cross-check it against the repo and your own design view${topicClause} (read-only: do NOT modify repo code). Challenge weak spots (security, scale, failure modes, upgrade compat, repo consistency) with concrete reasoning, keep the strongest parts of both views, and mark any deadlock after 2 rounds as \`NEEDS HUMAN CALL\`. Write the updated single agreed design to \`${nextFile}\` (plain bullets, no tables): start with \`STATUS: CONVERGED\` ONLY if you fully agree with zero substantive changes, otherwise start with \`STATUS: OPEN\`.${printRule}`;
  }
  return `Read \`${prevFile}\` and verify each point against the repo${topicClause} (read-only: do NOT modify repo code). Drop weak or wrong points with proof, refine or add anything critical, and mark any deadlock after 2 rounds as \`NEEDS HUMAN CALL\`. Write the updated single agreed document to \`${nextFile}\` (no tables): start with \`STATUS: CONVERGED\` ONLY if you fully agree with zero substantive changes, otherwise start with \`STATUS: OPEN\`.${printRule}`;
}

async function startDiscussLoop(slotId, participants, mode = 'review', topic = '') {
  const project = state.projects[slotId];
  if (!project) return;
  if (activeLoops.has(slotId)) {
    return flashMessage(slotId, 'A loop is already running in this cell');
  }
  const openParticipants = participants.filter((r) => terms.has(ptyKey(slotId, r)));
  if (openParticipants.length < 2) {
    return flashMessage(slotId, 'Open at least 2 participating tabs first');
  }
  // Start with the currently active tab if it's in the participant list
  const ordered = openParticipants.slice();
  const activeIdx = ordered.indexOf(project.activeTab);
  if (activeIdx > 0) {
    ordered.splice(activeIdx, 1);
    ordered.unshift(project.activeTab);
  }

  const sess = await window.api.createBusSession(slotId, project.slug || project.name, project.folder);
  if (!sess || !sess.ok || !sess.dir) {
    return flashMessage(slotId, 'Failed to create discuss session folder');
  }

  const firstRole = ordered[0];
  const firstLabel = ROLE_LABELS[firstRole] || firstRole;
  const maxSteps = Math.max(LOOP_MAX_ROUNDS, ordered.length * 4);
  const loop = {
    kind: 'discuss',
    slotId,
    participants: ordered,
    mode,
    topic,
    turnIdx: 0,
    step: 1,
    maxSteps,
    consecutiveConverged: 0,
    dir: sess.dir,
    expectedFile: `01-${firstRole}.md`,
    lastMtimeMs: 0,
    stableSince: 0,
    checking: false,
    stopped: false,
    pollTimer: null,
  };
  activeLoops.set(slotId, loop);
  refreshLoopUI(slotId);

  const firstKey = ptyKey(slotId, firstRole);
  const firstFile = `${loop.dir}/${loop.expectedFile}`;
  const openingMsg = buildDiscussOpeningPrompt(mode, firstFile, topic);
  loop.lastTargetKey = firstKey;
  loop.lastPrompt = openingMsg;
  pasteAndSubmit(firstKey, openingMsg, { slotId, label: `Discuss 1/${maxSteps} → ${firstLabel}`, focus: false, plain: true });
  flashTab(slotId, firstRole);

  loop.pollTimer = setInterval(() => pollReviewLoop(slotId), LOOP_POLL_MS);
}

function nudgeReviewLoop(slotId) {
  const loop = activeLoops.get(slotId);
  if (!loop || loop.stopped || !loop.lastTargetKey || !loop.lastPrompt) return;
  const targetRole = loop.kind === 'discuss'
    ? loop.participants[loop.turnIdx]
    : (loop.turn === 'review' ? loop.reviewerRole : loop.workerRole);
  const roleLabel = ROLE_LABELS[targetRole] || targetRole;
  const progress = loop.kind === 'discuss'
    ? `Discuss ${loop.step}/${loop.maxSteps}`
    : `Loop ${loop.round}/${loop.maxRounds}`;
  pasteAndSubmit(loop.lastTargetKey, loop.lastPrompt, {
    slotId,
    label: `Re-sent ${progress} → ${roleLabel}`,
    focus: false,
    plain: true,
  });
  flashTab(slotId, targetRole);
}

function stopReviewLoop(slotId, message, { chime = false } = {}) {
  const loop = activeLoops.get(slotId);
  if (!loop) return;
  loop.stopped = true;
  if (loop.pollTimer) clearInterval(loop.pollTimer);
  activeLoops.delete(slotId);
  refreshLoopUI(slotId);
  if (message) flashMessage(slotId, message, 4000);
  if (chime) {
    playDing();
    const cell = gridEl.querySelector(`.cell[data-id="${slotId}"]`);
    if (cell) {
      cell.classList.add('notify-firing');
      const onDismiss = () => {
        cell.classList.remove('notify-firing');
        cell.removeEventListener('mousedown', onDismiss);
      };
      cell.addEventListener('mousedown', onDismiss);
    }
  }
}

async function startReviewLoop(slotId, workerRole, reviewerRole = 'review') {
  const project = state.projects[slotId];
  if (!project) return;
  if (activeLoops.has(slotId)) {
    return flashMessage(slotId, 'A loop is already running in this cell');
  }
  const reviewKey = ptyKey(slotId, reviewerRole);
  const workerKey = ptyKey(slotId, workerRole);
  if (!terms.has(reviewKey) || !terms.has(workerKey)) {
    return flashMessage(slotId, 'Open both tabs in this cell first');
  }

  const sess = await window.api.createBusSession(slotId, project.slug || project.name, project.folder);
  if (!sess || !sess.ok || !sess.dir) {
    return flashMessage(slotId, 'Failed to create loop session folder');
  }

  const reviewerLabel = ROLE_LABELS[reviewerRole] || reviewerRole;
  const loop = {
    slotId,
    workerRole,
    workerLabel: ROLE_LABELS[workerRole] || workerRole,
    reviewerRole,
    reviewerLabel,
    maxRounds: LOOP_MAX_ROUNDS,
    round: 1,
    step: 1,
    turn: 'review',
    dir: sess.dir,
    expectedFile: `01-${reviewerRole}.md`,
    lastMtimeMs: 0,
    stableSince: 0,
    checking: false,
    stopped: false,
    pollTimer: null,
  };
  activeLoops.set(slotId, loop);
  refreshLoopUI(slotId);

  const firstFile = `${loop.dir}/${loop.expectedFile}`;
  const reviewMsg = reviewerRole === 'design'
    ? `Check the current branch/diff against our agreed design and write your review/guidance to \`${firstFile}\` (use your file-write tool; do not modify repo code). Start with \`STATUS: CONVERGED\` if the implementation is complete with no valid issues left, or \`STATUS: ISSUES\` followed by what Build needs to implement or fix (file:line, issue, proof, fix). Keep it crisp and never use tables.`
    : `Write your verified review findings for the current branch/MR to \`${firstFile}\` (use your file-write tool; do not modify repo code). Start the file with \`STATUS: CONVERGED\` if there are no valid issues left, or \`STATUS: ISSUES\` followed by only your verified, proven issues (file:line, issue, proof, fix). Keep it crisp and never use tables.`;
  loop.lastTargetKey = reviewKey;
  loop.lastPrompt = reviewMsg;
  pasteAndSubmit(reviewKey, reviewMsg, { slotId, label: `Loop 1/${loop.maxRounds} → ${reviewerLabel}`, focus: false, plain: true });
  flashTab(slotId, reviewerRole);

  loop.pollTimer = setInterval(() => pollReviewLoop(slotId), LOOP_POLL_MS);
}

async function pollReviewLoop(slotId) {
  const loop = activeLoops.get(slotId);
  if (!loop || loop.stopped || loop.checking) return;
  loop.checking = true;
  try {
    const res = await window.api.checkBusTurn(loop.dir, loop.expectedFile);
    if (loop.stopped) return;
    if (!res || !res.exists) return;

    const now = Date.now();
    if (res.mtimeMs !== loop.lastMtimeMs) {
      loop.lastMtimeMs = res.mtimeMs;
      loop.stableSince = now;
      return;
    }

    if (now - loop.stableSince < LOOP_FILE_STABLE_MS) return;

    const prevFilePath = `${loop.dir}/${loop.expectedFile}`;
    loop.lastMtimeMs = 0;
    loop.stableSince = 0;

    if (loop.kind === 'discuss') {
      if (loop.step >= 2) {
        if (isDiscussConverged(res.content)) {
          loop.consecutiveConverged += 1;
        } else {
          loop.consecutiveConverged = 0;
        }
        if (loop.consecutiveConverged >= loop.participants.length - 1) {
          stopReviewLoop(slotId, `Converged in ${loop.step} turns → ${loop.expectedFile}`, { chime: true });
          return;
        }
      }
      if (loop.step >= loop.maxSteps) {
        stopReviewLoop(slotId, `Discuss reached max ${loop.maxSteps} turns → ${loop.expectedFile}`, { chime: true });
        return;
      }

      loop.step += 1;
      loop.turnIdx = (loop.turnIdx + 1) % loop.participants.length;
      const nextRole = loop.participants[loop.turnIdx];
      const nextLabel = ROLE_LABELS[nextRole] || nextRole;
      loop.expectedFile = `${pad2(loop.step)}-${nextRole}.md`;
      const nextFilePath = `${loop.dir}/${loop.expectedFile}`;
      refreshLoopUI(slotId);

      const nextKey = ptyKey(slotId, nextRole);
      const nextMsg = buildDiscussTurnPrompt(loop.mode, prevFilePath, nextFilePath, loop.topic);
      loop.lastTargetKey = nextKey;
      loop.lastPrompt = nextMsg;
      pasteAndSubmit(nextKey, nextMsg, { slotId, label: `Discuss ${loop.step}/${loop.maxSteps} → ${nextLabel}`, focus: false, plain: true });
      flashTab(slotId, nextRole);
      return;
    }

    if (loop.turn === 'review') {
      if (isReviewConverged(res.content)) {
        stopReviewLoop(slotId, `Converged in ${loop.round} round${loop.round === 1 ? '' : 's'}`, { chime: true });
        return;
      }
      if (loop.round >= loop.maxRounds) {
        stopReviewLoop(slotId, `Loop reached max ${loop.maxRounds} rounds`, { chime: true });
        return;
      }

      loop.step += 1;
      loop.turn = 'worker';
      loop.expectedFile = `${pad2(loop.step)}-${loop.workerRole}.md`;
      const nextFilePath = `${loop.dir}/${loop.expectedFile}`;
      refreshLoopUI(slotId);

      const workerKey = ptyKey(slotId, loop.workerRole);
      const workerMsg = `Read \`${prevFilePath}\`. For each valid issue, fix the code and run relevant tests. If any point is wrong or based on misreading the code, push back with exact file:line proof. When finished, write a concise summary of your fixes and any pushback to \`${nextFilePath}\`.`;
      loop.lastTargetKey = workerKey;
      loop.lastPrompt = workerMsg;
      pasteAndSubmit(workerKey, workerMsg, { slotId, label: `Loop ${loop.round}/${loop.maxRounds} → ${loop.workerLabel}`, focus: false, plain: true });
      flashTab(slotId, loop.workerRole);
    } else {
      loop.round += 1;
      loop.step += 1;
      loop.turn = 'review';
      loop.expectedFile = `${pad2(loop.step)}-${loop.reviewerRole}.md`;
      const nextFilePath = `${loop.dir}/${loop.expectedFile}`;
      refreshLoopUI(slotId);

      const reviewKey = ptyKey(slotId, loop.reviewerRole);
      const reviewMsg = `Read \`${prevFilePath}\` and inspect the updated code/diff. Verify every fix and weigh any pushback honestly (withdraw findings if their proof holds). Write your updated verdict to \`${nextFilePath}\`: start with \`STATUS: CONVERGED\` if all valid issues are resolved, or \`STATUS: ISSUES\` followed by only the remaining verified issues.`;
      loop.lastTargetKey = reviewKey;
      loop.lastPrompt = reviewMsg;
      pasteAndSubmit(reviewKey, reviewMsg, { slotId, label: `Loop ${loop.round}/${loop.maxRounds} → ${loop.reviewerLabel}`, focus: false, plain: true });
      flashTab(slotId, loop.reviewerRole);
    }
  } finally {
    if (loop) loop.checking = false;
  }
}

function pasteAndSubmit(targetKey, text, opts = {}) {
  if (!terms.has(targetKey)) return;
  const t = terms.get(targetKey);
  if (opts.focus !== false) {
    try { t.term.focus(); } catch (_) {}
  }
  const safe = text.replace(/\r/g, '').replace(/\n+$/, '');
  console.log(`[paste] -> ${targetKey} len=${safe.length}, plain=${!!opts.plain}, first40="${safe.slice(0, 40)}"`);
  if (opts.plain && safe.indexOf('\n') === -1) {
    window.api.write(targetKey, safe);
    setTimeout(() => {
      console.log(`[paste] -> ${targetKey} CR @ 250ms`);
      window.api.write(targetKey, '\r');
    }, 250);
  } else {
    const BRACKET_START = '\x1b[200~';
    const BRACKET_END = '\x1b[201~';
    window.api.write(targetKey, BRACKET_START + safe + BRACKET_END);
    setTimeout(() => {
      console.log(`[paste] -> ${targetKey} CR @ 1200ms`);
      window.api.write(targetKey, '\r');
    }, 1200);
    setTimeout(() => {
      console.log(`[paste] -> ${targetKey} CR @ 2200ms`);
      window.api.write(targetKey, '\r');
    }, 2200);
  }
  if (opts.slotId && opts.label) {
    const preview = safe.replace(/\s+/g, ' ').trim().slice(0, 100);
    flashMessage(opts.slotId, `→ ${opts.label}: ${preview}${safe.length > 100 ? '…' : ''}`, 4000);
  }
  if (opts.slotId) autoEnableNotify(opts.slotId);
}

function autoEnableNotify(slotId) {
  if (!slotId) return;
  notifyArmed.add(slotId);
  if (notifyMuted.has(slotId)) return;
  notifyEnabled.add(slotId);
  notifyCooldown.delete(slotId);
  const cell = gridEl.querySelector(`.cell[data-id="${slotId}"]`);
  const bell = cell && cell.querySelector('.notify-btn');
  if (bell) bell.classList.add('on');
  for (const role of ROLES) {
    const key = ptyKey(slotId, role);
    const act = ptyActivity.get(key) || { lastDataAt: Date.now(), hadBurst: false };
    ptyActivity.set(key, act);
  }
}

function flashTab(slotId, role) {
  const cell = gridEl.querySelector(`.cell[data-id="${slotId}"]`);
  if (!cell) return;
  const tab = cell.querySelector(`.tab[data-role="${role}"]`);
  if (!tab) return;
  tab.classList.remove('flash');
  void tab.offsetWidth;
  tab.classList.add('flash');
  setTimeout(() => tab.classList.remove('flash'), 700);
}

const flashTimers = new Map();
function flashMessage(slotId, msg, duration = 1800) {
  const cell = gridEl.querySelector(`.cell[data-id="${slotId}"]`);
  if (!cell) return;
  const nameEl = cell.querySelector('.cell-name');
  if (!nameEl) return;
  if (flashTimers.has(slotId)) clearTimeout(flashTimers.get(slotId));
  nameEl.textContent = msg;
  nameEl.style.color = '#f80';
  flashTimers.set(slotId, setTimeout(() => {
    flashTimers.delete(slotId);
    const project = state.projects[slotId];
    nameEl.textContent = project ? project.name : '';
    nameEl.style.color = '';
  }, duration));
}

async function ensureTabsMounted(cell, project) {
  for (const role of project.tabs) {
    await mountTab(cell, cell.dataset.id, project, role);
  }
  showActiveTab(cell, project);
}


function refit() {
  for (const { term, fit, pane } of terms.values()) {
    if (!pane.offsetParent) continue;
    try {
      fit.fit();
      window.api.resize(ptyKeyFromTermEntry(term, fit, pane), term.cols, term.rows);
    } catch (_) {}
  }
}

async function initDesign(slotId, role = activeTabRole(slotId, 'design')) {
  const { designPrompt } = await window.api.getPrompts();
  if (!designPrompt || !designPrompt.trim()) return flashMessage(slotId, 'No design prompt set (Prompts)');
  const targetKey = ptyKey(slotId, role);
  const text = await withEnvHint(designPrompt);
  const label = ROLE_LABELS[role] || role;
  pasteAndSubmit(targetKey, text, { slotId, label: `${label} (design prompt)` });
  flashTab(slotId, role);
}

async function reviewDesign(slotId, role = activeTabRole(slotId, 'design')) {
  const { designReviewPrompt } = await window.api.getPrompts();
  if (!designReviewPrompt || !designReviewPrompt.trim()) return flashMessage(slotId, 'No design review prompt set (Prompts)');
  const targetKey = ptyKey(slotId, role);
  const text = await withEnvHint(designReviewPrompt);
  const label = ROLE_LABELS[role] || role;
  pasteAndSubmit(targetKey, text, { slotId, label: `${label} (review design)` });
  flashTab(slotId, role);
}

async function loadTicket(slotId, role = activeTabRole(slotId, 'design')) {
  const { ticketPrompt } = await window.api.getPrompts();
  if (!ticketPrompt || !ticketPrompt.trim()) return flashMessage(slotId, 'No ticket/spec prompt set (Prompts)');
  const targetKey = ptyKey(slotId, role);
  const text = await withEnvHint(ticketPrompt);
  const label = ROLE_LABELS[role] || role;
  pasteAndSubmit(targetKey, text, { slotId, label: `${label} (ticket/spec)` });
  flashTab(slotId, role);
}

function ptyKeyFromTermEntry(term, fit, pane) {
  for (const [key, val] of terms) {
    if (val.term === term) return key;
  }
  return null;
}

function updateChrome() {
  const counter = document.getElementById('slot-counter');
  if (counter) {
    const atCap = state.slots.length >= 4;
    counter.textContent = `${state.slots.length}/4 cells`;
    counter.style.color = atCap ? '#f88' : '#666';
  }
  addBtn.disabled = state.slots.length >= 4;
  const shouldShowClose = state.slots.length > 1;
  for (const btn of gridEl.querySelectorAll('.cell > .cell-header > .close-btn, .cell > .empty-header > .close-btn')) {
    btn.style.visibility = shouldShowClose ? 'visible' : 'hidden';
  }
}

function render() {
  const currentIds = new Set(state.slots);

  for (const cell of Array.from(gridEl.querySelectorAll('.cell'))) {
    const id = cell.dataset.id;
    if (!currentIds.has(id)) {
      cell.remove();
      for (const role of ROLES) {
        const key = ptyKey(id, role);
        const t = terms.get(key);
        if (t) { try { t.term.dispose(); } catch (_) {} terms.delete(key); }
      }
    }
  }

  for (let i = 0; i < state.slots.length; i++) {
    const id = state.slots[i];
    const project = state.projects[id];
    const shouldBeFilled = !!project;
    let existing = gridEl.querySelector(`.cell[data-id="${id}"]`);

    if (!existing) {
      const cell = shouldBeFilled ? buildFilledCell(id, project) : buildEmptyCell(id);
      gridEl.appendChild(cell);
      existing = cell;
      if (shouldBeFilled) {
        ensureTabsMounted(cell, project);
      } else {
        setTimeout(() => cell.querySelector('.new-input')?.focus(), 30);
      }
    } else {
      const isFilled = existing.classList.contains('filled');
      if (shouldBeFilled && !isFilled) {
        const cell = buildFilledCell(id, project);
        existing.replaceWith(cell);
        existing = cell;
        ensureTabsMounted(cell, project);
      } else if (!shouldBeFilled && isFilled) {
        const cell = buildEmptyCell(id);
        existing.replaceWith(cell);
        existing = cell;
        for (const role of ROLES) {
          const key = ptyKey(id, role);
          const t = terms.get(key);
          if (t) { try { t.term.dispose(); } catch (_) {} terms.delete(key); }
        }
      } else if (shouldBeFilled && isFilled) {
        // Filled-to-filled: project may have new/removed tabs.
        // Rebuild header so the tab bar reflects current state.
        const newCell = buildFilledCell(id, project);
        // Move existing tab-panes (with their xterm DOM) into newCell's body
        const newBody = newCell.querySelector('.cell-body');
        const oldBody = existing.querySelector('.cell-body');
        if (oldBody) {
          for (const pane of Array.from(oldBody.querySelectorAll('.tab-pane'))) {
            const role = pane.dataset.role;
            if (project.tabs.includes(role)) {
              newBody.appendChild(pane);
            } else {
              const key = ptyKey(id, role);
              const t = terms.get(key);
              if (t) { try { t.term.dispose(); } catch (_) {} terms.delete(key); }
            }
          }
        }
        // Rebind pane mousedown handlers (since we moved DOM but kept term refs)
        for (const pane of Array.from(newBody.querySelectorAll('.tab-pane'))) {
          const role = pane.dataset.role;
          const key = ptyKey(id, role);
          const entry = terms.get(key);
          if (entry) {
            // remove old listener if any (idempotent enough — DOM kept)
            pane.onmousedown = (e) => {
              document.querySelectorAll('.cell').forEach((c) => c.classList.remove('focused'));
              newCell.classList.add('focused');
              if (!e.target.classList || !e.target.classList.contains('xterm-viewport')) {
                entry.term.focus();
              }
            };
            entry.pane = pane;
          }
        }
        existing.replaceWith(newCell);
        existing = newCell;
        ensureTabsMounted(newCell, project);
      }
    }

    if (gridEl.children[i] !== existing) {
      gridEl.insertBefore(existing, gridEl.children[i] || null);
    }
  }

  const n = state.slots.length;
  gridEl.className = `grid-${Math.min(n, 4)}`;
  if (!activeSlot || !state.slots.includes(activeSlot)) {
    activeSlot = state.slots[0] || null;
  }
  updateGridLayout();
  if (activeSlot) {
    const cell = gridEl.querySelector(`.cell[data-id="${activeSlot}"]`);
    if (cell) cell.classList.add('focused');
  }
  updateChrome();
  setTimeout(refit, 30);
}

async function removeSlot(id) {
  stopReviewLoop(id);
  state = await window.api.removeSlot(id);
  render();
}

addBtn.addEventListener('click', async () => {
  const res = await window.api.addSlot();
  if (res && res.ok) {
    state = res.state;
    render();
  }
});

const ptyRecentText = new Map(); // ptyKey -> recent ANSI-stripped output (fallback when occluded)
const ANSI_STRIP_RE = /\x1b(?:\[[0-?]*[ -/]*[@-~]|\][^\x07\x1b]*(?:\x07|\x1b\\)|[@-Z\\-_])/g;

window.api.onData(({ id, data }) => {
  const t = terms.get(id);
  if (t) t.term.write(data);

  const plain = typeof data === 'string' ? data.replace(ANSI_STRIP_RE, '') : '';
  if (plain) {
    const prev = ptyRecentText.get(id) || '';
    const next = (prev + plain).slice(-1800);
    ptyRecentText.set(id, next);
  }

  const act = ptyActivity.get(id) || { lastDataAt: 0, hadBurst: false };
  act.lastDataAt = Date.now();
  act.hadBurst = true;
  ptyActivity.set(id, act);
});

function scrollVisibleTermsToBottom() {
  for (const [, t] of terms) {
    if (t.pane && t.pane.offsetParent && t.pane.style.display !== 'none') {
      try { t.term.scrollToBottom(); } catch (_) {}
    }
  }
}
window.addEventListener('focus', () => requestAnimationFrame(scrollVisibleTermsToBottom));
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) requestAnimationFrame(scrollVisibleTermsToBottom);
});

let sharedAudioCtx = null;

function ensureAudioCtx() {
  if (sharedAudioCtx) {
    if (sharedAudioCtx.state === 'suspended') { try { sharedAudioCtx.resume(); } catch (_) {} }
    return sharedAudioCtx;
  }
  try {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) { console.log('[notify] no AudioContext available'); return null; }
    sharedAudioCtx = new Ctx();
    console.log('[notify] AudioContext created, state=', sharedAudioCtx.state);
    if (sharedAudioCtx.state === 'suspended') { try { sharedAudioCtx.resume(); } catch (_) {} }
    return sharedAudioCtx;
  } catch (err) {
    console.log('[notify] AudioContext error', err);
    return null;
  }
}

function toggleNotify(slotId, btn) {
  if (notifyEnabled.has(slotId)) {
    notifyEnabled.delete(slotId);
    notifyMuted.add(slotId);
    btn.classList.remove('on');
  } else {
    notifyMuted.delete(slotId);
    notifyEnabled.add(slotId);
    btn.classList.add('on');
    ensureAudioCtx();
    for (const role of ROLES) {
      const key = ptyKey(slotId, role);
      const act = ptyActivity.get(key) || { lastDataAt: Date.now(), hadBurst: false };
      ptyActivity.set(key, act);
    }
  }
}

function playDing(volume) {
  const ctx = ensureAudioCtx();
  if (!ctx) { console.log('[notify] playDing: no context'); return; }
  const vol = typeof volume === 'number' ? volume : 0.55;
  try {
    const playTone = (freq, startAt, durMs, peakVol) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, startAt);
      gain.gain.setValueAtTime(0, startAt);
      gain.gain.linearRampToValueAtTime(peakVol, startAt + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0005, startAt + durMs / 1000);
      osc.start(startAt);
      osc.stop(startAt + durMs / 1000 + 0.02);
    };
    const t0 = ctx.currentTime;
    // First arpeggio: A5 → C#6 → E6 (A major triad, ascending)
    playTone(880,  t0 + 0.00, 180, vol);
    playTone(1109, t0 + 0.13, 180, vol);
    playTone(1318, t0 + 0.26, 350, vol);
    // Pause, then emphasis pair: E6 → E6
    playTone(1318, t0 + 0.75, 200, vol * 0.85);
    playTone(1318, t0 + 1.00, 380, vol);
    console.log('[notify] playDing fired (chord chime), ctx.state=', ctx.state);
  } catch (err) {
    console.log('[notify] playDing error', err);
  }
}

const PERM_IDLE_MS = 1500;
const AUTO_APPROVE_COOLDOWN_MS = 2500;
const permAlerted = new Map(); // ptyKey -> sig
const permDismissedSig = new Map(); // ptyKey -> sig (prevents re-firing on already-handled prompt still in tail)
const autoApproveEnabled = new Set(); // slotId -> in-memory only (always OFF on app restart)
const autoApproveLastAt = new Map(); // ptyKey -> timestamp

function toggleAutoApprove(slotId, btn) {
  if (autoApproveEnabled.has(slotId)) {
    autoApproveEnabled.delete(slotId);
    btn.classList.remove('on');
    flashMessage(slotId, 'Auto-approve OFF', 1500);
  } else {
    autoApproveEnabled.add(slotId);
    btn.classList.add('on');
    let approvedNow = false;
    const now = Date.now();
    for (const role of ROLES) {
      const key = ptyKey(slotId, role);
      const t = terms.get(key);
      if (!t) continue;
      const perm = detectPermissionPrompt(t.term, key);
      if (perm.matched && !perm.destructive) {
        autoApproveLastAt.set(key, now);
        permDismissedSig.set(key, perm.sig);
        const act = ptyActivity.get(key);
        if (act) act.hadBurst = false;
        window.api.write(key, '\r');
        clearPermAlert(slotId, role);
        approvedNow = true;
      }
    }
    flashMessage(
      slotId,
      approvedNow ? 'Auto-approve ON · approved waiting prompt' : 'Auto-approve ON (destructive cmds still blocked)',
      2200
    );
  }
}

const PERM_PROMPT_PATTERNS = [
  /\brequesting permission\b/i,
  /\ballow sandbox bypass\b/i,
  /\bconfirm the command is safe\b/i,
  /\bdo you want to (proceed|run|allow|execute|create|edit|make this edit|overwrite|delete|read|write|fetch|use)\b/i,
  /\bwould you like to (run|proceed|apply|execute|allow)\b/i,
  /\ballow (once|for this session|always|this (action|command|tool|edit|read|write)|all (edits|commands|tools)|outside workspace|access to this (file|directory|folder|path))\b/i,
  /\bpermission (required|needed)\b/i,
  /\breason:\s*outside workspace\b/i,
  /\bapprove (and run|this|command|action|tool)\b/i,
  /\byes,\s*(run|allow|proceed|approve|execute|edit|write|read|create|continue|and don'?t ask again)\b/i,
  /^\s*[>›❯]\s*1\.\s*yes\b/im,
  /\bpress enter to confirm\b/i,
  /\btell claude what to do\b/i,
  /\brequires? (your )?(approval|confirmation|permission)\b/i,
  /\bconfirm (command|action|execution)\b/i,
];

const DESTRUCTIVE_PROMPT_PATTERNS = [
  /\brm\s+-[a-z]*r[a-z]*f\b(?!\s+\/tmp\/[^\s;&|]+)/i,
  /\brm\s+-[a-z]*f[a-z]*r\b(?!\s+\/tmp\/[^\s;&|]+)/i,
  /\bgit\s+push\b[^\n]*(\s-f\b|--force\b|--force-with-lease\b)/i,
  /\bgit\s+reset\s+--hard\b/i,
  /\bkubectl\s+delete\b/i,
  /\bdrop\s+(table|database|schema)\b/i,
  /\btruncate\s+table\b/i,
  /\bsudo\b/i,
  /\bmkfs\b|\bdd\s+if=/i,
];

function getTerminalTail(term, maxLogicalLines = 22) {
  try {
    const buf = term && term.buffer && term.buffer.active;
    if (!buf || !buf.length) return '';
    // Reconstruct logical lines from the bottom up (joining soft-wrapped rows)
    // so shrunk 1fr cells (narrow cols) never truncate permission prompts.
    const logical = [];
    let current = '';
    const maxScanRows = Math.min(buf.length, maxLogicalLines * 6);
    for (let r = buf.length - 1; r >= buf.length - maxScanRows && logical.length < maxLogicalLines; r--) {
      const line = buf.getLine(r);
      if (!line) continue;
      const text = line.translateToString(true);
      current = text + current;
      if (!line.isWrapped) {
        logical.unshift(current);
        current = '';
      }
    }
    if (current && logical.length < maxLogicalLines) logical.unshift(current);
    return logical.join('\n');
  } catch (_) {
    return '';
  }
}

function detectPermissionPrompt(term, key) {
  const tail = getTerminalTail(term, 20);
  const recent = key ? (ptyRecentText.get(key) || '') : '';
  const combined = tail.trim() ? tail : recent;
  if (!combined.trim()) return { matched: false, destructive: false, sig: '' };
  const extractMatches = (text) => {
    const out = [];
    for (const line of text.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      if (PERM_PROMPT_PATTERNS.some((re) => re.test(trimmed))) out.push(trimmed);
    }
    return out;
  };
  let matchedLines = extractMatches(tail);
  let sourceText = tail;
  if (matchedLines.length === 0 && recent) {
    matchedLines = extractMatches(recent.slice(-900));
    sourceText = recent.slice(-900);
  }
  if (matchedLines.length === 0) return { matched: false, destructive: false, sig: '' };
  const destructive = DESTRUCTIVE_PROMPT_PATTERNS.some((re) => re.test(sourceText));
  return { matched: true, destructive, sig: matchedLines.join('|') };
}

function clearPermAlert(slotId, role) {
  const key = ptyKey(slotId, role);
  const t = terms.get(key);
  if (t) {
    const cur = detectPermissionPrompt(t.term, key);
    if (cur.matched && cur.sig) permDismissedSig.set(key, cur.sig);
  }
  ptyRecentText.delete(key);
  permAlerted.delete(key);
  const cell = gridEl.querySelector(`.cell[data-id="${slotId}"]`);
  if (!cell) return;
  const tab = cell.querySelector(`.tab[data-role="${role}"]`);
  if (tab) tab.classList.remove('perm-waiting');
  if (!cell.querySelector('.tab.perm-waiting')) {
    cell.classList.remove('perm-firing');
  }
}

setInterval(() => {
  const now = Date.now();
  for (const slotId of state.slots) {
    const project = state.projects[slotId];
    if (!project) continue;

    // 1. Fast check for manual permission prompts (fires after 1.5s pause)
    let firedPerm = false;
    for (const role of ROLES) {
      const key = ptyKey(slotId, role);
      const t = terms.get(key);
      if (!t) continue;
      const perm = detectPermissionPrompt(t.term, key);
      if (!perm.matched) {
        // Prompt is gone — clear any stale dismissed/alerted state and visual glow
        permDismissedSig.delete(key);
        if (permAlerted.has(key)) clearPermAlert(slotId, role);
        continue;
      }
      const act = ptyActivity.get(key);
      if (!act || !act.hadBurst) continue;
      if (now - act.lastDataAt < PERM_IDLE_MS) continue;

      if (autoApproveEnabled.has(slotId) && !perm.destructive) {
        const lastAuto = autoApproveLastAt.get(key) || 0;
        if (now - lastAuto >= AUTO_APPROVE_COOLDOWN_MS) {
          autoApproveLastAt.set(key, now);
          act.hadBurst = false;
          window.api.write(key, '\r');
          ptyRecentText.delete(key);
          clearPermAlert(slotId, role);
          flashMessage(slotId, `Auto-approved (${ROLE_LABELS[role] || role})`, 1400);
        }
        firedPerm = true;
        break;
      }

      if (permDismissedSig.get(key) === perm.sig) continue;

      if (!notifyEnabled.has(slotId)) continue;
      if (permAlerted.get(key) === perm.sig) continue;
      permAlerted.set(key, perm.sig);
      act.hadBurst = false;
      notifyCooldown.set(slotId, now);
      firedPerm = true;
      playDing();
      const cell = gridEl.querySelector(`.cell[data-id="${slotId}"]`);
      const btn = cell && cell.querySelector('.notify-btn');
      if (btn) {
        btn.classList.add('firing');
        setTimeout(() => btn.classList.remove('firing'), 1300);
      }
      if (cell) {
        cell.classList.add('perm-firing');
        const tab = cell.querySelector(`.tab[data-role="${role}"]`);
        if (tab) tab.classList.add('perm-waiting');
        const onDismissPerm = () => {
          clearPermAlert(slotId, role);
          cell.removeEventListener('mousedown', onDismissPerm);
        };
        cell.addEventListener('mousedown', onDismissPerm);
      }
      if (!document.hasFocus() && typeof Notification !== 'undefined' && Notification.permission === 'granted') {
        try {
          const n = new Notification(perm.destructive ? 'Destructive action blocked' : 'Permission needed', {
            body: `${project.name} · ${ROLE_LABELS[role] || role}`,
            silent: true,
          });
          n.onclick = () => window.focus();
        } catch (_) {}
      }
      break;
    }
    if (firedPerm) continue;

    // 2. Normal idle/done notification
    if (!notifyEnabled.has(slotId)) continue;
    if (!notifyArmed.has(slotId)) continue;
    const lastFire = notifyCooldown.get(slotId) || 0;
    if (now - lastFire < NOTIFY_COOLDOWN_MS) continue;
    let anyBurst = false;
    let allIdle = true;
    for (const role of ROLES) {
      const key = ptyKey(slotId, role);
      const act = ptyActivity.get(key);
      if (!act) continue;
      if (act.hadBurst) anyBurst = true;
      if (now - act.lastDataAt < NOTIFY_IDLE_MS) allIdle = false;
    }
    if (anyBurst && allIdle) {
      playDing();
      notifyCooldown.set(slotId, now);
      notifyArmed.delete(slotId);
      for (const role of ROLES) {
        const key = ptyKey(slotId, role);
        const act = ptyActivity.get(key);
        if (act) act.hadBurst = false;
      }
      const cell = gridEl.querySelector(`.cell[data-id="${slotId}"]`);
      const btn = cell && cell.querySelector('.notify-btn');
      if (btn) {
        btn.classList.add('firing');
        setTimeout(() => btn.classList.remove('firing'), 1300);
      }
      if (cell) {
        cell.classList.add('notify-firing');
        const onDismissClick = () => {
          cell.classList.remove('notify-firing');
          cell.removeEventListener('mousedown', onDismissClick);
          notifyCooldown.delete(slotId);
        };
        cell.addEventListener('mousedown', onDismissClick);
      }
    }
  }
}, 1000);

window.api.onExit(({ id }) => {
  const t = terms.get(id);
  if (t) t.term.write('\r\n\x1b[31m[process exited]\x1b[0m\r\n');
});

let resizeTimer;
window.addEventListener('resize', () => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(refit, 60);
});

(async () => {
  state = await window.api.getState();
  render();
})();
