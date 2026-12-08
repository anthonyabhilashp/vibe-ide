// ── vibe-ide Pipeline Engine (agy-first, stackable rows, isolated git worktrees) ──
(() => {
  const PIPE_POLL_MS = 2500;
  const PIPE_STABLE_MS = 2200;
  const PIPE_MAX_REVIEW_ROUNDS = 4;
  const PIPE_MAX_DESIGN_ROUNDS = 3;
  const PIPE_ROLES = ['worker', 'supervisor'];
  const PIPE_ROLE_LABELS = { worker: 'Worker', supervisor: 'Supervisor' };

  const viewTerminalsBtn = document.getElementById('view-terminals-btn');
  const viewPipelinesBtn = document.getElementById('view-pipelines-btn');
  const pipeNavDot = document.getElementById('pipe-nav-dot');
  const pipelinesViewEl = document.getElementById('pipelines-view');
  const pipelinesListEl = document.getElementById('pipelines-list');
  const pipeNewBtn = document.getElementById('pipe-new-btn');

  // Modal elements
  const pipeModal = document.getElementById('pipeline-modal');
  const pipeTicketEl = document.getElementById('pipe-ticket');
  const pipeRepoEl = document.getElementById('pipe-repo');
  const pipeRepoListEl = document.getElementById('pipe-repo-list');
  const pipeRepoBrowseBtn = document.getElementById('pipe-repo-browse');
  const pipeWorkerCliEl = document.getElementById('pipe-worker-cli');
  const pipeSupervisorCliEl = document.getElementById('pipe-supervisor-cli');
  const pipeOptIntegrationEl = document.getElementById('pipe-opt-integration');
  const pipeOptMrEl = document.getElementById('pipe-opt-mr');
  const pipeOptFreshEl = document.getElementById('pipe-opt-fresh');
  const pipeOptUpgradeEl = document.getElementById('pipe-opt-upgrade');
  const pipeVmNotesRow = document.getElementById('pipe-vm-notes-row');
  const pipeVmNotesEl = document.getElementById('pipe-vm-notes');
  const pipeBranchEl = document.getElementById('pipe-branch');
  const pipeWorktreeEl = document.getElementById('pipe-worktree');
  const pipeAutoApproveEl = document.getElementById('pipe-autoapprove');
  const pipeGatePlanEl = document.getElementById('pipe-gate-plan');
  const pipeGateMrEl = document.getElementById('pipe-gate-mr');
  const pipeGateVmEl = document.getElementById('pipe-gate-vm');
  const pipeModalError = document.getElementById('pipe-modal-error');
  const pipeCancelBtn = document.getElementById('pipe-cancel');
  const pipeStartBtn = document.getElementById('pipe-start');

  let currentView = 'terminals';
  let pipelines = [];
  // Runtime (in-memory only) per pipeline id
  const pipeRuntime = new Map(); // id -> { expanded, activeDrawerTab, selectedArtifact, bootedRoles: Set, pollTimer, expectedFile, lastMtimeMs, stableSince, checking, lastTargetKey, lastPrompt, permAlerted: Map }

  function pipePtyKey(pipeId, role) {
    return `pipe:${pipeId}:${role}`;
  }

  function getRuntime(pipeId) {
    if (!pipeRuntime.has(pipeId)) {
      pipeRuntime.set(pipeId, {
        expanded: false,
        activeDrawerTab: 'worker',
        selectedArtifact: null,
        bootedRoles: new Set(),
        pollTimer: null,
        expectedFile: null,
        lastMtimeMs: 0,
        stableSince: 0,
        checking: false,
        lastTargetKey: null,
        lastPrompt: null,
      });
    }
    return pipeRuntime.get(pipeId);
  }

  function savePipelines() {
    updateTopbarDot();
    return window.api.savePipelines(pipelines);
  }

  function escapeHtml(s) {
    return String(s || '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  function renderLinkifiedText(container, text) {
    container.textContent = '';
    const str = String(text || '');
    const urlRe = /(https?:\/\/[^\s<>"'`)\]]+)/gi;
    let lastIdx = 0;
    let m;
    while ((m = urlRe.exec(str)) !== null) {
      if (m.index > lastIdx) {
        container.appendChild(document.createTextNode(str.slice(lastIdx, m.index)));
      }
      const url = m[1].replace(/[.,;:!?]+$/, '');
      const trailing = m[1].slice(url.length);
      const a = document.createElement('a');
      a.className = 'pipe-io-link';
      a.textContent = url;
      a.title = `Open ${url}`;
      a.addEventListener('click', (e) => {
        e.preventDefault();
        window.api.openExternal(url);
      });
      container.appendChild(a);
      if (trailing) container.appendChild(document.createTextNode(trailing));
      lastIdx = m.index + m[1].length;
    }
    if (lastIdx < str.length) {
      container.appendChild(document.createTextNode(str.slice(lastIdx)));
    }
  }

  function extractTicketKey(raw) {
    const text = String(raw || '').trim();
    const keyMatch = text.match(/\b([A-Z][A-Z0-9]{1,12}-\d+)\b/);
    if (keyMatch) return keyMatch[1];
    const bugMatch = text.match(/(?:bug[_\s-]*id=|show_bug\.cgi\?id=|bug\s*#?)(\d{4,8})/i);
    if (bugMatch) return `BUG-${bugMatch[1]}`;
    return '';
  }

  function derivePipeTitle(raw) {
    const text = String(raw || '').trim();
    const key = extractTicketKey(text);
    const firstLine = text.split(/\r?\n/)[0].trim();
    if (key && /^https?:\/\//i.test(firstLine)) return key;
    if (key && firstLine.length > 60) return key;
    if (key && !firstLine.includes(key)) return `${key} · ${firstLine.slice(0, 50)}`;
    return firstLine.slice(0, 72) || 'Untitled Pipeline';
  }

  function deriveBranchName(raw, kind) {
    const key = extractTicketKey(raw);
    const customPrefix = (pipelineConfig && pipelineConfig.branchPrefix || '').trim().replace(/^\/+|\/+$/g, '');
    const prefix = customPrefix || (kind === 'feature' ? 'feat' : 'fix');
    if (key) return `${prefix}/${key.toLowerCase()}`;
    const slug = String(raw || 'task').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 28) || 'task';
    return `${prefix}/${slug}-${Date.now().toString().slice(-4)}`;
  }

  function pipeOpts(pipe) {
    if (pipe && pipe.options) return pipe.options;
    return {
      integrationTests: true,
      raiseMr: true,
      freshInstallTest: pipe && pipe.vmMode === 'deploy',
      upgradeTest: pipe && pipe.vmMode === 'upgrade',
    };
  }

  function nextStageAfter(pipe, stage) {
    const o = pipeOpts(pipe);
    const order = [];
    if (o.raiseMr) order.push('mr');
    if (o.freshInstallTest) order.push('fresh_vm');
    if (o.upgradeTest) order.push('upgrade_vm');
    if (stage === 'review') return order[0] || 'done';
    const idx = order.indexOf(stage);
    if (idx === -1) return 'done';
    return order[idx + 1] || 'done';
  }

  function stageListFor(pipe) {
    const o = pipeOpts(pipe);
    const list = [
      { id: 'plan', label: '1. Plan ↔ Review', role: 'worker', artifact: '01-plan.md' },
      { id: 'build', label: o.integrationTests ? '2. Build & Test' : '2. Build', role: 'worker', artifact: '02-build.md' },
      { id: 'review', label: '3. Code Review', role: 'supervisor', artifact: null },
    ];
    let n = 4;
    if (o.raiseMr) {
      list.push({ id: 'mr', label: `${n++}. Draft MR`, role: 'worker', artifact: '04-mr.md' });
    }
    list.push({ id: 'fresh_vm', label: `${n++}. Install Test`, role: 'worker', artifact: '05-fresh-install.md', playable: true });
    list.push({ id: 'upgrade_vm', label: `${n++}. Upgrade Test`, role: 'worker', artifact: '06-upgrade-test.md', playable: true });
    return list;
  }

  // ── View Switching ──
  function switchView(view) {
    currentView = view;
    const isPipes = view === 'pipelines';
    gridEl.classList.toggle('view-hidden', isPipes);
    pipelinesViewEl.classList.toggle('view-hidden', !isPipes);
    viewTerminalsBtn.classList.toggle('active', !isPipes);
    viewPipelinesBtn.classList.toggle('active', isPipes);

    requestAnimationFrame(() => {
      if (!isPipes) {
        for (const [, t] of terms) {
          if (t.pane && t.pane.offsetParent && t.pane.style.display !== 'none') {
            try { t.fitAddon.fit(); } catch (_) {}
          }
        }
      } else {
        fitExpandedPipeTerms();
      }
    });
  }

  function fitExpandedPipeTerms() {
    for (const pipe of pipelines) {
      const rt = pipeRuntime.get(pipe.id);
      if (!rt || !rt.expanded || rt.activeDrawerTab === 'artifacts') continue;
      const key = pipePtyKey(pipe.id, rt.activeDrawerTab);
      const t = terms.get(key);
      if (t && t.pane && t.pane.offsetParent) {
        try {
          t.fitAddon.fit();
          window.api.resize(key, t.term.cols, t.term.rows);
        } catch (_) {}
      }
    }
  }

  viewTerminalsBtn.addEventListener('click', () => switchView('terminals'));
  viewPipelinesBtn.addEventListener('click', () => switchView('pipelines'));
  window.addEventListener('keydown', (e) => {
    if ((e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey) {
      if (e.key === '1') { e.preventDefault(); switchView('terminals'); }
      if (e.key === '2') { e.preventDefault(); switchView('pipelines'); }
    }
  });

  function updateTopbarDot() {
    pipeNavDot.className = 'pipe-nav-dot';
    if (pipelines.some((p) => p.status === 'gate')) {
      pipeNavDot.classList.add('gate');
    } else if (pipelines.some((p) => p.status === 'running')) {
      pipeNavDot.classList.add('running');
    } else if (pipelines.some((p) => p.status === 'error')) {
      pipeNavDot.classList.add('error');
    } else if (pipelines.some((p) => p.status === 'done')) {
      pipeNavDot.classList.add('done');
    }
  }

  function notifyPipeline(title, body) {
    playDing();
    if (!document.hasFocus() && typeof Notification !== 'undefined' && Notification.permission === 'granted') {
      try {
        const n = new Notification(title, { body, silent: true });
        n.onclick = () => {
          window.focus();
          switchView('pipelines');
        };
      } catch (_) {}
    }
  }

  // ── Modal Logic ──
  let pipelineConfig = {};

  async function openPipelineModal() {
    pipeModalError.textContent = '';
    pipeRepoListEl.innerHTML = '';
    try {
      pipelineConfig = (await window.api.getPipelineConfig()) || {};
    } catch (_) {}
    const seen = new Set();
    let defaultRepo = pipelineConfig.defaultRepo || '';
    if (defaultRepo) {
      seen.add(defaultRepo);
      const opt = document.createElement('option');
      opt.value = defaultRepo;
      pipeRepoListEl.appendChild(opt);
    }
    for (const p of Object.values(state.projects || {})) {
      if (p && p.folder && !seen.has(p.folder)) {
        seen.add(p.folder);
        if (!defaultRepo) defaultRepo = p.folder;
        const opt = document.createElement('option');
        opt.value = p.folder;
        pipeRepoListEl.appendChild(opt);
      }
    }
    if (!pipeRepoEl.value && defaultRepo) pipeRepoEl.value = defaultRepo;
    if (pipeWorkerCliEl && pipelineConfig.workerCli) pipeWorkerCliEl.value = pipelineConfig.workerCli;
    if (pipeSupervisorCliEl && pipelineConfig.supervisorCli) pipeSupervisorCliEl.value = pipelineConfig.supervisorCli;
    syncVmNotesVisibility();
    pipeModal.classList.remove('hidden');
    setTimeout(() => pipeTicketEl.focus(), 30);
  }

  function syncVmNotesVisibility() {
    const needsVm = (pipeOptFreshEl && pipeOptFreshEl.checked) || (pipeOptUpgradeEl && pipeOptUpgradeEl.checked);
    pipeVmNotesRow.classList.toggle('hidden', !needsVm);
  }

  function closePipelineModal() {
    pipeModal.classList.add('hidden');
  }

  pipeNewBtn.addEventListener('click', openPipelineModal);
  pipeCancelBtn.addEventListener('click', closePipelineModal);
  pipeModal.addEventListener('mousedown', (e) => {
    if (e.target === pipeModal) closePipelineModal();
  });
  if (pipeOptFreshEl) pipeOptFreshEl.addEventListener('change', syncVmNotesVisibility);
  if (pipeOptUpgradeEl) pipeOptUpgradeEl.addEventListener('change', syncVmNotesVisibility);
  const pipeAdvToggle = document.getElementById('pipe-adv-toggle');
  const pipeAdvBox = document.getElementById('pipe-adv-box');
  if (pipeAdvToggle && pipeAdvBox) {
    pipeAdvToggle.addEventListener('click', () => {
      const open = pipeAdvBox.classList.toggle('hidden') === false;
      pipeAdvToggle.textContent = open
        ? '▾ Advanced options'
        : '▸ Advanced options (agy · autonomous · worktree)';
    });
  }
  pipeRepoBrowseBtn.addEventListener('click', async () => {
    const picked = await window.api.pickFolder(pipeRepoEl.value || undefined);
    if (picked) pipeRepoEl.value = picked;
  });

  pipeStartBtn.addEventListener('click', async () => {
    const ticket = pipeTicketEl.value.trim();
    const repoFolder = pipeRepoEl.value.trim();
    if (!ticket) {
      pipeModalError.textContent = 'Enter a Jira/Bugzilla URL, ticket key, or task description.';
      return;
    }
    if (!repoFolder) {
      pipeModalError.textContent = 'Select a repository folder.';
      return;
    }
    const activeRun = pipelines.find((p) => p.status === 'running');
    if (activeRun) {
      pipeModalError.textContent = `Pipeline "${activeRun.title}" is already running. Pause or stop it first (backlog queueing coming next).`;
      return;
    }

    const kind = 'bugfix';
    const workerCli = (pipeWorkerCliEl && pipeWorkerCliEl.value) || 'agy';
    const supervisorCli = (pipeSupervisorCliEl && pipeSupervisorCliEl.value) || 'agy --effort high';
    const options = {
      integrationTests: pipeOptIntegrationEl ? pipeOptIntegrationEl.checked : true,
      raiseMr: pipeOptMrEl ? pipeOptMrEl.checked : true,
      freshInstallTest: pipeOptFreshEl ? pipeOptFreshEl.checked : true,
      upgradeTest: pipeOptUpgradeEl ? pipeOptUpgradeEl.checked : true,
    };
    const vmNotes = pipeVmNotesEl.value.trim();
    const useWorktree = pipeWorktreeEl.checked;
    const autoApprove = pipeAutoApproveEl.checked;
    const branchName = pipeBranchEl.value.trim() || deriveBranchName(ticket, kind);
    const id = `p${Date.now().toString(36)}`;

    pipeStartBtn.disabled = true;
    pipeStartBtn.textContent = 'Preparing…';
    pipeModalError.textContent = '';

    window.api.setPipelineConfig({ defaultRepo: repoFolder, workerCli, supervisorCli });
    const prep = await window.api.preparePipelineWorktree({ id, repoFolder, branchName, useWorktree });
    pipeStartBtn.disabled = false;
    pipeStartBtn.textContent = 'Start';

    if (!prep || !prep.ok) {
      pipeModalError.textContent = (prep && prep.error) || 'Failed to prepare pipeline workspace.';
      return;
    }

    const pipe = {
      id,
      title: derivePipeTitle(ticket),
      ticket,
      repoFolder,
      cwd: prep.cwd,
      branch: prep.branch,
      isWorktree: !!prep.isWorktree,
      busDir: prep.busDir,
      kind,
      cli: workerCli,
      workerCli,
      supervisorCli,
      options,
      vmNotes,
      autoApprove,
      gates: {
        afterPlan: pipeGatePlanEl.checked,
        beforeMr: pipeGateMrEl.checked,
        beforeVm: pipeGateVmEl.checked,
      },
      status: 'running',
      stage: 'plan',
      stageStatus: { plan: 'active', build: 'pending', review: 'pending', mr: 'pending', fresh_vm: 'pending', upgrade_vm: 'pending' },
      reviewRound: 0,
      designRound: 0,
      maxReviewRounds: PIPE_MAX_REVIEW_ROUNDS,
      maxDesignRounds: PIPE_MAX_DESIGN_ROUNDS,
      statusMsg: 'Starting Analyze & Plan stage…',
      mrUrl: '',
      artifacts: [],
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };

    pipelines.unshift(pipe);
    const rt = getRuntime(pipe.id);
    rt.expanded = true;
    rt.activeDrawerTab = 'worker';
    await savePipelines();
    closePipelineModal();
    pipeTicketEl.value = '';
    pipeBranchEl.value = '';
    switchView('pipelines');
    renderPipelines();
    runCurrentStage(pipe);
  });

  // ── Live xterm Mounting inside a Pipeline Row ──
  async function ensurePipeTerm(pipe, role) {
    const key = pipePtyKey(pipe.id, role);
    const pane = document.querySelector(`.pipe-term-pane[data-pipe="${pipe.id}"][data-role="${role}"]`);
    if (terms.has(key)) {
      const existing = terms.get(key);
      if (pane && existing.pane !== pane) {
        pane.innerHTML = '';
        if (existing.term.element) {
          pane.appendChild(existing.term.element);
        } else {
          existing.term.open(pane);
        }
        existing.pane = pane;
        requestAnimationFrame(() => {
          try {
            existing.fitAddon.fit();
            existing.term.scrollToBottom();
            window.api.resize(key, existing.term.cols, existing.term.rows);
          } catch (_) {}
        });
      }
      return existing;
    }

    const term = new Terminal({
      cursorBlink: true,
      fontSize: 12.5,
      fontFamily: 'Menlo, Monaco, "SF Mono", monospace',
      scrollback: 10000,
      theme: {
        background: '#0a0c10',
        foreground: '#eef1f7',
        cursor: '#fb923c',
        selectionBackground: 'rgba(91, 140, 255, 0.32)',
      },
    });
    const fitAddon = new FitAddon.FitAddon();
    term.loadAddon(fitAddon);

    if (pane) {
      pane.innerHTML = '';
      term.open(pane);
      try { fitAddon.fit(); } catch (_) {}
    }

    const entry = { term, fitAddon, pane: pane || null, pipeId: pipe.id, role };
    terms.set(key, entry);

    term.onData((data) => window.api.write(key, data));
    term.onResize(({ cols, rows }) => window.api.resize(key, cols, rows));

    const cols = term.cols || 100;
    const rows = term.rows || 26;
    await window.api.spawn(key, cols, rows, pipe.cwd);
    return entry;
  }

  function shellSingleQuote(str) {
    return `'${String(str).replace(/'/g, `'\\''`)}'`;
  }

  async function ensurePipeAgentReady(pipe, role, initialPrompt) {
    const rt = getRuntime(pipe.id);
    const key = pipePtyKey(pipe.id, role);
    await ensurePipeTerm(pipe, role);
    if (rt.bootedRoles.has(role)) return { key, sentViaLaunch: false };

    rt.bootedRoles.add(role);
    const cliCmd = role === 'supervisor'
      ? (pipe.supervisorCli || pipe.cli || 'agy --effort high')
      : (pipe.workerCli || pipe.cli || 'agy');
    const isAgy = /^agy(\s|$)/.test(cliCmd.trim());
    const isClaude = /^claude(\s|$)/.test(cliCmd.trim());
    // Wait briefly for login shell prompt to settle before launching CLI
    await new Promise((r) => setTimeout(r, 900));
    ptyRecentText.delete(key);

    // For agy, pass `--new-project` + `-i` (--prompt-interactive):
    // guarantees Worker and Supervisor get separate conversations (no "Conversation already open" conflict),
    // zero TUI-boot race, immediately starts working, and stays interactive!
    if (isAgy && initialPrompt) {
      const extraFlag = /\s--new-project\b/.test(cliCmd) ? '' : ' --new-project';
      window.api.write(key, `${cliCmd.trim()}${extraFlag} -i ${shellSingleQuote(initialPrompt)}\r`);
      return { key, sentViaLaunch: true };
    }

    window.api.write(key, `${cliCmd.trim()}\r`);

    // Wait specifically for the CLI TUI to render (never match a bare shell >)
    const cliReadyCheck = (text) => {
      if (isClaude) {
        return /for shortcuts/i.test(text) || /bypass permissions/i.test(text) || /Try "/i.test(text);
      }
      return /for shortcuts/i.test(text) || /OpenAI Codex/i.test(text) || /model:/i.test(text);
    };

    const startedAt = Date.now();
    let seenReadyAt = 0;
    while (Date.now() - startedAt < 25000) {
      if (pipe.status !== 'running') return { key, sentViaLaunch: false };
      await new Promise((r) => setTimeout(r, 400));
      const recent = ptyRecentText.get(key) || '';
      const act = ptyActivity.get(key);
      if (!seenReadyAt && cliReadyCheck(recent)) {
        seenReadyAt = Date.now();
      }
      if (seenReadyAt && Date.now() - seenReadyAt >= 1200 && (!act || Date.now() - act.lastDataAt >= 700)) {
        break;
      }
    }
    return { key, sentViaLaunch: false };
  }

  async function getEnvNamesLine() {
    try {
      const env = await window.api.getEnv();
      const names = Object.entries(env || {})
        .filter(([, v]) => typeof v === 'string' && v.trim() !== '')
        .map(([k]) => `$${k}`);
      if (names.length > 0) {
        return `\nAvailable exported shell env vars (use directly, never ask for tokens/URLs): ${names.join(', ')}`;
      }
    } catch (_) {}
    return '';
  }

  function recordArtifact(pipe, filename) {
    if (!pipe.artifacts.includes(filename)) {
      pipe.artifacts.push(filename);
    }
  }

  // ── Prompt Builders for Each Stage ──
  async function buildStagePrompt(pipe, stage, subInfo = {}) {
    const p = await window.api.getPrompts();
    const envLine = await getEnvNamesLine();
    const bus = pipe.busDir;

    if (stage === 'plan') {
      const outFile = `${bus}/01-plan.md`;
      return [
        p.ticketPrompt || '',
        '',
        p.designPrompt || '',
        envLine,
        '',
        `=== PIPELINE STAGE 1: ANALYZE & PLAN ===`,
        `Ticket / Task: ${pipe.ticket}`,
        `Branch: ${pipe.branch}`,
        `Instructions:`,
        `1. Fetch the ticket/bug details (if a Jira/Confluence/Bugzilla key or URL is provided) using the exported env vars, and inspect the codebase to find the exact root cause and affected files.`,
        `2. Produce a clear, concrete fix/implementation plan: Root Cause, Files to Change, Exact Behavior/Design, Edge Cases & Upgrade/Backward-Compat impact, and Verification/Test Plan.`,
        `3. Do NOT edit repo code in this stage — read-only analysis and planning only.`,
        `4. Write the complete plan to \`${outFile}\`.`,
        `5. End \`${outFile}\` with a final line: \`STATUS: READY\`.`,
      ].join('\n');
    }

    if (stage === 'design_review') {
      const round = subInfo.round || 1;
      const inFile = round === 1 ? `${bus}/01-plan.md` : `${bus}/01-plan-r${round}.md`;
      const outFile = `${bus}/01-plan-review-r${round}.md`;
      return [
        p.designReviewPrompt || p.reviewPrompt || '',
        envLine,
        '',
        `=== PIPELINE STAGE 1B: DESIGN REVIEW (Round ${round}/${pipe.maxDesignRounds}) ===`,
        `Read \`${inFile}\` and cross-check it against the repo (read-only, do NOT edit code).`,
        `Verify root cause, repo consistency, security, scale, failure modes, and upgrade compatibility.`,
        `Write your findings to \`${outFile}\`.`,
        `Start the VERY FIRST LINE of \`${outFile}\` with \`STATUS: CONVERGED\` if the plan is solid and ready to build, \`STATUS: NEEDS_WORK\` if concrete changes are needed, or \`NEEDS HUMAN CALL\` if deadlocked.`,
      ].join('\n');
    }

    if (stage === 'design_revise') {
      const round = subInfo.round || 1;
      const revFile = `${bus}/01-plan-review-r${round}.md`;
      const outFile = `${bus}/01-plan-r${round + 1}.md`;
      return [
        `Read the design review in \`${revFile}\`. Update the plan to address all valid concerns (keep it concrete, read-only — do NOT edit repo code).`,
        `Write the updated plan to BOTH \`${outFile}\` and \`${bus}/01-plan.md\`, ending with \`STATUS: READY\`.`,
      ].join('\n');
    }

    if (stage === 'build') {
      const outFile = `${bus}/02-build.md`;
      const o = pipeOpts(pipe);
      const testStep = o.integrationTests
        ? `4. Add/update and run BOTH **unit tests** and **integration tests**, PLUS static analysis (\`shellcheck\` on any modified \`.sh\` scripts to catch unbound vars like SC2154, and repo linters like \`go vet\` / \`eslint\` / \`ruff\` as applicable) and service build. Test every real state combination (null/missing, present+false, present+true) — not just the happy path — and fix any failures until green.`
        : `4. Run relevant unit tests, static analysis (\`shellcheck\` on any modified \`.sh\` scripts, plus repo linters), and service build, fixing any failures until green.`;
      return [
        p.buildPrompt || '',
        envLine,
        '',
        `=== PIPELINE STAGE 2: BUILD & TEST ===`,
        `The Supervisor has reviewed and signed off on the agreed plan.`,
        `1. Read the converged plan at \`${bus}/01-plan.md\`.`,
        `2. Verify you are on feature branch \`${pipe.branch}\` (never commit to main/master). Sync with latest \`origin/main\` (\`git fetch origin && git merge origin/main\`) BEFORE finishing so Supervisor reviews the exact final merged tree.`,
        `3. Implement the plan cleanly in this repo.`,
        testStep,
        `5. Commit your changes cleanly on \`${pipe.branch}\` (do NOT push yet).`,
        `6. Write a concise summary (files changed, commits, unit + integration test & build results) to \`${outFile}\`, ending with \`STATUS: READY\`.`,
      ].join('\n');
    }

    if (stage === 'review_check') {
      const round = subInfo.round || 1;
      const revPrefix = pipe.postTestNextStage ? '07-post-review' : '03-review';
      const fixPrefix = pipe.postTestNextStage ? '07-post-fix' : '03-fix';
      const outFile = `${bus}/${revPrefix}-r${round}.md`;
      const prevFix = round > 1 ? ` and previous fixes in \`${bus}/${fixPrefix}-r${round - 1}.md\`` : '';
      const testArtifacts = (pipe.artifacts || []).filter((f) => f === '05-fresh-install.md' || f === '06-upgrade-test.md');
      const testClause = testArtifacts.length > 0
        ? ` Also review the test verification report(s) (${testArtifacts.map((f) => `\`${bus}/${f}\``).join(', ')}) and any new fix commits pushed during testing — verify the tests actually proved the fix and no issues were masked.`
        : '';
      return [
        p.reviewPrompt || '',
        '',
        p.superReviewPrompt || '',
        envLine,
        '',
        `=== PIPELINE STAGE 3: CODE REVIEW (Round ${round}/${pipe.maxReviewRounds}) ===`,
        `Branch \`${pipe.branch}\` is already checked out here — do NOT stop to ask for a branch name or MR link; review directly.`,
        `Read \`${bus}/01-plan.md\`, \`${bus}/02-build.md\`${prevFix}, and inspect \`git diff origin/main...HEAD\` (or \`git diff main...HEAD\`).${testClause}`,
        `Do NOT edit any repo files — read-only review only.`,
        `Check every rule: correctness, consistency, breaking changes, races, security, multi-version upgrade compatibility, \`set -u\` unbound variables (run \`shellcheck\` on modified \`.sh\` files!), tests, and OpenAPI drift.`,
        `Cross-file producer→consumer check: for every JSON/config/API field written by one file and read by another, trace ALL real states (absent/null, present+false/empty, present+true) across the file boundary and verify both consumer code and tests cover every state.`,
        `Write ONLY real, verified, high-signal issues (or confirm clean) to \`${outFile}\`.`,
        `Start the VERY FIRST LINE of \`${outFile}\` with:`,
        `- \`STATUS: CONVERGED\` if there are zero blocking issues and the branch is ready for MR`,
        `- \`STATUS: NEEDS_WORK\` if real issues must be fixed`,
        `- \`NEEDS HUMAN CALL\` if there is an unresolvable design/tradeoff deadlock`,
      ].join('\n');
    }

    if (stage === 'review_fix') {
      const round = subInfo.round || 1;
      const revPrefix = pipe.postTestNextStage ? '07-post-review' : '03-review';
      const fixPrefix = pipe.postTestNextStage ? '07-post-fix' : '03-fix';
      const revFile = `${bus}/${revPrefix}-r${round}.md`;
      const outFile = `${bus}/${fixPrefix}-r${round}.md`;
      return [
        `=== PIPELINE STAGE 3: ADDRESS REVIEW (Round ${round}/${pipe.maxReviewRounds}) ===`,
        `Read \`${revFile}\`. Fix every real issue cleanly in code, re-run affected unit/integration tests and \`shellcheck\`, and commit your fixes on \`${pipe.branch}\`${pipe.mrUrl ? ' (and push to origin so the MR is updated)' : ''}.`,
        `If any review item is demonstrably a false positive, explain why with exact file:line proof.`,
        `Write a concise point-by-point response + test results to \`${outFile}\`, ending with \`STATUS: FIXED\`.`,
      ].join('\n');
    }

    if (stage === 'mr') {
      const outFile = `${bus}/04-mr.md`;
      return [
        p.mrDescPrompt || '',
        '',
        p.shipPrompt || '',
        envLine,
        '',
        `=== PIPELINE STAGE 4: PUSH & OPEN DRAFT MR ===`,
        `1. Check if \`origin/main\` moved since review (\`git fetch origin\`). Only merge if needed — and if any files change from a merge, re-run static analysis (\`shellcheck\` on modified \`.sh\` files + repo linters) and ALL unit/integration tests on the merged tree before pushing! NEVER force-push to main and NEVER push directly to main.`,
        `2. Push branch \`${pipe.branch}\` to origin.`,
        `3. Create (or update if one already exists for this branch) a **Draft** GitLab Merge Request using \`$GITLAB_BASE_URL\` and \`$GITLAB_TOKEN\` with a crisp MR description referencing the ticket (${pipe.title}).`,
        `4. Write the MR details to \`${outFile}\` with a line formatted exactly as \`MR_URL: https://...\` and a final line \`STATUS: READY\`.`,
      ].join('\n');
    }

    if (stage === 'fresh_vm') {
      const outFile = `${bus}/05-fresh-install.md`;
      return [
        p.testPrompt || '',
        '',
        p.deployPrompt || '',
        envLine,
        '',
        `=== PIPELINE STAGE: FRESH INSTALL TEST (FULL OWNERSHIP) ===`,
        `Your job is to get a full **Fresh Install Test** to PASS end-to-end for this MR/branch (\`${pipe.branch}\`):`,
        `1. First check \`git status\`: if there are valid uncommitted local fixes on \`${pipe.branch}\`, run local tests/\`shellcheck\`, commit, and push them so CI tests the latest code.`,
        `2. Inspect \`.gitlab-ci.yml\` and the MR's GitLab pipeline using \`$GITLAB_BASE_URL\` and \`$GITLAB_TOKEN\` to identify ALL prerequisite CI build/deploy jobs needed for a fresh install (e.g. \`build-qcow2\`, OpenStack upload/deploy jobs, etc.).`,
        `3. Trigger any required manual prerequisite jobs via the GitLab Jobs API (\`POST /api/v4/projects/:id/jobs/:job_id/play\`) if they are not already running or succeeded, and poll until they complete.`,
        `4. **LIVE ON-VM TESTING (do NOT stop at a green CI job!)**: Extract the deployed VM IP/access from the CI deploy job logs (or OpenStack \`$OS_*\` / configured VM), SSH into that live VM, and run **change-specific verification tests** tailored to \`${pipe.branch}\` and the ticket (${pipe.title}): verify pod/service health (\`kubectl get pods -A\`, zero CrashLoopBackOff, clean logs), verify the exact behavior changed by our diff on the live system (packages/configs/APIs/modules/DB/services as relevant), and check for any regressions or errors.`,
        `5. **TAKE OWNERSHIP ON FAILURE (up to 3 fix-and-retest cycles)**: If ANY CI job (like \`build-qcow2\`, upload, deploy) OR any live on-VM check fails, inspect the exact failure logs. If the failure is caused by our branch's changes (or a solvable repo/config issue), **DO NOT just report FAIL and stop** — fix the root cause cleanly in code, run local tests + \`shellcheck\`, commit & push to \`${pipe.branch}\`, wait for the new MR pipeline, re-trigger prerequisites, and re-test on the VM until green! Only stop with \`STATUS: FAIL\` after 3 fix attempts or if blocked by a genuine external infra/permissions issue you cannot solve in code.`,
        pipe.mrUrl ? `MR URL: ${pipe.mrUrl}` : (pipeOpts(pipe).raiseMr ? `See \`${bus}/04-mr.md\` for the MR URL.` : ''),
        pipe.vmNotes ? `Target VM / Notes: ${pipe.vmNotes}` : '',
        `6. Write the full verification report (prerequisite CI job URLs & statuses, any fixes pushed, VM IP, **actual on-VM commands run & their outputs**, pod & change-specific test results) to \`${outFile}\`.`,
        `7. If you committed/pushed ANY code fixes during this stage, include a line \`FIXES_PUSHED: true\` so Supervisor automatically reviews your fix commits.`,
        `8. End \`${outFile}\` with \`STATUS: PASS\` if fresh install testing succeeded, or \`STATUS: FAIL\` with exact failure logs/details.`,
      ].filter(Boolean).join('\n');
    }

    if (stage === 'upgrade_vm') {
      const outFile = `${bus}/06-upgrade-test.md`;
      return [
        p.testPrompt || '',
        '',
        p.deployPrompt || '',
        envLine,
        '',
        `=== PIPELINE STAGE: UPGRADE TEST (FULL OWNERSHIP) ===`,
        `Your job is to get a full **Upgrade Test** to PASS end-to-end for this MR/branch (\`${pipe.branch}\`):`,
        `1. First check \`git status\`: if there are valid uncommitted local fixes on \`${pipe.branch}\`, run local tests/\`shellcheck\`, commit, and push them so CI tests the latest code.`,
        `2. Inspect \`.gitlab-ci.yml\` and the MR's GitLab pipeline using \`$GITLAB_BASE_URL\` and \`$GITLAB_TOKEN\` to identify ALL prerequisite CI build/upload/deploy jobs needed for an upgrade test (e.g. \`build-upgrade-bundle\`, \`upload-to-openstack-upgrade\`, upgrade bootstrap/deploy jobs, etc.).`,
        `3. Trigger any required manual prerequisite jobs in dependency order via the GitLab Jobs API (\`POST /api/v4/projects/:id/jobs/:job_id/play\`) if they are not already running or succeeded, and poll until they complete.`,
        `4. **LIVE ON-VM TESTING (do NOT stop at a green CI job!)**: Extract the upgraded VM IP/access from the CI upgrade job logs (or OpenStack \`$OS_*\` / configured VM), SSH into that live upgraded VM, and run **change-specific verification tests** tailored to \`${pipe.branch}\` and the ticket (${pipe.title}): verify upgrade logs/phases completed cleanly, check \`kubectl get pods -A\` (all Running/Ready, zero CrashLoopBackOff) and service logs, verify the exact post-upgrade state changed by our diff (migrated packages/configs/APIs/modules/data), and verify no regressions.`,
        `5. **TAKE OWNERSHIP ON FAILURE (up to 3 fix-and-retest cycles)**: If ANY CI job (like \`build-upgrade-bundle\`, upload, deploy) OR any live on-VM check fails, inspect the exact failure logs. If the failure is caused by our branch's changes (or a solvable repo/config issue), **DO NOT just report FAIL and stop** — fix the root cause cleanly in code, run local tests + \`shellcheck\`, commit & push to \`${pipe.branch}\`, wait for the new MR pipeline, re-trigger prerequisites, and re-test on the VM until green! Only stop with \`STATUS: FAIL\` after 3 fix attempts or if blocked by a genuine external infra/permissions issue you cannot solve in code.`,
        pipe.mrUrl ? `MR URL: ${pipe.mrUrl}` : (pipeOpts(pipe).raiseMr ? `See \`${bus}/04-mr.md\` for the MR URL.` : ''),
        pipe.vmNotes ? `Target VM / Notes: ${pipe.vmNotes}` : '',
        `6. Write the full upgrade verification report (prerequisite CI job URLs & statuses, any fixes pushed, VM IP, **actual on-VM commands run & their outputs**, upgrade & change-specific test results) to \`${outFile}\`.`,
        `7. If you committed/pushed ANY code fixes during this stage, include a line \`FIXES_PUSHED: true\` so Supervisor automatically reviews your fix commits.`,
        `8. End \`${outFile}\` with \`STATUS: PASS\` if the upgrade test succeeded, or \`STATUS: FAIL\` with exact failure logs/details.`,
      ].filter(Boolean).join('\n');
    }

    return '';
  }

  // ── Pipeline Runner / State Machine ──
  function clearPipePoll(pipeId) {
    const rt = pipeRuntime.get(pipeId);
    if (rt && rt.pollTimer) {
      clearInterval(rt.pollTimer);
      rt.pollTimer = null;
    }
  }

  async function dispatchToRole(pipe, role, expectedFile, promptText, statusMsg) {
    const rt = getRuntime(pipe.id);
    clearPipePoll(pipe.id);

    pipe.status = 'running';
    pipe.statusMsg = statusMsg;
    pipe.updatedAt = Date.now();
    rt.activeDrawerTab = role;
    rt.expectedFile = expectedFile;
    rt.dispatchedAt = Date.now();
    rt.lastMtimeMs = 0;
    rt.stableSince = 0;
    rt.checking = false;
    await savePipelines();
    renderPipelines();

    // Write full stage prompt to a file in busDir and send a short 1-line command
    // so agy/claude/codex never drop or truncate long bracketed pastes
    const promptFile = `prompt-${expectedFile}`;
    const wp = await window.api.writePipelinePrompt(pipe.busDir, promptFile, promptText);
    const shortCmd = (wp && wp.ok && wp.path)
      ? `Read ${wp.path} and execute every instruction in it completely.`
      : promptText;

    const { key, sentViaLaunch } = await ensurePipeAgentReady(pipe, role, shortCmd);
    if (pipe.status !== 'running') return;

    rt.lastTargetKey = key;
    rt.lastPrompt = shortCmd;
    if (!sentViaLaunch) {
      const sentAt = Date.now();
      pasteAndSubmit(key, shortCmd, { focus: false, plain: true });

      // Safety check: if CLI didn't react within 4.5s (still idle at prompt), re-send once
      setTimeout(() => {
        if (pipe.status !== 'running' || rt.expectedFile !== expectedFile) return;
        const act = ptyActivity.get(key);
        if (!act || act.lastDataAt < sentAt + 1200) {
          pasteAndSubmit(key, shortCmd, { focus: false, plain: true });
        }
      }, 4500);
    }

    rt.pollTimer = setInterval(() => pollPipelineTurn(pipe.id), PIPE_POLL_MS);
  }

  // ── GitLab CI Jobs Sync, Play & Stage Runner ──
  const CI_POLL_MS = 15000;

  function clearCiPoll(pipeId) {
    const rt = pipeRuntime.get(pipeId);
    if (rt && rt.ciPollTimer) {
      clearTimeout(rt.ciPollTimer);
      rt.ciPollTimer = null;
    }
  }

  async function syncGitlabJobs(pipe, { autoAdvance = false } = {}) {
    if (!pipe || !pipe.mrUrl) return null;
    const rt = getRuntime(pipe.id);
    if (rt.ciLoading) return rt.ci;
    rt.ciLoading = true;
    try {
      const res = await window.api.getGitlabMrJobs(pipe.mrUrl);
      if (res && res.ok) {
        const prevRunning = new Set(((rt.ci && rt.ci.jobs) || []).filter((j) => j.status === 'running' || j.status === 'pending').map((j) => j.id));
        rt.ci = { pipeline: res.pipeline, jobs: res.jobs || [], error: '', syncedAt: Date.now() };
        const finishedNow = (rt.ci.jobs || []).some((j) => prevRunning.has(j.id) && (j.status === 'success' || j.status === 'failed'));
        if (finishedNow && !autoAdvance) {
          playDing();
        }
      } else {
        rt.ci = { ...(rt.ci || { pipeline: null, jobs: [] }), error: (res && res.error) || 'Failed to load GitLab CI jobs' };
      }
    } catch (err) {
      rt.ci = { ...(rt.ci || { pipeline: null, jobs: [] }), error: err.message };
    } finally {
      rt.ciLoading = false;
    }

    renderPipelines();

    // Schedule next poll if any job is active or stage is waiting on CI
    clearCiPoll(pipe.id);
    const activeJobs = ((rt.ci && rt.ci.jobs) || []).some((j) => j.status === 'running' || j.status === 'pending' || j.status === 'created');
    if (autoAdvance && pipe.status === 'running' && (pipe.stage === 'fresh_vm' || pipe.stage === 'upgrade_vm')) {
      await evaluateCiStageProgress(pipe);
    } else if (activeJobs) {
      rt.ciPollTimer = setTimeout(() => syncGitlabJobs(pipe, { autoAdvance: false }), CI_POLL_MS);
    }
    return rt.ci;
  }

  async function playCiJob(pipe, job) {
    if (!pipe || !pipe.mrUrl || !job) return;
    const res = await window.api.playGitlabJob(pipe.mrUrl, job.id);
    if (!res || !res.ok) {
      pipe.statusMsg = `Failed to play ${job.name}: ${(res && res.error) || 'error'}`;
      renderPipelines();
      return;
    }
    pipe.statusMsg = `Triggered GitLab CI job: ${job.name}`;
    await syncGitlabJobs(pipe, { autoAdvance: pipe.status === 'running' && (pipe.stage === 'fresh_vm' || pipe.stage === 'upgrade_vm') });
  }

  async function retryCiJob(pipe, job) {
    if (!pipe || !pipe.mrUrl || !job) return;
    const res = await window.api.retryGitlabJob(pipe.mrUrl, job.id);
    if (!res || !res.ok) {
      pipe.statusMsg = `Failed to retry ${job.name}: ${(res && res.error) || 'error'}`;
      renderPipelines();
      return;
    }
    pipe.statusMsg = `Retried GitLab CI job: ${job.name}`;
    await syncGitlabJobs(pipe, { autoAdvance: pipe.status === 'running' && (pipe.stage === 'fresh_vm' || pipe.stage === 'upgrade_vm') });
  }

  function matchCiJobsForStage(jobs, stage) {
    const list = Array.isArray(jobs) ? jobs : [];
    if (stage === 'fresh_vm') {
      const qcow = list.filter((j) => /qcow2/i.test(j.name));
      if (qcow.length > 0) return qcow;
      return list.filter((j) => /fresh.?install/i.test(j.name));
    }
    if (stage === 'upgrade_vm') {
      return list.filter((j) => /upgrade/i.test(j.name));
    }
    return [];
  }

  async function runGitlabCiStage(pipe, stage) {
    const rt = getRuntime(pipe.id);
    const label = stage === 'upgrade_vm' ? 'Upgrade Test' : 'Fresh Install (qcow2)';
    pipe.stageStatus[stage] = 'active';
    pipe.status = 'running';
    pipe.statusMsg = `Checking GitLab CI pipeline for ${label} job…`;
    rt.ciStageAttempts = 0;
    rt.ciTriggeredIds = new Set();
    savePipelines();
    renderPipelines();

    await syncGitlabJobs(pipe, { autoAdvance: true });
  }

  async function evaluateCiStageProgress(pipe) {
    const rt = getRuntime(pipe.id);
    const stage = pipe.stage;
    if (pipe.status !== 'running' || (stage !== 'fresh_vm' && stage !== 'upgrade_vm')) return;
    const label = stage === 'upgrade_vm' ? 'Upgrade Test' : 'Fresh Install (qcow2)';
    const jobs = (rt.ci && rt.ci.jobs) || [];
    const matched = matchCiJobsForStage(jobs, stage);

    if (matched.length === 0) {
      rt.ciStageAttempts = (rt.ciStageAttempts || 0) + 1;
      if (rt.ciStageAttempts <= 12) {
        pipe.statusMsg = `Waiting for GitLab CI pipeline jobs (${label})…`;
        renderPipelines();
        rt.ciPollTimer = setTimeout(() => syncGitlabJobs(pipe, { autoAdvance: true }), 10000);
        return;
      }
      pauseAtGate(pipe, stage, stage, `No matching GitLab CI job found for ${label}. Trigger manually below or click Approve to continue.`);
      return;
    }

    // Play any manual matched jobs automatically
    const toPlay = matched.filter((j) => j.status === 'manual' && !(rt.ciTriggeredIds && rt.ciTriggeredIds.has(j.id)));
    if (toPlay.length > 0) {
      if (!rt.ciTriggeredIds) rt.ciTriggeredIds = new Set();
      for (const j of toPlay) {
        rt.ciTriggeredIds.add(j.id);
        await window.api.playGitlabJob(pipe.mrUrl, j.id);
      }
      pipe.statusMsg = `Triggered GitLab CI ${label}: ${toPlay.map((j) => j.name).join(', ')} (syncing status…)`;
      renderPipelines();
      rt.ciPollTimer = setTimeout(() => syncGitlabJobs(pipe, { autoAdvance: true }), CI_POLL_MS);
      return;
    }

    const failed = matched.filter((j) => j.status === 'failed' || j.status === 'canceled');
    const inFlight = matched.filter((j) => j.status === 'running' || j.status === 'pending' || j.status === 'created');
    const succeeded = matched.filter((j) => j.status === 'success');

    if (inFlight.length > 0) {
      pipe.statusMsg = `GitLab CI ${label} running: ${inFlight.map((j) => `${j.name} (${j.status})`).join(', ')}`;
      renderPipelines();
      rt.ciPollTimer = setTimeout(() => syncGitlabJobs(pipe, { autoAdvance: true }), CI_POLL_MS);
      return;
    }

    if (failed.length > 0) {
      pauseAtGate(pipe, stage, stage, `GitLab CI ${label} failed: ${failed.map((j) => j.name).join(', ')}. Click job to view log or Retry.`);
      return;
    }

    if (succeeded.length > 0) {
      pipe.stageStatus[stage] = 'done';
      const nextStage = nextStageAfter(pipe, stage);
      if (nextStage === 'done') {
        pipe.stage = 'done';
        pipe.status = 'done';
        pipe.statusMsg = `Pipeline complete — Draft MR & GitLab CI (${label}) passed!`;
        pipe.updatedAt = Date.now();
        savePipelines();
        renderPipelines();
        notifyPipeline('Pipeline complete', `${pipe.title} — ${label} passed on GitLab CI!`);
      } else {
        pipe.stage = nextStage;
        savePipelines();
        await runCurrentStage(pipe);
      }
    }
  }

  async function runCurrentStage(pipe) {
    if (pipe.status !== 'running') return;

    if (pipe.stage === 'plan') {
      pipe.stageStatus.plan = 'active';
      const prompt = await buildStagePrompt(pipe, 'plan');
      await dispatchToRole(pipe, 'worker', '01-plan.md', prompt, 'Worker analyzing ticket & writing 01-plan.md…');
      return;
    }

    if (pipe.stage === 'design_review') {
      pipe.stageStatus.plan = 'active';
      pipe.designRound = (pipe.designRound || 0) + 1;
      const prompt = await buildStagePrompt(pipe, 'design_review', { round: pipe.designRound });
      await dispatchToRole(pipe, 'supervisor', `01-plan-review-r${pipe.designRound}.md`, prompt, `Supervisor reviewing plan (round ${pipe.designRound}/${pipe.maxDesignRounds})…`);
      return;
    }

    if (pipe.stage === 'design_revise') {
      pipe.stageStatus.plan = 'active';
      const prompt = await buildStagePrompt(pipe, 'design_revise', { round: pipe.designRound });
      await dispatchToRole(pipe, 'worker', `01-plan-r${pipe.designRound + 1}.md`, prompt, `Worker revising plan after review round ${pipe.designRound}…`);
      return;
    }

    if (pipe.stage === 'build') {
      pipe.stageStatus.build = 'active';
      const prompt = await buildStagePrompt(pipe, 'build');
      await dispatchToRole(pipe, 'worker', '02-build.md', prompt, 'Worker implementing plan & running local tests…');
      return;
    }

    if (pipe.stage === 'review') {
      pipe.stageStatus.review = 'active';
      pipe.reviewRound = (pipe.reviewRound || 0) + 1;
      const revPrefix = pipe.postTestNextStage ? '07-post-review' : '03-review';
      const prompt = await buildStagePrompt(pipe, 'review_check', { round: pipe.reviewRound });
      await dispatchToRole(pipe, 'supervisor', `${revPrefix}-r${pipe.reviewRound}.md`, prompt, `Supervisor reviewing ${pipe.postTestNextStage ? 'post-test changes' : 'diff'} (round ${pipe.reviewRound}/${pipe.maxReviewRounds})…`);
      return;
    }

    if (pipe.stage === 'review_fix') {
      pipe.stageStatus.review = 'active';
      const fixPrefix = pipe.postTestNextStage ? '07-post-fix' : '03-fix';
      const prompt = await buildStagePrompt(pipe, 'review_fix', { round: pipe.reviewRound });
      await dispatchToRole(pipe, 'worker', `${fixPrefix}-r${pipe.reviewRound}.md`, prompt, `Worker addressing review round ${pipe.reviewRound} findings…`);
      return;
    }

    if (pipe.stage === 'mr') {
      pipe.stageStatus.mr = 'active';
      const prompt = await buildStagePrompt(pipe, 'mr');
      await dispatchToRole(pipe, 'worker', '04-mr.md', prompt, 'Worker pushing branch & opening Draft MR…');
      return;
    }

    if (pipe.stage === 'fresh_vm') {
      pipe.stageStatus.fresh_vm = 'active';
      const prompt = await buildStagePrompt(pipe, 'fresh_vm');
      await dispatchToRole(pipe, 'worker', '05-fresh-install.md', prompt, 'Worker running Fresh Install Test (identifying prereq CI jobs & testing)…');
      return;
    }

    if (pipe.stage === 'upgrade_vm') {
      pipe.stageStatus.upgrade_vm = 'active';
      const prompt = await buildStagePrompt(pipe, 'upgrade_vm');
      await dispatchToRole(pipe, 'worker', '06-upgrade-test.md', prompt, 'Worker running Upgrade Test (identifying prereq CI jobs & testing)…');
    }
  }

  async function pollPipelineTurn(pipeId) {
    const pipe = pipelines.find((p) => p.id === pipeId);
    const rt = pipeRuntime.get(pipeId);
    if (!pipe || !rt || pipe.status !== 'running' || rt.checking) return;

    // Parallel Install + Upgrade tests mode
    if (rt.parallelTests && rt.parallelTests.size > 0) {
      rt.checking = true;
      try {
        const now = Date.now();
        for (const [stId, track] of Array.from(rt.parallelTests.entries())) {
          const res = await window.api.checkBusTurn(pipe.busDir, track.expectedFile);
          if (!res || !res.exists) continue;
          if (track.dispatchedAt && res.mtimeMs <= track.dispatchedAt) continue;
          if (res.mtimeMs !== track.lastMtimeMs) {
            track.lastMtimeMs = res.mtimeMs;
            track.stableSince = now;
            continue;
          }
          if (now - track.stableSince < PIPE_STABLE_MS) continue;

          rt.parallelTests.delete(stId);
          recordArtifact(pipe, track.expectedFile);
          const upper = (res.content || '').toUpperCase();
          if (upper.includes('STATUS: FAIL')) {
            pipe.stageStatus[stId] = 'gate';
            rt.parallelHadFail = true;
            rt.parallelFailStage = stId;
            rt.parallelFailFile = track.expectedFile;
          } else {
            pipe.stageStatus[stId] = 'done';
          }
          savePipelines();
          renderPipelines();
        }

        if (rt.parallelTests.size === 0) {
          clearPipePoll(pipeId);
          if (rt.parallelHadFail) {
            const stKey = rt.parallelFailStage;
            const label = stKey === 'upgrade_vm' ? 'Upgrade Test' : 'Fresh Install Test';
            rt.parallelHadFail = false;
            pauseAtGate(pipe, stKey, stKey, `${label} reported FAIL (see ${rt.parallelFailFile}). Fix & Retry Stage.`);
          } else {
            // Both parallel tests passed — route to Supervisor Review
            pipe.postTestNextStage = 'done';
            pipe.stage = 'review';
            pipe.reviewRound = 0;
            pipe.stageStatus.review = 'active';
            savePipelines();
            await runCurrentStage(pipe);
          }
        }
      } finally {
        rt.checking = false;
      }
      return;
    }

    if (!rt.expectedFile) return;

    rt.checking = true;
    try {
      const res = await window.api.checkBusTurn(pipe.busDir, rt.expectedFile);
      if (!res || !res.exists) return;
      // Ignore stale artifact files written before this stage/retry was dispatched
      if (rt.dispatchedAt && res.mtimeMs <= rt.dispatchedAt) return;

      const now = Date.now();
      if (res.mtimeMs !== rt.lastMtimeMs) {
        rt.lastMtimeMs = res.mtimeMs;
        rt.stableSince = now;
        return;
      }
      if (now - rt.stableSince < PIPE_STABLE_MS) return;

      const file = rt.expectedFile;
      const content = res.content || '';
      clearPipePoll(pipeId);
      rt.expectedFile = null;
      recordArtifact(pipe, file);
      await handleStageComplete(pipe, file, content);
    } finally {
      rt.checking = false;
    }
  }

  function pauseAtGate(pipe, nextStage, stageKeyForPill, message) {
    clearPipePoll(pipe.id);
    pipe.status = 'gate';
    pipe.nextStageAfterGate = nextStage;
    if (stageKeyForPill) pipe.stageStatus[stageKeyForPill] = 'gate';
    pipe.statusMsg = message;
    pipe.updatedAt = Date.now();
    savePipelines();
    renderPipelines();
    notifyPipeline('Pipeline needs approval', `${pipe.title}: ${message}`);
  }

  async function handleStageComplete(pipe, file, content) {
    const upper = content.toUpperCase();
    const firstLines = content.split(/\r?\n/).slice(0, 6).join('\n').toUpperCase();

    if (pipe.stage === 'plan') {
      // Always send the Worker's plan to Supervisor for independent review & convergence
      pipe.stage = 'design_review';
      pipe.designRound = 0;
      savePipelines();
      await runCurrentStage(pipe);
      return;
    }

    if (pipe.stage === 'design_review') {
      if (firstLines.includes('NEEDS HUMAN CALL')) {
        pauseAtGate(pipe, 'build', 'plan', `Design review hit NEEDS HUMAN CALL (${file}). Resolve & click Approve.`);
        return;
      }
      if (firstLines.includes('STATUS: CONVERGED') || pipe.designRound >= pipe.maxDesignRounds) {
        pipe.stageStatus.plan = 'done';
        if (pipe.gates.afterPlan) {
          pauseAtGate(pipe, 'build', 'plan', 'Design converged. Review 01-plan.md & click Approve to start Build.');
        } else {
          pipe.stage = 'build';
          savePipelines();
          await runCurrentStage(pipe);
        }
      } else {
        pipe.stage = 'design_revise';
        savePipelines();
        await runCurrentStage(pipe);
      }
      return;
    }

    if (pipe.stage === 'design_revise') {
      pipe.stage = 'design_review';
      savePipelines();
      await runCurrentStage(pipe);
      return;
    }

    if (pipe.stage === 'build') {
      pipe.stageStatus.build = 'done';
      pipe.stage = 'review';
      pipe.reviewRound = 0;
      savePipelines();
      await runCurrentStage(pipe);
      return;
    }

    if (pipe.stage === 'review') {
      const nextAfterReview = pipe.postTestNextStage || nextStageAfter(pipe, 'review');
      if (firstLines.includes('NEEDS HUMAN CALL')) {
        pauseAtGate(pipe, nextAfterReview, 'review', `Review hit NEEDS HUMAN CALL (${file}). Check & click Approve to proceed.`);
        return;
      }
      if (firstLines.includes('STATUS: CONVERGED')) {
        pipe.stageStatus.review = 'done';
        pipe.postTestNextStage = null;
        if (nextAfterReview === 'done') {
          pipe.stage = 'done';
          pipe.status = 'done';
          pipe.statusMsg = pipe.mrUrl ? `Pipeline complete — verified & Supervisor-reviewed (${pipe.mrUrl})` : 'Pipeline complete — Plan, Build, Tests & Supervisor Review converged!';
          pipe.updatedAt = Date.now();
          savePipelines();
          renderPipelines();
          notifyPipeline('Pipeline complete', `${pipe.title} — review converged!`);
        } else if (nextAfterReview === 'mr' && pipe.gates.beforeMr) {
          pauseAtGate(pipe, 'mr', 'review', 'Review converged! Click Approve to push branch & open Draft MR.');
        } else if ((nextAfterReview === 'fresh_vm' || nextAfterReview === 'upgrade_vm') && pipe.gates.beforeVm) {
          pauseAtGate(pipe, nextAfterReview, 'review', 'Review converged! Click Approve to start VM verification.');
        } else {
          pipe.stage = nextAfterReview;
          savePipelines();
          await runCurrentStage(pipe);
        }
      } else if (pipe.reviewRound >= pipe.maxReviewRounds) {
        pauseAtGate(pipe, nextAfterReview, 'review', `Reached ${pipe.maxReviewRounds} review rounds (${file}). Inspect & click Approve or Retry.`);
      } else {
        pipe.stage = 'review_fix';
        savePipelines();
        await runCurrentStage(pipe);
      }
      return;
    }

    if (pipe.stage === 'review_fix') {
      pipe.stage = 'review';
      savePipelines();
      await runCurrentStage(pipe);
      return;
    }

    if (pipe.stage === 'mr') {
      const m = content.match(/MR_URL:\s*(https?:\/\/\S+)/i) || content.match(/(https?:\/\/\S+\/merge_requests\/\d+)/i);
      if (m) pipe.mrUrl = m[1].replace(/[)>.,]+$/, '');
      pipe.stageStatus.mr = 'done';
      const nextAfterMr = nextStageAfter(pipe, 'mr');
      if (nextAfterMr === 'done') {
        pipe.stage = 'done';
        pipe.status = 'done';
        pipe.statusMsg = pipe.mrUrl ? `Draft MR ready: ${pipe.mrUrl}` : 'Pipeline finished — Draft MR ready!';
        pipe.updatedAt = Date.now();
        savePipelines();
        renderPipelines();
        if (pipe.mrUrl) syncGitlabJobs(pipe, { autoAdvance: false });
        notifyPipeline('Pipeline complete', `${pipe.title} — Draft MR ready!`);
      } else if (pipe.gates.beforeVm) {
        pauseAtGate(pipe, nextAfterMr, 'mr', 'Draft MR ready. Click Approve to run VM verification.');
      } else {
        pipe.stage = nextAfterMr;
        savePipelines();
        await runCurrentStage(pipe);
      }
      return;
    }

    if (pipe.stage === 'fresh_vm' || pipe.stage === 'upgrade_vm') {
      const stKey = pipe.stage;
      const label = stKey === 'upgrade_vm' ? 'Upgrade Test' : 'Fresh Install Test';
      if (upper.includes('STATUS: FAIL')) {
        pauseAtGate(pipe, stKey, stKey, `${label} reported FAIL (see ${file}). Fix & Retry Stage.`);
      } else {
        pipe.stageStatus[stKey] = 'done';
        const nextStage = nextStageAfter(pipe, stKey);
        // Supervisor always reviews Worker's test report + any fix commits pushed during testing
        pipe.postTestNextStage = nextStage;
        pipe.stage = 'review';
        pipe.reviewRound = 0;
        pipe.stageStatus.review = 'active';
        savePipelines();
        await runCurrentStage(pipe);
      }
    }
  }

  // ── Actions on a Pipeline Row ──
  async function approveGate(pipeId) {
    const pipe = pipelines.find((p) => p.id === pipeId);
    if (!pipe || pipe.status !== 'gate') return;
    // Mark gate stage done if moving forward
    for (const k of Object.keys(pipe.stageStatus)) {
      if (pipe.stageStatus[k] === 'gate') pipe.stageStatus[k] = 'done';
    }
    pipe.stage = pipe.nextStageAfterGate || pipe.stage;
    pipe.nextStageAfterGate = null;
    pipe.status = 'running';
    savePipelines();
    renderPipelines();
    await runCurrentStage(pipe);
  }

  function pausePipeline(pipeId) {
    const pipe = pipelines.find((p) => p.id === pipeId);
    if (!pipe) return;
    clearPipePoll(pipeId);
    pipe.status = 'paused';
    pipe.statusMsg = 'Paused by user.';
    pipe.updatedAt = Date.now();
    savePipelines();
    renderPipelines();
  }

  async function resumePipeline(pipeId) {
    const pipe = pipelines.find((p) => p.id === pipeId);
    const rt = getRuntime(pipeId);
    if (!pipe) return;
    pipe.status = 'running';
    pipe.updatedAt = Date.now();
    if (rt.expectedFile) {
      pipe.statusMsg = `Resumed — waiting for ${rt.expectedFile}…`;
      savePipelines();
      renderPipelines();
      rt.pollTimer = setInterval(() => pollPipelineTurn(pipeId), PIPE_POLL_MS);
    } else {
      savePipelines();
      renderPipelines();
      await runCurrentStage(pipe);
    }
  }

  async function triggerManualStage(pipeId, stageId) {
    const pipe = pipelines.find((p) => p.id === pipeId);
    if (!pipe) return;
    const rt = getRuntime(pipe.id);
    const isVmTest = stageId === 'fresh_vm' || stageId === 'upgrade_vm';
    const curIsVmTest = pipe.stage === 'fresh_vm' || pipe.stage === 'upgrade_vm';

    // Allow running Install Test & Upgrade Test simultaneously on the same Worker!
    if (pipe.status === 'running') {
      if (isVmTest && curIsVmTest && pipe.stageStatus[stageId] !== 'active') {
        const expectedFile = stageId === 'upgrade_vm' ? '06-upgrade-test.md' : '05-fresh-install.md';
        const curFile = pipe.stage === 'upgrade_vm' ? '06-upgrade-test.md' : '05-fresh-install.md';
        if (!rt.parallelTests) rt.parallelTests = new Map();
        if (rt.parallelTests.size === 0 && rt.expectedFile) {
          rt.parallelTests.set(pipe.stage, {
            expectedFile: curFile,
            dispatchedAt: rt.dispatchedAt || Date.now(),
            lastMtimeMs: rt.lastMtimeMs || 0,
            stableSince: rt.stableSince || 0,
          });
          rt.expectedFile = null;
        }
        rt.parallelTests.set(stageId, {
          expectedFile,
          dispatchedAt: Date.now(),
          lastMtimeMs: 0,
          stableSince: 0,
        });
        pipe.stageStatus[stageId] = 'active';
        pipe.statusMsg = 'Worker running Install Test & Upgrade Test in parallel…';
        rt.expanded = true;
        rt.activeDrawerTab = 'worker';
        await savePipelines();
        renderPipelines();

        const promptText = await buildStagePrompt(pipe, stageId);
        const wp = await window.api.writePipelinePrompt(pipe.busDir, `prompt-${expectedFile}`, promptText);
        const cmd = (wp && wp.ok && wp.path)
          ? `Also run in parallel: Read ${wp.path} and execute every instruction in it alongside your current test (write both ${curFile} and ${expectedFile} as each completes).`
          : promptText;
        const key = pipePtyKey(pipe.id, 'worker');
        rt.lastTargetKey = key;
        rt.lastPrompt = cmd;
        pasteAndSubmit(key, cmd, { focus: false, plain: true });
        if (!rt.pollTimer) rt.pollTimer = setInterval(() => pollPipelineTurn(pipe.id), PIPE_POLL_MS);
        return;
      }
      pipe.statusMsg = 'Wait for the current stage to finish or Pause before starting another stage.';
      renderPipelines();
      return;
    }

    rt.parallelTests = null;
    rt.parallelHadFail = false;
    rt.expanded = true;
    rt.activeDrawerTab = stageId === 'review' ? 'supervisor' : 'worker';
    pipe.stage = stageId;
    if (stageId === 'review') {
      pipe.reviewRound = 0;
      pipe.postTestNextStage = 'done';
    }
    pipe.status = 'running';
    pipe.stageStatus = pipe.stageStatus || {};
    pipe.stageStatus[stageId] = 'active';
    await savePipelines();
    renderPipelines();
    await runCurrentStage(pipe);
  }

  async function retryStage(pipeId) {
    const pipe = pipelines.find((p) => p.id === pipeId);
    if (!pipe) return;
    clearPipePoll(pipeId);
    if (pipe.stage === 'review' && pipe.reviewRound > 0) pipe.reviewRound -= 1;
    if (pipe.stage === 'design_review' && pipe.designRound > 0) pipe.designRound -= 1;
    pipe.status = 'running';
    savePipelines();
    renderPipelines();
    await runCurrentStage(pipe);
  }

  function nudgePipeline(pipeId) {
    const pipe = pipelines.find((p) => p.id === pipeId);
    const rt = pipeRuntime.get(pipeId);
    if (!pipe || !rt || !rt.lastTargetKey || !rt.lastPrompt) return;
    pasteAndSubmit(rt.lastTargetKey, rt.lastPrompt, { focus: false, plain: true });
    pipe.statusMsg = `Re-sent prompt to ${rt.activeDrawerTab} tab…`;
    renderPipelines();
  }

  async function stopPipeline(pipeId) {
    const pipe = pipelines.find((p) => p.id === pipeId);
    if (!pipe) return;
    clearPipePoll(pipeId);
    clearCiPoll(pipeId);
    pipe.status = 'stopped';
    pipe.statusMsg = 'Stopped.';
    pipe.updatedAt = Date.now();
    await window.api.killPty(`pipe:${pipeId}:`);
    const rt = pipeRuntime.get(pipeId);
    if (rt) rt.bootedRoles.clear();
    for (const role of PIPE_ROLES) {
      const k = pipePtyKey(pipeId, role);
      const t = terms.get(k);
      if (t) { try { t.term.dispose(); } catch (_) {} terms.delete(k); }
    }
    savePipelines();
    renderPipelines();
  }

  async function deletePipeline(pipeId) {
    const pipe = pipelines.find((p) => p.id === pipeId);
    if (!pipe) return;
    const wtNote = pipe.isWorktree && pipe.cwd ? `\n\nThis will also remove its git worktree:\n${pipe.cwd}` : '';
    if (!window.confirm(`Delete pipeline "${pipe.title}"?${wtNote}`)) return;
    await stopPipeline(pipeId);
    if (pipe.isWorktree && pipe.repoFolder && pipe.cwd) {
      await window.api.removePipelineWorktree({ repoFolder: pipe.repoFolder, worktreePath: pipe.cwd });
    }
    pipelines = pipelines.filter((p) => p.id !== pipeId);
    pipeRuntime.delete(pipeId);
    savePipelines();
    renderPipelines();
  }

  async function openArtifact(pipeId, filename) {
    const pipe = pipelines.find((p) => p.id === pipeId);
    const rt = getRuntime(pipeId);
    if (!pipe) return;
    rt.expanded = true;
    rt.activeDrawerTab = 'artifacts';
    rt.selectedArtifact = filename;
    renderPipelines();
    const pre = document.querySelector(`.pipe-art-content[data-pipe="${pipeId}"]`);
    if (!pre) return;
    pre.textContent = 'Loading…';
    const res = await window.api.readPipelineArtifact(pipe.busDir, filename);
    renderLinkifiedText(pre, res && res.ok ? res.content : `(Could not load ${filename}: ${(res && res.error) || 'not yet created'})`);
  }

  // ── Rendering Stacked Pipeline Rows ──
  function renderPipelines() {
    updateTopbarDot();
    if (!pipelines.length) {
      pipelinesListEl.innerHTML = `
        <div class="pipe-empty">
          <h3>No pipelines yet</h3>
          <p>Start a pipeline from a Jira or Bugzilla ticket. <code>vibe-ide</code> will create an isolated git worktree, run <code>agy</code> through Plan → Build → Review ↔ Build → Draft MR → VM Verify, and keep all 4 of your terminal cells free.</p>
          <button id="pipe-empty-new" class="pipe-new-btn">+ New Pipeline</button>
        </div>`;
      const btn = document.getElementById('pipe-empty-new');
      if (btn) btn.addEventListener('click', openPipelineModal);
      return;
    }

    // Preserve existing xterm DOM mounts by updating cards in place when possible, or rebuilding cleanly and re-attaching
    pipelinesListEl.innerHTML = '';

    for (const pipe of pipelines) {
      const rt = getRuntime(pipe.id);
      const card = document.createElement('div');
      card.className = `pipe-card state-${pipe.status}`;
      card.dataset.id = pipe.id;

      const statusLabel = {
        running: 'Running',
        gate: 'Needs Approval',
        paused: 'Paused',
        done: 'Done',
        stopped: 'Stopped',
        error: 'Error',
      }[pipe.status] || pipe.status;

      const repoShort = (pipe.repoFolder || '').split('/').filter(Boolean).pop() || 'repo';
      const stages = stageListFor(pipe);

      // Top bar
      const top = document.createElement('div');
      top.className = 'pipe-card-top';
      top.innerHTML = `
        <div class="pipe-card-info">
          <span class="pipe-badge ${escapeHtml(pipe.status)}">${escapeHtml(statusLabel)}</span>
          <span class="pipe-title" title="${escapeHtml(pipe.ticket)}">${escapeHtml(pipe.title)}</span>
          <span class="pipe-meta-chip">${escapeHtml(repoShort)}</span>
          <span class="pipe-meta-chip">${escapeHtml(pipe.branch)}</span>
          <span class="pipe-meta-chip">${escapeHtml(pipe.cli || 'agy')}</span>
          ${pipe.mrUrl ? `<a class="pipe-mr-link" data-url="${escapeHtml(pipe.mrUrl)}">MR ↗</a>` : ''}
        </div>
        <div class="pipe-card-actions"></div>
      `;

      const mrLink = top.querySelector('.pipe-mr-link');
      if (mrLink) {
        mrLink.addEventListener('click', (e) => {
          e.preventDefault();
          window.api.openExternal(pipe.mrUrl);
        });
      }

      const actionsEl = top.querySelector('.pipe-card-actions');
      const addBtn = (text, cls, fn, title) => {
        const b = document.createElement('button');
        b.className = `pipe-btn ${cls || ''}`.trim();
        b.textContent = text;
        if (title) b.title = title;
        b.addEventListener('click', fn);
        actionsEl.appendChild(b);
      };

      if (pipe.status === 'gate') {
        addBtn('Approve & Continue', 'approve', () => approveGate(pipe.id));
      }
      addBtn(pipe.autoApprove ? 'Auto-Approve: ON' : 'Auto-Approve: OFF', pipe.autoApprove ? 'auto-on' : '', () => {
        pipe.autoApprove = !pipe.autoApprove;
        savePipelines();
        renderPipelines();
      }, 'Automatically approve safe CLI permission prompts (still blocks destructive commands)');

      if (pipe.status === 'running') {
        addBtn('Nudge', '', () => nudgePipeline(pipe.id), 'Re-send current stage prompt');
        addBtn('Pause', '', () => pausePipeline(pipe.id));
      } else if (pipe.status === 'paused') {
        addBtn('Resume', 'approve', () => resumePipeline(pipe.id));
      }
      if (pipe.status !== 'done') {
        addBtn('Retry Stage', '', () => retryStage(pipe.id));
      }
      if (pipe.status === 'running' || pipe.status === 'gate' || pipe.status === 'paused') {
        addBtn('Stop', 'danger', () => stopPipeline(pipe.id));
      } else {
        addBtn('Delete', 'danger', () => deletePipeline(pipe.id), 'Remove pipeline row and worktree');
      }

      card.appendChild(top);

      // Stage stepper
      const stagesEl = document.createElement('div');
      stagesEl.className = 'pipe-stages';
      stages.forEach((st, idx) => {
        if (idx > 0) {
          const arr = document.createElement('span');
          arr.className = 'pipe-stage-arrow';
          arr.textContent = '→';
          stagesEl.appendChild(arr);
        }
        const stState = (pipe.stageStatus && pipe.stageStatus[st.id]) || 'pending';
        const pill = document.createElement('button');
        pill.className = `pipe-stage-pill ${stState}`;
        let suffix = '';
        if (stState === 'done') suffix = ' ✓';
        else if (stState === 'gate') suffix = ' ✋';
        else if (stState === 'active' && st.id === 'plan' && pipe.designRound) suffix = ` r${pipe.designRound}/${pipe.maxDesignRounds}`;
        else if (stState === 'active' && st.id === 'review' && pipe.reviewRound) suffix = ` r${pipe.reviewRound}/${pipe.maxReviewRounds}`;
        else if (stState === 'active') suffix = ' ●';
        pill.textContent = `${st.label}${suffix}`;
        pill.title = stState === 'done' ? 'Click to view artifact' : `Inspect ${PIPE_ROLE_LABELS[st.role] || st.role} tab`;
        pill.addEventListener('click', () => {
          const art = st.artifact || (st.id === 'review' && pipe.reviewRound ? `03-review-r${pipe.reviewRound}.md` : null);
          if ((stState === 'done' || stState === 'gate') && art && pipe.artifacts.includes(art)) {
            openArtifact(pipe.id, art);
          } else {
            rt.expanded = true;
            rt.activeDrawerTab = st.role;
            renderPipelines();
            ensurePipeTerm(pipe, st.role);
          }
        });
        if (st.playable && stState !== 'active') {
          const playBtn = document.createElement('button');
          playBtn.className = 'pipe-stage-play';
          playBtn.textContent = stState === 'done' ? '↻' : '▶';
          playBtn.title = stState === 'done' ? `Re-run ${st.label} with Worker` : `Run ${st.label} with Worker`;
          playBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            triggerManualStage(pipe.id, st.id);
          });
          pill.appendChild(playBtn);
        }
        stagesEl.appendChild(pill);
      });
      card.appendChild(stagesEl);

      // Status line + expand toggle
      const statusBar = document.createElement('div');
      statusBar.className = 'pipe-status-bar';
      const statusSpan = document.createElement('span');
      statusSpan.className = 'pipe-status-msg';
      renderLinkifiedText(statusSpan, pipe.statusMsg || '');
      statusBar.appendChild(statusSpan);
      const toggleBtn = document.createElement('button');
      toggleBtn.className = 'pipe-btn';
      toggleBtn.textContent = rt.expanded ? 'Hide Live Tabs ▴' : 'Open Live Tabs ▾';
      toggleBtn.addEventListener('click', () => {
        rt.expanded = !rt.expanded;
        renderPipelines();
        if (rt.expanded && rt.activeDrawerTab !== 'artifacts') {
          ensurePipeTerm(pipe, rt.activeDrawerTab);
        }
      });
      statusBar.appendChild(toggleBtn);
      card.appendChild(statusBar);

      // Expandable Drawer
      const drawer = document.createElement('div');
      drawer.className = `pipe-drawer${rt.expanded ? '' : ' collapsed'}`;

      const dtabs = document.createElement('div');
      dtabs.className = 'pipe-drawer-tabs';
      const tabDefs = [
        { id: 'worker', label: 'Worker (Plan · Build · Test)' },
        { id: 'supervisor', label: 'Supervisor (Review)' },
        { id: 'artifacts', label: `Artifacts (${pipe.artifacts.length})` },
      ];
      for (const td of tabDefs) {
        const b = document.createElement('button');
        b.className = `pipe-dtab${rt.activeDrawerTab === td.id ? ' active' : ''}`;
        b.dataset.pipe = pipe.id;
        b.dataset.dtab = td.id;
        b.textContent = td.label;
        b.addEventListener('click', () => {
          rt.activeDrawerTab = td.id;
          renderPipelines();
          if (td.id !== 'artifacts') {
            ensurePipeTerm(pipe, td.id);
          } else if (pipe.artifacts.length > 0) {
            openArtifact(pipe.id, rt.selectedArtifact || pipe.artifacts[pipe.artifacts.length - 1]);
          }
        });
        dtabs.appendChild(b);
      }
      drawer.appendChild(dtabs);

      const body = document.createElement('div');
      body.className = 'pipe-drawer-body';

      for (const role of PIPE_ROLES) {
        const pane = document.createElement('div');
        pane.className = `pipe-term-pane${rt.activeDrawerTab === role ? ' active' : ''}`;
        pane.dataset.pipe = pipe.id;
        pane.dataset.role = role;
        body.appendChild(pane);
      }

      const artPane = document.createElement('div');
      artPane.className = `pipe-artifacts-pane${rt.activeDrawerTab === 'artifacts' ? ' active' : ''}`;
      const artList = document.createElement('div');
      artList.className = 'pipe-art-list';
      if (pipe.artifacts.length === 0) {
        artList.innerHTML = '<div style="font-size:11px;color:var(--text-muted);padding:6px;">No artifacts yet.</div>';
      } else {
        for (const fn of pipe.artifacts) {
          const item = document.createElement('button');
          item.className = `pipe-art-item${rt.selectedArtifact === fn ? ' active' : ''}`;
          item.textContent = fn;
          item.addEventListener('click', () => openArtifact(pipe.id, fn));
          artList.appendChild(item);
        }
      }
      const artContent = document.createElement('pre');
      artContent.className = 'pipe-art-content';
      artContent.dataset.pipe = pipe.id;
      artContent.textContent = rt.selectedArtifact ? 'Loading…' : 'Select an artifact on the left to inspect it.';
      artPane.appendChild(artList);
      artPane.appendChild(artContent);
      body.appendChild(artPane);

      drawer.appendChild(body);
      card.appendChild(drawer);
      pipelinesListEl.appendChild(card);

      // Re-attach any already-live xterm instances for this pipeline
      if (rt.expanded) {
        for (const role of PIPE_ROLES) {
          const key = pipePtyKey(pipe.id, role);
          const existing = terms.get(key);
          if (existing) {
            const targetPane = body.querySelector(`.pipe-term-pane[data-role="${role}"]`);
            if (targetPane) {
              targetPane.innerHTML = '';
              if (existing.term.element) {
                targetPane.appendChild(existing.term.element);
              } else {
                existing.term.open(targetPane);
              }
              existing.pane = targetPane;
              if (rt.activeDrawerTab === role) {
                requestAnimationFrame(() => {
                  try {
                    existing.fitAddon.fit();
                    existing.term.scrollToBottom();
                    window.api.resize(key, existing.term.cols, existing.term.rows);
                  } catch (_) {}
                });
              }
            }
          }
        }
        if (rt.activeDrawerTab === 'artifacts' && rt.selectedArtifact) {
          window.api.readPipelineArtifact(pipe.busDir, rt.selectedArtifact).then((res) => {
            if (artContent.isConnected) {
              renderLinkifiedText(artContent, res && res.ok ? res.content : '(Artifact not found)');
            }
          });
        }
      }
    }
  }

  // ── Permission Auto-Approve & Destructive Guard for Pipeline PTYs ──
  setInterval(() => {
    const now = Date.now();
    for (const pipe of pipelines) {
      if (pipe.status === 'stopped') continue;
      for (const role of PIPE_ROLES) {
        const key = pipePtyKey(pipe.id, role);
        const t = terms.get(key);
        if (!t) continue;
        const perm = detectPermissionPrompt(t.term, key);
        if (!perm.matched) {
          permDismissedSig.delete(key);
          permAlerted.delete(key);
          continue;
        }
        const act = ptyActivity.get(key);
        if (!act || !act.hadBurst) continue;
        if (now - act.lastDataAt < PERM_IDLE_MS) continue;

        if (pipe.autoApprove && !perm.destructive) {
          const lastAuto = autoApproveLastAt.get(key) || 0;
          if (now - lastAuto >= AUTO_APPROVE_COOLDOWN_MS) {
            autoApproveLastAt.set(key, now);
            act.hadBurst = false;
            window.api.write(key, '\r');
            ptyRecentText.delete(key);
          }
          continue;
        }

        if (permDismissedSig.get(key) === perm.sig) continue;

        if (permAlerted.get(key) === perm.sig) continue;
        permAlerted.set(key, perm.sig);
        act.hadBurst = false;
        const tabBtn = document.querySelector(`.pipe-dtab[data-pipe="${pipe.id}"][data-dtab="${role}"]`);
        if (tabBtn) tabBtn.classList.add('perm-waiting');
        notifyPipeline(
          perm.destructive ? 'Pipeline blocked destructive cmd' : 'Pipeline needs permission',
          `${pipe.title} · ${PIPE_ROLE_LABELS[role] || role}`
        );
      }
    }
  }, 1000);

  window.addEventListener('resize', () => {
    if (currentView === 'pipelines') fitExpandedPipeTerms();
  });

  // ── Boot: Load Persisted Pipelines ──
  (async function initPipelines() {
    try {
      const loaded = await window.api.listPipelines();
      if (Array.isArray(loaded)) {
        pipelines = loaded.map((p) => {
          if (p.status === 'running') {
            return { ...p, status: 'paused', statusMsg: 'Paused after restart — click Resume or Retry Stage.' };
          }
          return p;
        });
      }
    } catch (_) {}
    renderPipelines();
  })();
})();
