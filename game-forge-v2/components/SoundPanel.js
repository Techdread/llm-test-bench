import { html } from 'htm/preact';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { readCGameProject } from '../../shared/forge/services/cgame/client.js';
import { audioFilePaths } from '../../shared/forge/services/cgame/audio/api.js';
import { checkAudioProject } from '../../shared/forge/services/cgame/audio/check.js';
import { createAudioOutput } from '../../shared/forge/services/cgame/audio/output.js';
import { projectDefinitions, replaceDefinition, standaloneText } from '../../shared/forge/services/cgame/audio/definitions.js';
import { renderToWav } from '../../shared/forge/services/cgame/audio/render.js';
import { checkCandidate, extractDefinition, rewriteMessages } from '../../shared/forge/services/cgame/audio/rewrite.js';
import { addToSoundBank } from '../../shared/services/soundBank.js';

const decoder = new TextDecoder();
const dB = (x) => (x > 0 ? `${(20 * Math.log10(x)).toFixed(0)} dB` : 'silent');

// The Sounds panel for one C game run (<forge_audio.h>): listen to every
// effect and song, edit one, have the selected model remake it (checked by the
// engine before you hear it), keep the version you like, push any of them to
// the Sound Bank, and save the result as a NEW run. The run itself is never
// changed.
export function SoundPanel({ run, title, suggestionOptions, onClose, onSaveAsRun }) {
  const [project, setProject] = useState(null);   // { files: Map, original: Map(path -> text), isC } | { error }
  const [texts, setTexts] = useState(new Map());  // the working copy of data/audio/*.txt
  const [check, setCheck] = useState(null);
  const [selected, setSelected] = useState(null);
  const [draft, setDraft] = useState('');
  const [instruction, setInstruction] = useState('');
  const [candidate, setCandidate] = useState(null); // { text, result, streaming }
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState('');
  const output = useRef(null);
  const abort = useRef(null);
  const closeRef = useRef(null);   // Escape always closes with the latest state

  useEffect(() => {
    const onKey = (event) => { if (event.key === 'Escape') closeRef.current?.(); };
    addEventListener('keydown', onKey);
    readCGameProject(run.projectHandle).then(p => {
      const original = new Map(audioFilePaths(p.files.keys()).map(path => [path, decoder.decode(p.files.get(path))]));
      const isC = p.manifest?.runtime === 'c-wasm' || p.manifest?.runtime === 'c-emscripten';
      setProject({ files: p.files, original, isC });
      setTexts(new Map(original));
    }, error => setProject({ error: error.message }));
    return () => { removeEventListener('keydown', onKey); output.current?.close(); abort.current?.abort(); };
  }, [run.runId]);

  // Re-check whenever the working copy changes.
  useEffect(() => {
    if (!project?.files) return;
    const files = new Map(project.files);
    for (const [path, text] of texts) files.set(path, text);
    checkAudioProject(files).then(setCheck, error => setCheck({ error: error.message }));
  }, [project, texts]);

  const definitions = useMemo(() => projectDefinitions([...texts]), [texts]);
  const current = definitions.find(d => d.name === selected) || null;
  useEffect(() => { setDraft(current?.text || ''); setCandidate(null); }, [selected, current?.text]);
  const stats = (name) => [...(check?.report?.sounds || []), ...(check?.report?.songs || [])].find(s => s.name === name);
  const changed = [...texts].filter(([path, text]) => project?.original?.get(path) !== text).map(([path]) => path);

  function close() {
    if (changed.length && !confirmClose()) return;
    onClose();
  }
  closeRef.current = close;
  // A real confirm would be a browser dialog; keep it in the panel instead.
  const [closeArmed, setCloseArmed] = useState(false);
  function confirmClose() {
    if (closeArmed) return true;
    setCloseArmed(true);
    setStatus(`${changed.length} file(s) changed and not saved: press Close again to discard, or Save as new run.`);
    return false;
  }

  const speaker = () => (output.current ||= createAudioOutput());
  async function play(name, extraText = null) {
    const out = speaker();
    await out.unlock();
    out.send({ type: 'reset' });
    for (const [path, text] of texts) out.send({ type: 'load', text, source: path });
    if (extraText) out.send({ type: 'load', text: extraText, source: 'candidate' });
    const d = definitions.find(x => x.name === name);
    if (d?.kind === 'song') out.send({ type: 'music', name });
    else out.send({ type: 'sfx', name, volume: 1, pitch: 1, pan: 0 });
    setStatus(`Playing ${name}${extraText ? ' (the new version)' : ''}. ${out.state() === 'running' ? '' : out.state()}`);
  }
  const stop = () => output.current?.send({ type: 'stop' });

  function keep(text) {
    if (!current) return;
    const next = new Map(texts);
    next.set(current.path, replaceDefinition(texts.get(current.path), current.name, text));
    setTexts(next);
    setCandidate(null);
    setStatus(`Kept the new ${current.name} (in this panel's copy: Save as new run to keep it for good).`);
  }

  async function rewrite() {
    if (!current) return;
    const { backend, agentId, agentModel, providerId, modelId } = suggestionOptions || {};
    const provider = backend === 'agent' ? `cli-agent:${agentId}` : providerId;
    const model = backend === 'agent' ? agentModel || '__cli_default__' : modelId;
    if (!provider || !model) { setStatus('Select a model or CLI agent in the toolbar first.'); return; }
    const ac = new AbortController();
    abort.current = ac;
    setBusy('rewrite');
    setCandidate({ text: '', result: null, streaming: '' });
    try {
      const { streamChatCompletion } = await import('../../shared/services/model-providers.js');
      const context = definitions.filter(d => d.name !== current.name && d.kind !== 'song').map(d => d.text).join('\n').slice(0, 6000);
      const answer = await streamChatCompletion({
        providerId: provider, modelId: model, signal: ac.signal,
        messages: rewriteMessages({ name: current.name, kind: current.kind, current: current.text, context, instruction, gameTitle: title }),
        appTitle: 'Game Forge V2 Sound panel', params: { max_tokens: 4000 },
        onChunk: (text) => setCandidate(c => ({ ...(c || {}), streaming: text })),
      });
      const text = extractDefinition(answer);
      const others = [...texts].map(([path, t]) => [path, t]);
      const result = await checkCandidate({ candidate: text, name: current.name, otherTexts: others });
      setCandidate({ text, result, streaming: '' });
      setStatus(result.ok ? `The model's ${current.name} checks out: listen to it, then Keep it or ask again.` : `The model's answer has problems (below); ask again or edit it.`);
    } catch (error) {
      if (error?.name !== 'AbortError') setStatus(`The model call failed: ${error.message}`);
      setCandidate(null);
    } finally {
      setBusy('');
      abort.current = null;
    }
  }

  async function toBank(name) {
    setBusy(`bank:${name}`);
    try {
      const d = definitions.find(x => x.name === name);
      const source = standaloneText(definitions, name);
      const rendered = await renderToWav([['bank', source]], name);
      const meta = run.meta || {};
      const entry = await addToSoundBank({
        title: `${title || run.gameSlug}: ${name}`,
        kind: d.kind === 'song' ? 'song' : d.kind,
        name, wav: rendered.wav, source, seconds: rendered.seconds,
        tags: [d.kind === 'song' ? 'music' : 'effect', run.gameSlug].filter(Boolean),
        origin: {
          app: 'Game Forge V2', gameSlug: run.gameSlug, runId: run.runId,
          model: meta.agent ? `${meta.agent}${meta.agentModel ? ` / ${meta.agentModel}` : ''}` : meta.modelId || null,
          note: changed.length ? 'edited in the Sound panel (not yet saved as a run)' : null,
        },
      });
      setStatus(`Added "${entry.title}" to the Sound Bank.`);
    } catch (error) {
      setStatus(`Could not add to the Sound Bank: ${error.message}`);
    } finally {
      setBusy('');
    }
  }

  const save = () => onSaveAsRun?.({
    overrides: changed.map(path => [path, texts.get(path)]),
    note: `Sound panel edits: ${changed.join(', ')}`,
  });

  const problems = check?.problems || [];
  const sfx = definitions.filter(d => d.kind === 'sfx');
  const songs = definitions.filter(d => d.kind === 'song');
  const instruments = definitions.filter(d => d.kind === 'instrument');

  const Row = ({ d }) => {
    const s = stats(d.name);
    return html`
      <div class=${`gf-sound-row ${selected === d.name ? 'active' : ''}`} onClick=${() => setSelected(d.name)}>
        <button class="gf-icon-btn" title=${`Play ${d.name}`} onClick=${(e) => { e.stopPropagation(); play(d.name); }}><i class="fas fa-play"></i></button>
        <span class="gf-sound-name">${d.name}</span>
        <span class="gf-muted">${s ? `${s.seconds.toFixed(d.kind === 'song' ? 0 : 2)} s · ${dB(s.peak)}${d.kind === 'song' ? ` · ${s.loops ? 'loops' : 'once'}` : ''}` : ''}</span>
      </div>`;
  };

  return html`
    <div class="gf-modal-backdrop">
      <div class="gf-modal gf-sound-panel" onClick=${event => event.stopPropagation()} data-testid="sound-panel">
        <div class="gf-workbench-head">
          <div>
            <h2><i class="fas fa-music"></i> Sounds</h2>
            <div class="gf-muted">${title || run.gameSlug} · ${run.runId}</div>
          </div>
          <button class="gf-icon-btn" title="Close" onClick=${close}><i class="fas fa-xmark"></i></button>
        </div>
        ${!project && html`<div class="gf-muted"><i class="fas fa-spinner fa-spin"></i> Reading the run's files…</div>`}
        ${project?.error && html`<div class="gf-warn">Could not read this run: ${project.error}</div>`}
        ${project && !project.error && !project.isC && html`<div class="gf-warn">This panel plays C games' <code>data/audio/*.txt</code> sounds. A web game makes its sound in its own code: use <strong>Sound pass</strong> to have a model improve it.</div>`}
        ${project?.isC && !texts.size && html`<div class="gf-warn">This run has no <code>data/audio/*.txt</code> sounds yet. Use <strong>Sound pass</strong> to have a model add music and effects.</div>`}
        ${project?.isC && texts.size > 0 && html`
          <div class="gf-sound-layout">
            <div class="gf-sound-list">
              <div class="gf-sound-group"><i class="fas fa-music"></i> Songs</div>
              ${songs.map(d => html`<${Row} d=${d} />`)}
              <div class="gf-sound-group"><i class="fas fa-volume-high"></i> Effects</div>
              ${sfx.map(d => html`<${Row} d=${d} />`)}
              ${instruments.length > 0 && html`<div class="gf-sound-group"><i class="fas fa-guitar"></i> Instruments</div>`}
              ${instruments.map(d => html`<${Row} d=${d} />`)}
              <button class="gf-btn" onClick=${stop}><i class="fas fa-stop"></i> Stop music</button>
            </div>
            <div class="gf-sound-detail">
              ${!current && html`<div class="gf-muted">Pick a sound to edit it, have the model remake it, or put it in the Sound Bank. ▶ plays it (the first click starts sound).</div>`}
              ${current && html`
                <div class="gf-sound-title">
                  <strong>${current.kind} ${current.name}</strong>
                  <span class="gf-muted">${current.path}</span>
                </div>
                <textarea class="gf-sound-text" spellcheck="false" value=${draft} onInput=${e => setDraft(e.target.value)}
                  rows=${current.kind === 'song' ? 14 : 3}></textarea>
                <div class="gf-sound-actions">
                  <button class="gf-btn" onClick=${() => play(current.name, draft !== current.text ? draft : null)}><i class="fas fa-play"></i> Play</button>
                  <button class="gf-btn" disabled=${draft === current.text} onClick=${() => keep(draft)}><i class="fas fa-check"></i> Keep my edit</button>
                  <button class="gf-btn" disabled=${busy === `bank:${current.name}` || current.kind === 'instrument'} onClick=${() => toBank(current.name)}
                    title="Render it to a WAV and save it, with its source, in the Sound Bank">
                    <i class=${`fas ${busy === `bank:${current.name}` ? 'fa-spinner fa-spin' : 'fa-record-vinyl'}`}></i> Add to Sound Bank</button>
                </div>
                <div class="gf-sound-ask">
                  <input value=${instruction} onInput=${e => setInstruction(e.target.value)} placeholder=${current.kind === 'song' ? 'e.g. more urgent, minor key, add a bridge…' : 'e.g. punchier, lower, more metallic…'} />
                  <button class="gf-btn gf-primary" disabled=${busy === 'rewrite'} onClick=${rewrite} title="Ask the model selected in the toolbar to remake this one">
                    <i class=${`fas ${busy === 'rewrite' ? 'fa-spinner fa-spin' : 'fa-wand-magic-sparkles'}`}></i> Remake with the model</button>
                  ${busy === 'rewrite' && html`<button class="gf-btn" onClick=${() => abort.current?.abort()}>Stop</button>`}
                </div>
                ${candidate && html`
                  <div class="gf-sound-candidate">
                    ${candidate.streaming && html`<pre class="gf-desktop-log">${candidate.streaming.slice(-3000)}</pre>`}
                    ${candidate.result && html`
                      <pre class="gf-sound-text">${candidate.text}</pre>
                      ${candidate.result.report && html`<div class="gf-muted">${candidate.result.report.seconds.toFixed(2)} s · peak ${candidate.result.report.peak.toFixed(2)} · ${dB(candidate.result.report.rms)}</div>`}
                      ${candidate.result.messages && html`<pre class="gf-desktop-log">${candidate.result.messages}</pre>`}
                      <div class="gf-sound-actions">
                        <button class="gf-btn" disabled=${!candidate.result.ok} onClick=${() => play(current.name, candidate.text)}><i class="fas fa-play"></i> Play the new one</button>
                        <button class="gf-btn gf-primary" disabled=${!candidate.result.ok} onClick=${() => keep(candidate.text)}><i class="fas fa-check"></i> Keep it</button>
                        <button class="gf-btn" onClick=${() => setDraft(candidate.text)}><i class="fas fa-pen"></i> Edit it first</button>
                      </div>`}
                  </div>`}`}
            </div>
          </div>
          ${problems.length > 0 && html`
            <details class="gf-sound-problems" open=${problems.some(p => p.severity === 'error')}>
              <summary>${problems.length} thing(s) the sound check found</summary>
              ${problems.map(p => html`<div class=${p.severity === 'error' ? 'gf-warn' : 'gf-muted'}>${p.path ? `${p.path}${p.line ? `:${p.line}` : ''}: ` : ''}${p.message}</div>`)}
            </details>`}`}
        ${status && html`<div class="gf-muted" role="status">${status}</div>`}
        <div class="gf-modal-actions">
          <button class="gf-btn" onClick=${close}>Close</button>
          <button class="gf-btn gf-primary" disabled=${!changed.length} onClick=${save}
            title="Copies the run into a new one with these sound files (no model call); the original stays as it is">
            <i class="fas fa-floppy-disk"></i> Save as new run${changed.length ? ` (${changed.length} file${changed.length === 1 ? '' : 's'})` : ''}</button>
        </div>
      </div>
    </div>`;
}
