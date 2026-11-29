// Turns an engine line ({ key, lang, vars, text }) into the native-script text that is spoken and shown.
// Shared by the web app and the phone server so both say exactly the same words.

const fill = (tpl, vars = {}) => tpl.replace(/\{(\w+)\}/g, (_, k) => (vars[k] ?? `{${k}}`));

export function createTextRenderer(native) {
  return function render(line) {
    const tpl = native[line.key]?.[line.lang];
    if (!tpl) return { lang: line.lang, text: line.text }; // fall back to the engine's own text
    const vars = { ...line.vars };
    // Scheme names are stored in English inside the engine; say them in the caller's language.
    for (const k of ["scheme", "a", "b"]) {
      if (vars[k]) vars[k] = native.labels[line.lang]?.[vars[k]] || vars[k];
    }
    return { lang: line.lang, text: fill(tpl, vars) };
  };
}
