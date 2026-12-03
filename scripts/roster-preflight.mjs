// Read-only production source validation. Never prints credentials or contacts.
const key = process.env.STUDENT_CARD_ROSTER_KEY;
if (!key || key.length < 32) throw new Error('Production roster credential is unavailable in this execution environment.');
const base = 'https://card.yussam.com/api/integrations/yuspeaking';
const query = '?schoolLevel=' + encodeURIComponent('초등') + '&grade=6';
async function get(path) {
  const response = await fetch(base + path + query, { headers: { 'x-yuspeaking-roster-key': key }, signal: AbortSignal.timeout(15000) });
  if (!response.ok) throw new Error('Source status ' + response.status);
  const data = await response.json();
  if (!data.ok || !data.complete || data.filter?.schoolLevel !== '초등' || Number(data.filter?.grade) !== 6) throw new Error('Source integrity check failed');
  return data;
}
const list = await get('/classes');
const result = [];
for (const c of list.classes.filter(c => c.teacherName?.trim() || c.teacherConflict)) {
  const roster = await get('/classes/' + encodeURIComponent(c.id) + '/students');
  if (roster.classId !== c.id || roster.students.length !== c.studentCount) throw new Error('Roster count mismatch');
  result.push({ cardClassId: c.id, name: c.name, teacherName: c.teacherName, count: roster.students.length });
}
console.log(JSON.stringify({ valid: true, classes: result, total: result.reduce((n, c) => n + c.count, 0) }));
