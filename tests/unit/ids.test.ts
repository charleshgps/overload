import { describe, expect, it } from 'vitest';
import { catalogExerciseId, NAMESPACE } from '../../src/db/ids';

describe('catalogExerciseId', () => {
  it('is a deterministic uuid v5 per slug', () => {
    expect(NAMESPACE).toBe('3b8e5d0a-6f43-4c2e-9d1b-7a5c0f2e8b91');
    const id = catalogExerciseId('sup');
    expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(catalogExerciseId('sup')).toBe(id);
    expect(catalogExerciseId('sup_a')).not.toBe(id);
  });
});
