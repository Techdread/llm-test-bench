import { html } from 'htm/preact';

const chip = (ok, label, title) => html`<span class=${ok ? 'gf-quest-good' : 'gf-quest-bad'} title=${title}>
  <i class=${`fas ${ok ? 'fa-circle-check' : 'fa-circle-xmark'}`}></i> ${label}</span>`;

/** What the simulated Quest 3 saw (services/questCheck.js). `showIssues` where no list of issues is beside it. */
export function QuestEvidence({ quest, showIssues = false }) {
  if (!quest) return null;
  const s = quest.summary || {};
  return html`
    <div class="gf-quest" data-testid="quest-evidence">
      ${quest.eyeCapture && html`<img class="gf-quest-eye" src=${quest.eyeCapture} alt="What the left eye saw on the simulated Quest 3" />`}
      <div class="gf-quest-text">
        <div class="gf-quest-row">
          <b><i class="fas fa-vr-cardboard"></i> Simulated Quest 3</b>
          ${!quest.ran
            ? html`<span class="gf-quest-bad">Not checked: ${quest.reason || 'it could not run'}</span>`
            : html`
              ${chip(s.granted, s.granted ? 'entered VR' : 'did not enter VR', 'Pressing Enter VR started a VR session')}
              ${s.granted && html`
                ${chip(s.frames >= s.targetFrames, `${s.frames} frames`, 'Frames the game drew during the session')}
                ${chip(s.stereo?.ok && s.renderedViewports >= 2, s.stereo?.ok && s.renderedViewports >= 2 ? 'a view for each eye' : 'not a view for each eye', 'Each eye must get its own picture for real depth')}
                ${chip(s.distinctColors >= 3, s.distinctColors >= 3 ? 'picture drawn' : 'blank picture', 'Colours read back from the left eye')}
                ${chip(s.endedCleanly, s.endedCleanly ? 'left VR cleanly' : 'did not leave VR cleanly', 'The session ended when asked to')}`}`}
        </div>
        ${showIssues && quest.issues?.map(item => html`
          <div class=${`gf-trust-issue ${item.severity}`}>
            <i class="fas fa-triangle-exclamation"></i> <span>${item.message}</span></div>`)}
        <div class="gf-hint">A simulation: it does not test comfort, speed on the headset, or whether every action is on the controllers.</div>
      </div>
    </div>`;
}
