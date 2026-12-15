/**
 * The tabs of the Labs hub. Another stage adds its tab here with one line, and nothing else in this folder changes:
 *
 *   { key: 'explore', label: 'visuals.tab', Component: lazy(() => import('../visuals/ExploreTab')...) },
 *
 * `key` is the value of ?tab= in the address, `label` is an i18n key. With one tab no tab bar is shown.
 */
import { lazy, type ComponentType, type LazyExoticComponent } from 'react';

/** Every tab gets the subject the Labs hub is showing. */
export type HubTabProps = { subjectId: string };
export interface HubTab { key: string; label: string; Component: LazyExoticComponent<ComponentType<HubTabProps>> | ComponentType<HubTabProps> }

export const LAB_TABS: HubTab[] = [
  { key: 'experiment', label: 'labs.tab_experiment', Component: lazy(() => import('./ExperimentTab').then((m) => ({ default: m.ExperimentTab }))) },
];
