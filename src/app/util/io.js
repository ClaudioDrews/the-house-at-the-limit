// src/app/util/io.js
// Derived from the EN-10.3.1 single-file build.



export function download(name, text, type = 'application/json') {
  const blob = new Blob([text], { type }); const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
}

export async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; }
  catch (e) { const ta = document.createElement('textarea'); ta.value = text; document.body.appendChild(ta); ta.select(); let ok = false; try { ok = document.execCommand('copy'); } catch (e2) { } ta.remove(); return ok; }
}

export function confirmRemove(name) { try { return window.confirm('Remove ' + name + '? (log data is kept)'); } catch (e) { return true; } }
