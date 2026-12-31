import { useState } from 'react';
import { useObservedMapViewState } from '@mapconductor/js-sdk-react/internal';
import {
  TomTomViewState,
  type TomTomViewStateInterface,
  type TomTomViewStateParams,
} from '@mapconductor/js-for-tomtom/state';

// The view state itself lives in @mapconductor/js-for-tomtom, shared with
// vue-for-tomtom. Only the React hook stays here.
export { TomTomViewState };
export type { TomTomViewStateInterface, TomTomViewStateParams };

export function useTomTomViewState(params: TomTomViewStateParams = {}): TomTomViewStateInterface {
  const [state] = useState(() => new TomTomViewState(params));
  useObservedMapViewState(state);
  return state;
}
