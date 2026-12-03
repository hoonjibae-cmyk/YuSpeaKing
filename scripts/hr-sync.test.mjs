import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
const require = createRequire(import.meta.url);
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), Module = require('node:module'), ts = require('typescript');
const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
require.extensions['.ts'] = (m, f) => m._compile(ts.transpileModule(fs.readFileSync(f, 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText, f);
let tables, source, mutations, notifications, failure;
const clone = value => structuredClone(value);
function database() {
  return { from(table) {
    let operation = 'select', payload, filters = [], single = false, sort, limit;
    const q = {
      select() { return q; },
      eq(k, v) { filters.push(r => r[k] === v); return q; },
      neq(k, v) { filters.push(r => r[k] !== v); return q; },
      in(k, v) { filters.push(r => v.includes(r[k])); return q; },
      is(k, v) { filters.push(r => (r[k] ?? null) === v); return q; },
      not(k, op, v) { assert.equal(op, 'is'); filters.push(r => (r[k] ?? null) !== v); return q; },
      order(k, opts) { sort = [k, opts?.ascending !== false]; return q; },
      limit(n) { limit = n; return q; },
      maybeSingle() { single = true; return q; }, single() { single = true; return q; },
      update(data) { operation = 'update'; payload = data; return q; },
      insert(data) { operation = 'insert'; payload = data; return q; },
      upsert(data) { operation = 'upsert'; payload = data; return q; },
      delete() { operation = 'delete'; return q; },
      then(resolve, reject) {
        return Promise.resolve().then(() => {
          if (failure?.table === table && failure?.operation === operation)
            return { data: null, error: { message: 'fixture database failure' } };
          const all = tables[table] ??= [];
          let result = all.filter(r => filters.every(f => f(r)));
          if (operation !== 'select') {
            mutations.push({ table, operation, payload: clone(payload) });
            if (operation === 'update') result.forEach(r => Object.assign(r, clone(payload)));
            if (operation === 'delete') tables[table] = all.filter(r => !result.includes(r));
            if (operation === 'insert' || operation === 'upsert') {
              result = (Array.isArray(payload) ? payload : [payload]).map((r, i) => ({ id: `new-${all.length + i}`, ...clone(r) }));
              all.push(...result);
            }
          }
          if (sort) result = [...result].sort((a, b) => (a[sort[0]] - b[sort[0]]) * (sort[1] ? 1 : -1));
          if (limit != null) result = result.slice(0, limit);
          return { data: clone(single ? result[0] ?? null : result), error: null };
        }).then(resolve, reject);
      },
    };
    return q;
  } };
}
const originalLoad = Module._load;
Module._load = function(id, parent, isMain) {
  if (id === 'server-only') return {};
  if (id.endsWith('/supabase/admin')) return { createAdminClient: database };
  if (id.endsWith('/solapi')) return { normalizePhone: value => value?.replace(/\D/g, '') || null };
  if (id.endsWith('/slack')) return { notifyTeacher: async (...args) => notifications.push(args) };
  if (id === './client' && parent.filename.endsWith('sync.ts')) return {
    hrConfigured: () => true,
    fetchHrClassList: async () => clone({ classes: source.classes, filterApplied: source.filterApplied }),
    fetchHrStudents: async id => {
      if (source.failedClass === id) throw new Error('fixture incomplete source');
      return clone(source.rosters[id]);
    },
  };
  return originalLoad.call(this, id, parent, isMain);
};
const { runFullSync } = require(path.join(repo, 'src/lib/hr/sync.ts'));
const { fetchHrStudents, fetchHrClassList } = require(path.join(repo, 'src/lib/hr/client.ts'));
Module._load = originalLoad;
function reset() {
  mutations = []; notifications = []; failure = null;
  tables = {
    app_settings: [{ id: 1, hr_sync_mode: 'oneway' }],
    teachers: [{ id: 'kim', name: '김신혜', status: 'approved' }, { id: 'bae', name: '배승희', status: 'approved' }],
    teacher_links: [{ card_teacher_name: '배승희', teacher_id: 'bae' }],
    classes: [{ id: 'a', name: 'M3B TTH', teacher_id: 'kim' }, { id: 'b', name: 'M3S TTH', teacher_id: 'kim' }],
    class_links: [
      { class_id: 'a', hr_class_id: 'aca:1', hr_class_name: 'old', online_teacher_id: 'kim' },
      { class_id: 'b', hr_class_id: 'aca:2', hr_class_name: 'old', online_teacher_id: 'kim' },
    ],
    students: [
      { id: 'existing', name: 'English nickname', hr_student_id: '1', class_id: 'a', number: 1, status: 'approved', username: 'keep-login', coupons: 7 },
      { id: 'moving', name: '이학생', hr_student_id: '2', class_id: 'a', number: 2, status: 'approved', username: 'keep-moving-login', coupons: 4 },
      { id: 'withdraw', name: '퇴원학생', hr_student_id: '4', class_id: 'b', number: 1, status: 'approved', username: 'retain' },
      { id: 'return', name: '복귀학생', hr_student_id: '5', class_id: 'b', number: 2, status: 'withdrawn', username: 'retain-return' },
    ],
    submissions: [{ student_id: 'moving', score: 88 }, { student_id: 'withdraw', score: 73 }],
    class_coteachers: [{ class_id: 'a', teacher_id: 'bae', role: 'coupon' }],
  };
  source = {
    filterApplied: true,
    classes: [{ hrClassId: 'aca:1', name: 'M3B 화목 B', teacherName: '배승희', studentCount: 1 },
      { hrClassId: 'aca:2', name: 'M3S 화목 B', teacherName: '배승희', studentCount: 3 }],
    rosters: {
      'aca:1': [{ hrId: '1', name: '김학생A', studentPhone: null, parentPhone: null }],
      'aca:2': [{ hrId: '2', name: '이학생', studentPhone: null, parentPhone: null },
        { hrId: '3', name: '신규학생', studentPhone: null, parentPhone: null },
        { hrId: '5', name: '복귀학생', studentPhone: null, parentPhone: null }],
    },
  };
}
test('canonical roster preserves online main teacher, student IDs, login and learning history; repeated sync is stable', async () => {
  reset(); const history = clone(tables.submissions), assistants = clone(tables.class_coteachers);
  const result = await runFullSync();
  assert.equal(result.classesRenamed, 2); assert.equal(result.ownersChanged, 0);
  assert.equal(result.studentsMoved, 1); assert.equal(result.studentsWithdrawn, 1); assert.equal(result.studentsRestored, 1);
  assert.equal(result.reports.reduce((n, r) => n + r.created, 0), 1);
  assert.equal(tables.students.find(s => s.id === 'existing').name, '김학생A');
  const moved = tables.students.find(s => s.id === 'moving');
  assert.deepEqual([moved.class_id, moved.username, moved.coupons, moved.number], ['b', 'keep-moving-login', 4, 3]);
  assert.equal(tables.students.find(s => s.hr_student_id === '3').status, 'invited');
  assert.deepEqual(tables.submissions, history); assert.deepEqual(tables.class_coteachers, assistants);
  assert.ok(tables.classes.every(c => c.teacher_id === 'kim')); assert.equal(notifications.length, 0);
  const second = await runFullSync();
  assert.equal(second.classesRenamed + second.studentsMoved + second.studentsWithdrawn + second.studentsRestored, 0);
  assert.equal(second.reports.reduce((n, r) => n + r.created + r.renamed, 0), 0);
  assert.equal(tables.students.length, 5);
});
for (const scenario of ['empty', 'count', 'duplicate', 'partial', 'grade']) {
  test(`invalid source (${scenario}) cannot partially rename, change owners or withdraw students`, async () => {
    reset(); const before = clone(tables);
    if (scenario === 'empty') source.classes = [];
    if (scenario === 'count') source.classes[1].studentCount = 99;
    if (scenario === 'duplicate') source.rosters['aca:2'][0].hrId = '1';
    if (scenario === 'partial') source.failedClass = 'aca:2';
    if (scenario === 'grade') source.filterApplied = false;
    await assert.rejects(runFullSync()); assert.deepEqual(tables, before); assert.equal(mutations.length, 0);
  });
}
test('disabled online main teacher never falls back to Student Card homeroom', async () => {
  reset(); tables.teachers[0].status = 'disabled';
  const result = await runFullSync();
  assert.equal(result.ownersChanged, 0); assert.equal(result.warnings.length, 2);
  assert.ok(tables.classes.every(c => c.teacher_id === 'kim'));
});
test('failed move cannot be recorded as successful', async () => {
  reset(); failure = { table: 'students', operation: 'update' };
  await assert.rejects(runFullSync(), /반 이동/);
  assert.equal(tables.students.find(s => s.id === 'moving').class_id, 'a');
});
test('source client requires the requested class, complete roster and exact grade filter', async () => {
  const oldFetch = global.fetch, oldKey = process.env.STUDENT_CARD_ROSTER_KEY;
  process.env.STUDENT_CARD_ROSTER_KEY = 'x'.repeat(32);
  const valid = { ok: true, complete: true, classId: 'aca:1', filter: { schoolLevel: '초등', grade: 6 }, students: [{ id: '1', name: '학생' }] };
  try {
    for (const body of [{ ...valid, classId: 'aca:2' }, { ...valid, complete: false }, { ...valid, filter: { schoolLevel: '중등', grade: 3 } }]) {
      global.fetch = async () => Response.json(body); await assert.rejects(fetchHrStudents('aca:1'));
    }
    global.fetch = async () => Response.json(valid); assert.equal((await fetchHrStudents('aca:1')).length, 1);
    global.fetch = async () => Response.json({ ...valid, classes: [
      { id: 'aca:1', name: '정규반', teacherName: '배승희', studentCount: 1 },
      { id: 'aca:2', name: '응시반', teacherName: null, studentCount: 40 },
      { id: 'aca:3', name: '담임 확인 필요', teacherConflict: true, studentCount: 2 },
    ] });
    assert.deepEqual((await fetchHrClassList()).classes.map(c => c.hrClassId), ['aca:1', 'aca:3']);
  } finally { global.fetch = oldFetch; if (oldKey == null) delete process.env.STUDENT_CARD_ROSTER_KEY; else process.env.STUDENT_CARD_ROSTER_KEY = oldKey; }
});
