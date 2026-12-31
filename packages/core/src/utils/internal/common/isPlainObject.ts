export const isPlainObject = (value: object) => {
  const prototype: unknown = Object.getPrototypeOf(value);

  // Another realm, such as the one of `fetch` in a test with Jest, has an `Object.prototype` of its own.
  return prototype === null || Object.getPrototypeOf(prototype) === null;
};
