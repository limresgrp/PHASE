import { nullableNumber } from './nullableNumber';

test('missing support stays unavailable, while observed zero is preserved', () => {
  expect(nullableNumber(null)).toBeNaN();
  expect(nullableNumber(undefined)).toBeNaN();
  expect(nullableNumber(0)).toBe(0);
  expect([null, 0, 1].map(nullableNumber).filter(Number.isFinite)).toEqual([0, 1]);
});
