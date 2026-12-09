// JSON null denotes an unavailable observation, not a measured zero.
export const nullableNumber = (value) => value === null || value === undefined ? NaN : Number(value);
