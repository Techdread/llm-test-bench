// TerminalDialog — a copy of a run, open in a real terminal (Agent Terminal,
// spec 349): Claude Code, Codex, Antigravity or a shell, started in the copy's
// project folder. When the session ends, Game Forge checks the copy. The
// session keeps running if this dialog is closed; it stays in Agent Terminal.

import { html } from 'htm/preact';
import { useEffect, useRef, useState } from 'preact/hooks';

import { AgentTerminal } from '../../shared/components/AgentTerminal.js';
import {
  browseFolders, createSession, describeSummary, getTranscript, sessionAction, terminalStatus,
} from '../../shared/services/agentTerminalClient.js';

const AGENTS = ['claude-code', 'codex', 'antigravity', 'shell'];

function tabClientId() {
  let id = sessionStorage.getItem('agent-terminal-client');
  if (!id) {
    id = (crypto.randomUUID?.() || String(Math.random()).slice(2)).slice(0, 36);
    sessionStorage.setItem('agent-terminal-client', id);
  }
  return id;
}

export function TerminalDialog({ projectDir, title, onClose, onStarted }) {
  const [status, setStatus] = useState(null);
  const [folder, setFolder] = useState(null);
  const [problem, setProblem] = useState('');
  const [agent, setAgent] = useState('claude-code');
  const [prompt, setPrompt] = useState('');
  const [session, setSession] = useState(null);
  const [ended, setEnded] = useState(null);
  const [summary, setSummary] = useState(null);
  const [error, setError] = useState('');
  const [clientId] = useState(tabClientId);
  const control = useRef(null);

  // The hub must see this run's folder: its data root has to be the one Game Forge uses.
  useEffect(() => {
    (async () => {
      try {
        const st = await terminalStatus();
        setStatus(st);
        const path = `${st.folders.dataRoot.replace(/\/$/, '')}/${projectDir}`;
        await browseFolders(path);
        setFolder(path);
      } catch (err) {
        setProblem(err.status === 404 || /terminal service/.test(err.message)
          ? 'Agent Terminal needs the hub running as `python3 serve.py 8084`.'
          : `The hub can't see this run's folder (${err.message}). Agent Terminal works on the hub's own data folder, so it must be the folder Game Forge uses.`);
      }
    })();
  }, [projectDir]);

  useEffect(() => {
    if (!session || ended) return undefined;
    let gone = false, timer;
    const poll = async () => {
      try { const t = await getTranscript(session.id, { summary: true }); if (!gone && t.found) setSummary(t.summary); } catch { /* retry */ }
      if (!gone) timer = setTimeout(poll, 8000);
    };
    poll();
    return () => { gone = true; clearTimeout(timer); };
  }, [session?.id, ended]);

  const start = async () => {
    setError('');
    try {
      const s = await createSession({ agent, cwd: folder, prompt: agent !== 'shell' && prompt.trim() ? prompt : undefined,
        client: clientId, cols: 110, rows: 32, title: `Game Forge · ${title}` });
      setSession(s);
      onStarted?.(s);
    } catch (err) { setError(err.message); }
  };

  const finish = async (info) => {
    setEnded(info);
    let final = null;
    try { const t = await getTranscript(session.id, { summary: true }); if (t.found) final = t.summary; } catch { /* none */ }
    setSummary(final || summary);
  };

  const agents = (status?.agents || []).filter(a => AGENTS.includes(a.id));
  return html`
    <div class="modal-overlay">
      <div class="modal gf-terminal-dialog" role="dialog" aria-label="Terminal">
        <div class="modal-header">
          <h2><i class="fas fa-terminal"></i> ${title} <span class="gf-muted">· a copy, in a terminal</span></h2>
          <div class="gf-terminal-actions">
            ${session && !ended && html`<button class="gf-btn" onClick=${() => sessionAction(session.id, 'stop', { client: clientId })} title="Stop the program; the copy is then checked"><i class="fas fa-stop"></i> Stop</button>`}
            <a class="gf-btn" href="../agent-terminal/" target="_blank" rel="noopener" title="All sessions, replays and the AI Coach"><i class="fas fa-up-right-from-square"></i> Agent Terminal</a>
            <button class="btn-icon" onClick=${onClose} title=${session && !ended ? 'Close: the session keeps running in Agent Terminal' : 'Close'}><i class="fas fa-xmark"></i></button>
          </div>
        </div>
        ${problem && html`<div class="gf-terminal-body"><p class="gf-error">${problem}</p></div>`}
        ${!problem && !session && html`
          <div class="gf-terminal-body">
            <p class="gf-muted">The run you picked is unchanged. Its copy is in <code>${projectDir}</code>; whatever you or the agent change there is checked by Game Forge when the session ends.</p>
            <div class="gf-terminal-agents">
              ${agents.map(a => html`
                <label key=${a.id} class=${`gf-terminal-agent ${agent === a.id ? 'on' : ''} ${a.available ? '' : 'off'}`}>
                  <input type="radio" name="gf-term-agent" checked=${agent === a.id} disabled=${!a.available} onChange=${() => setAgent(a.id)} />
                  <b>${a.label}</b> <span class="gf-muted">${a.available ? a.version || '' : 'not installed'}</span>
                </label>`)}
            </div>
            ${agent !== 'shell' && html`
              <label class="gf-terminal-prompt">First prompt <span class="gf-muted">(optional)</span>
                <textarea rows="3" value=${prompt} onInput=${e => setPrompt(e.target.value)}
                  placeholder="e.g. Read README.md, then add a pause menu. Run run_project to check it compiles."></textarea>
              </label>`}
            <p class="gf-muted"><i class="fas fa-shield-halved"></i> The agent runs as in your own terminal, with its own sandbox and approval prompts.</p>
            ${error && html`<p class="gf-error">${error}</p>`}
            <button class="gf-btn gf-primary" disabled=${!folder} onClick=${start}><i class="fas fa-play"></i> Start</button>
          </div>`}
        ${session && html`
          <div class="gf-terminal-live">
            ${summary && html`<div class="gf-muted gf-terminal-summary">${describeSummary(summary)}</div>`}
            ${ended && html`<div class="gf-terminal-ended"><i class="fas fa-flag-checkered"></i> Session ended${ended.exitCode != null ? ` (status ${ended.exitCode})` : ''}. Game Forge is checking the copy; see the Build view.</div>`}
            <${AgentTerminal} sessionId=${session.id} clientId=${clientId} controlRef=${control}
              showKeyBar=${/OculusBrowser|Quest/i.test(navigator.userAgent)} onExit=${finish} />
          </div>`}
      </div>
    </div>`;
}
