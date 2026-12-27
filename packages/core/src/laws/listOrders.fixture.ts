/** Every order of `depth` steps, each step free. */
export const listOrders = <TStep>(steps: TStep[], depth: number): TStep[][] => {
  if (depth === 0) {
    return [[]];
  }

  return listOrders(steps, depth - 1).flatMap((order) =>
    steps.map((step) => [...order, step]),
  );
};
