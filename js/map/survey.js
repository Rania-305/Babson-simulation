// Surveyed positions of trees, parking rows, stairs, seating and other outdoor things
// (assets/survey/campus-survey.json; its head explains fields, angles and sources).
// The world falls back to placing things by rule when the file is missing.
export async function loadSurvey() {
  try {
    const r = await fetch(new URL('../../assets/survey/campus-survey.json', import.meta.url));
    if (!r.ok) throw new Error(`survey ${r.status}`);
    return await r.json();
  } catch (e) {
    console.error('Campus survey failed to load', e);
    return null;
  }
}
