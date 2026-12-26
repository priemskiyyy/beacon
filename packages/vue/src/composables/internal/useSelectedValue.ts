import type { ObservableValue, SelectorOptions } from "@priemskiyyy/beacon";
import { untracked } from "src/composables/internal/untracked";
import { computed, onMounted, onWatcherCleanup, shallowRef, watch } from "vue";
import type { ComputedRef, ShallowRef } from "vue";

/**
 * Reads a selection of an observable as a computed ref. It starts as the
 * observable was before any session, which is what a server renders and what a
 * hydrating render has to read, and once mounted it switches to the live value
 * and follows it until unmount. `resolve` is read again when what it reads
 * changes, such as a provider's Beacon, and the subscription follows it.
 */
export const useSelectedValue = <TValue, TSelected>(
  resolve: () => ObservableValue<TValue>,
  selector: (value: TValue) => TSelected,
  { isEqual = Object.is }: SelectorOptions<TSelected>,
): ComputedRef<TSelected> => {
  // The last selection is also kept apart from the ref: a listener that read the ref would make an effect that starts a Beacon command depend on it.
  let latest = selector(resolve().getInitial());
  const selected: ShallowRef<TSelected> = shallowRef(latest);

  const select = (next: TSelected) => {
    if (isEqual(latest, next)) {
      return;
    }

    latest = next;
    selected.value = next;
  };

  onMounted(() => {
    watch(
      resolve,
      (current) => {
        const follow = () => {
          select(untracked(() => selector(current.get())));
        };

        // Followed before it is read, so a change made while the first value reaches its readers is heard.
        onWatcherCleanup(current.subscribe(follow));
        follow();
      },
      { immediate: true, flush: "sync" },
    );
  });

  // Read-only, and the snapshot keeps its identity instead of being proxied.
  return computed(() => selected.value);
};
