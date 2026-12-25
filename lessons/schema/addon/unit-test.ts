// [시제품의 대역] 단원평가지: 온 판, 짧은 판, 교사용
import type { AddonSpec } from '../addon.ts';
import { test } from './test.ts';

export const unit_test = { ...test, sheets: (b) => ({ main: b.pages, short: 1, teacher: 1 }) } satisfies AddonSpec<Parameters<typeof test.format>[0]>;
