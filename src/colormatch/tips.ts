// Practice tips for matching a Blackmagic camera to broadcast cameras, folded into both match dialogs.
// Order of the steps: "How To Color Match Broadcast Cameras" (Live X, 2024), in our own words.
// That Blackmagic camera control has no matrix: "Blackmagic Camera Control, Developer Information",
// colour correction group 8 and /colorCorrection/* (lift, gamma, gain, offset, contrast, luma mix,
// hue, saturation). Texts: src/i18n/<lang>/colormatch.ts, one step per line.

import { t } from '../i18n';
import { h, link } from '../ui';

export const TIPS_SOURCE = 'https://www.youtube.com/watch?v=7zJmrwO0Q7c';

export function blackmagicTips(): HTMLElement {
  return h('details', { class: 'cm-tips' },
    h('summary', {}, t('cm.tips.title')),
    h('p', {}, t('cm.tips.why')),
    h('ol', {}, ...t('cm.tips.steps').split('\n').map((l) => h('li', {}, l))),
    h('p', { class: 'hint' }, t('cm.tips.source'), ' ',
      link(TIPS_SOURCE, 'How To Color Match Broadcast Cameras (Live X)')));
}
