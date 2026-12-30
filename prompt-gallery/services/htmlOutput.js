// Only document content belongs in the executable preview. CLI providers also
// emit progress prose, and models sometimes wrap the answer in Markdown.
const THINK_OPEN = /^<(think|thinking|analysis|reasoning)\b[^>]*>/i;

/**
 * Extract leading inline `<think>…</think>` reasoning (including an unclosed
 * block mid-stream) when a local server streams thoughts inside `delta.content`
 * instead of `delta.reasoning_content`.
 */
export function extractInlineThinking(value) {
  let text = String(value || '').trimStart();
  const blocks = [];
  while (THINK_OPEN.test(text)) {
    const match = THINK_OPEN.exec(text);
    const tag = match[1];
    const bodyStart = match[0].length;
    const close = new RegExp(`</${tag}\\s*>`, 'i').exec(text.slice(bodyStart));
    if (!close) {
      blocks.push(text.slice(bodyStart));
      break;
    }
    blocks.push(text.slice(bodyStart, bodyStart + close.index));
    text = text.slice(bodyStart + close.index + close[0].length).trimStart();
  }
  return blocks.join('\n').trim();
}

export function extractHtmlDocument(value) {
  let text = String(value || '').trim();
  // Strip reasoning wrappers only before the document, never inside its code.
  while (THINK_OPEN.test(text)) {
    const tag = text.match(THINK_OPEN)[1];
    const close = new RegExp(`</${tag}\\s*>`, 'i').exec(text);
    if (!close) return '';
    text = text.slice(close.index + close[0].length).trimStart();
  }
  const start = /(?:^|\n)[ \t]*(?=<!doctype\s+html\b|<html(?:\s|>))/i.exec(text);
  if (!start) return '';
  text = text.slice(start.index).trimStart();
  // The last closing tag retains literal HTML examples inside script strings.
  const endings = [...text.matchAll(/<\/html\s*>/gi)];
  const end = endings.at(-1);
  return end ? text.slice(0, end.index + end[0].length) : text;
}

/** Accumulated provider output → HTML-only progress and a validated result. */
export async function streamHtmlDocument(stream, { onChunk, onReasoning, onStats, ...options }) {
  let accumulated = '';
  let capturedStats = null;
  let providerReasoning = '';
  let inlineReasoning = '';
  try {
    const result = await stream({
      ...options,
      onReasoning: text => {
        providerReasoning = String(text || '');
        onReasoning?.(providerReasoning);
      },
      onStats: stats => {
        capturedStats = stats || null;
        onStats?.(stats);
      },
      onChunk: text => {
        accumulated = text || '';
        if (!providerReasoning && onReasoning) {
          const inline = extractInlineThinking(accumulated);
          if (inline && inline !== inlineReasoning) {
            inlineReasoning = inline;
            onReasoning(inlineReasoning);
          }
        }
        onChunk?.(extractHtmlDocument(accumulated));
      },
    });
    const raw = typeof result === 'string' ? result : accumulated;
    if (!providerReasoning) {
      const inline = extractInlineThinking(raw);
      if (inline) inlineReasoning = inline;
    }
    const document = extractHtmlDocument(raw);
    if (!document || !/<html(?:\s|>)/i.test(document) || !/<\/html\s*>\s*$/i.test(document)) {
      const thoughtText = providerReasoning || inlineReasoning;
      if (capturedStats?.finishReason === 'length') {
        if (!document && (capturedStats.thought || thoughtText)) {
          const reasonTok = capturedStats.reasoningTokens
            ?? capturedStats.estimatedReasoningTokens
            ?? (thoughtText ? Math.max(1, Math.round(thoughtText.length / 4)) : null);
          throw new Error(reasonTok
            ? `Model spent its entire token budget thinking (${reasonTok.toLocaleString()} reasoning tokens) — raise Max Tokens`
            : 'Model spent its entire token budget thinking — raise Max Tokens');
        }
        const outTok = capturedStats.completionTokens ?? (document ? Math.round(document.length / 4) : null);
        throw new Error(outTok
          ? `Output truncated at ${outTok.toLocaleString()} tokens (finishReason: length) before </html> — raise Max Tokens`
          : 'Output truncated before </html> (finishReason: length) — raise Max Tokens');
      }
      throw new Error('Generation did not return a complete HTML document. Progress messages and error text cannot be saved as a page.');
    }
    onChunk?.(document);
    return document;
  } catch (error) {
    onChunk?.('');
    throw error;
  }
}
