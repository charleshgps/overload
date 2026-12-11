import { describe, expect, it } from 'vitest';
import { bodyWeightId, catalogExerciseId, NAMESPACE, newId, sessionId, setLogId } from '../../src/db/ids';

describe('catalogExerciseId', () => {
  it('is a deterministic uuid v5 per slug', () => {
    expect(NAMESPACE).toBe('3b8e5d0a-6f43-4c2e-9d1b-7a5c0f2e8b91');
    const id = catalogExerciseId('sup');
    expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(catalogExerciseId('sup')).toBe(id);
    expect(catalogExerciseId('sup_a')).not.toBe(id);
  });
});

describe('row ids', () => {
  const U = '00000000-0000-4000-8000-0000000000e2';
  const V5 = /^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

  it('deterministic ids', () => {
    expect(sessionId(U, '2026-12-07')).toBe(sessionId(U, '2026-12-07'));
    expect(sessionId(U, '2026-12-07')).not.toBe(sessionId(U, '2026-12-08'));
    expect(sessionId(U, '2026-12-07')).toMatch(/^[0-9a-f-]{36}$/);
    expect(catalogExerciseId('sup')).not.toBe(catalogExerciseId('sup_a'));
  });

  it('keeps sessions, weights and set logs apart', () => {
    expect(sessionId(U, '2026-12-07')).not.toBe(bodyWeightId(U, '2026-12-07'));
    expect(bodyWeightId(U, '2026-12-07')).toBe(bodyWeightId(U, '2026-12-07'));
    expect(bodyWeightId(U, '2026-12-07')).toMatch(V5);
    expect(sessionId(U, '2026-12-07')).not.toBe(sessionId('00000000-0000-4000-8000-0000000000e3', '2026-12-07'));
    const s = sessionId(U, '2026-12-07');
    const we = catalogExerciseId('we');
    const ex = catalogExerciseId('sup');
    expect(setLogId(s, we, ex, 1)).toBe(setLogId(s, we, ex, 1));
    expect(setLogId(s, we, ex, 1)).toMatch(V5);
    expect(setLogId(s, we, ex, 1)).not.toBe(setLogId(s, we, ex, 2));
    expect(setLogId(s, we, ex, 1)).not.toBe(setLogId(s, we, catalogExerciseId('sup_a'), 1));
  });

  it('newId is a random uuid', () => {
    expect(newId()).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(newId()).not.toBe(newId());
  });
});
